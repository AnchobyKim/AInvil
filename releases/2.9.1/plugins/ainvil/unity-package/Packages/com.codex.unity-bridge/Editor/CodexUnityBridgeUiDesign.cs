using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.UI;
using Object = UnityEngine.Object;

namespace Codex.UnityBridge.Editor
{
    public static partial class CodexUnityBridgeServer
    {
        private static string HashUiJson(JToken token)
        {
            using (var hash = SHA256.Create()) return BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(SortUiJson(token).ToString(Formatting.None)))).Replace("-", "").ToLowerInvariant();
        }
        private static JToken SortUiJson(JToken token)
        {
            if (token is JObject obj) return new JObject(obj.Properties().OrderBy(p => p.Name, StringComparer.Ordinal).Select(p => new JProperty(p.Name, SortUiJson(p.Value))));
            if (token is JArray array) return new JArray(array.Select(SortUiJson));
            return token?.DeepClone() ?? JValue.CreateNull();
        }
        private static JArray ValidateUiDesignExtension(JObject parameters, JObject layout)
        {
            var diagnostics = new JArray();
            var presentation = parameters["presentation"] as JObject;
            if (presentation == null) return diagnostics;
            if (presentation.Value<string>("documentId") != layout.Value<string>("documentId")) throw new ArgumentException("UiDesignDocumentMismatch");
            var definitions = (layout["screens"] as JArray ?? new JArray()).OfType<JObject>().SelectMany(s => (s["elements"] as JArray ?? new JArray()).OfType<JObject>()).ToDictionary(e => e.Value<string>("id"));
            var seen = new HashSet<string>();
            foreach (var element in (presentation["elements"] as JArray ?? new JArray()).OfType<JObject>())
            {
                var id = element.Value<string>("elementId");
                if (id == null || !definitions.ContainsKey(id) || !seen.Add(id)) throw new ArgumentException("UiPresentationIdentityInvalid: " + id);
                foreach (var state in (element["states"] as JObject ?? new JObject()).Properties())
                {
                    if (!new[] { "normal", "hover", "pressed", "focused", "selected", "disabled" }.Contains(state.Name)) throw new ArgumentException("UiPresentationStateInvalid: " + state.Name);
                    var style = state.Value["style"] as JObject ?? new JObject();
                    foreach (var field in new[] { "backgroundColor", "textColor" }) if (style[field] != null && !ColorUtility.TryParseHtmlString(style.Value<string>(field), out _)) throw new ArgumentException("UiPresentationColorInvalid: " + id);
                    foreach (var field in new[] { "fontSize", "opacity" }) if (style[field] != null && (float.IsNaN(style.Value<float>(field)) || float.IsInfinity(style.Value<float>(field)))) throw new ArgumentException("UiPresentationNumberInvalid: " + id);
                }
                var nav = element["navigation"] as JObject;
                foreach (var direction in new[] { "up", "down", "left", "right" })
                {
                    var target = nav?.Value<string>(direction);
                    if (!string.IsNullOrEmpty(target) && (!definitions.TryGetValue(target, out var targetDef) || !new[] { "Button", "Toggle", "Slider", "InputField", "Dropdown" }.Contains(targetDef.Value<string>("type")))) throw new ArgumentException("UiNavigationTargetInvalid: " + target);
                }
            }
            var allowMissing = parameters.Value<bool?>("allowMissingAssets") == true;
            foreach (var property in (presentation["assets"] as JObject ?? new JObject()).Properties())
            {
                var asset = property.Value as JObject;
                var path = asset?.Value<string>("assetPath"); var guid = asset?.Value<string>("guid");
                if (string.IsNullOrEmpty(path) || !path.StartsWith("Assets/", StringComparison.Ordinal) || path.Split('/').Any(p => p == ".." || p == ".") || path.Contains("\\")) throw new ArgumentException("UnsafeUiAssetPath: " + property.Name);
                var actualPath = AssetDatabase.GUIDToAssetPath(guid ?? "");
                var actual = AssetDatabase.LoadMainAssetAtPath(path);
                if (actual != null && actualPath != path) throw new InvalidOperationException("UiAssetIdentityConflict: " + property.Name);
                var kind = asset.Value<string>("kind");
                var validKind = actual != null && (kind == "Sprite" ? AssetDatabase.LoadAssetAtPath<Sprite>(path) != null : kind == "Material" ? actual is Material : kind == "Font" ? actual is Font || actual.GetType().Name == "TMP_FontAsset" : false);
                var available = actualPath == path && validKind;
                var report = new JObject { ["assetId"] = property.Name, ["kind"] = kind, ["assetPath"] = path, ["guid"] = guid, ["status"] = available ? "StaticallyChecked" : "Unavailable", ["runtimeVerified"] = false };
                if (!available && !allowMissing) throw new InvalidOperationException("UiAssetUnavailable: " + property.Name + " path/GUID/type does not match. Inspect assets or explicitly allow placeholders.");
                if (available && kind == "Sprite")
                {
                    var sprite = AssetDatabase.LoadAssetAtPath<Sprite>(path);
                    var border = asset["border"] as JArray;
                    var importer = AssetImporter.GetAtPath(path) as TextureImporter;
                    var settingsMatch = (asset["pixelsPerUnit"] == null || Mathf.Approximately(sprite.pixelsPerUnit, asset.Value<float>("pixelsPerUnit")))
                        && (asset["filterMode"] == null || sprite.texture.filterMode.ToString() == asset.Value<string>("filterMode"));
                    if (border != null) settingsMatch &= border.Count == 4 && Mathf.Approximately(sprite.border.x, border[0].Value<float>()) && Mathf.Approximately(sprite.border.y, border[1].Value<float>()) && Mathf.Approximately(sprite.border.z, border[2].Value<float>()) && Mathf.Approximately(sprite.border.w, border[3].Value<float>());
                    settingsMatch &= sprite.border.x + sprite.border.z <= sprite.rect.width && sprite.border.y + sprite.border.w <= sprite.rect.height;
                    report["settingsMatch"] = settingsMatch;
                    if (!settingsMatch && !allowMissing) throw new InvalidOperationException("UiSpriteSettingsMismatch: " + property.Name + ". Author the intended border, PPU and filter on the asset; shared importers are not modified automatically.");
                }
                diagnostics.Add(report);
            }
            return diagnostics;
        }

        private static void ApplyUiDesignExtension(JObject parameters, Dictionary<string, GameObject> elements, JArray warnings)
        {
            var presentation = parameters["presentation"] as JObject;
            if (presentation == null) return;
            foreach (var definition in (presentation["elements"] as JArray ?? new JArray()).OfType<JObject>())
            {
                var id = definition.Value<string>("elementId"); if (!elements.TryGetValue(id, out var element)) throw new InvalidOperationException("UiPresentationTargetMissing: " + id);
                var states = new List<AInvilUiPresentation.VisualState>();
                foreach (var state in (definition["states"] as JObject ?? new JObject()).Properties())
                {
                    var style = state.Value["style"] as JObject ?? new JObject();
                    states.Add(new AInvilUiPresentation.VisualState { name = state.Name,
                        background = ParseHtmlColor(style.Value<string>("backgroundColor"), Color.clear), text = ParseHtmlColor(style.Value<string>("textColor"), Color.white),
                        fontSize = style.Value<float?>("fontSize") ?? 24, opacity = style.Value<float?>("opacity") ?? 1,
                        sprite = string.IsNullOrEmpty(style.Value<string>("spriteAssetPath")) ? element.GetComponent<Image>()?.sprite : AssetDatabase.LoadAssetAtPath<Sprite>(style.Value<string>("spriteAssetPath")) });
                }
                var visual = element.GetComponent<AInvilUiPresentation>() ?? Undo.AddComponent<AInvilUiPresentation>(element); Undo.RecordObject(visual, "Update UI states"); visual.Configure(states.ToArray());
                var image = element.GetComponent<Image>(); if (image != null && image.sprite != null && image.sprite.border != Vector4.zero) image.type = Image.Type.Sliced;
                var selectable = element.GetComponent<Selectable>();
                if (selectable != null)
                {
                    selectable.transition = Selectable.Transition.None;
                    var nav = definition["navigation"] as JObject ?? new JObject();
                    var navigation = selectable.navigation;
                    if (Enum.TryParse(nav.Value<string>("mode") ?? "Automatic", out Navigation.Mode mode)) navigation.mode = mode;
                    navigation.selectOnUp = UiNavigationTarget(nav, "up", elements); navigation.selectOnDown = UiNavigationTarget(nav, "down", elements);
                    navigation.selectOnLeft = UiNavigationTarget(nav, "left", elements); navigation.selectOnRight = UiNavigationTarget(nav, "right", elements);
                    selectable.navigation = navigation;
                }
                var assets = definition["assets"] as JObject ?? new JObject();
                var font = assets["fontAssetPath"] as JObject; var material = assets["materialAssetPath"] as JObject;
                foreach (var text in element.GetComponentsInChildren<Component>(true))
                {
                    if (text == null || text.gameObject != element && text.transform.parent != element.transform) continue;
                    if (font != null && text.GetType().Name == "TextMeshProUGUI")
                    {
                        var asset = AssetDatabase.LoadMainAssetAtPath(font.Value<string>("assetPath"));
                        if (asset != null && asset.GetType().Name == "TMP_FontAsset") { SetObjectMember(text, "font", asset); InspectUiFont(asset, font, text, warnings); }
                        else warnings.Add(id + ": required TMP font unavailable; inspect design diagnostics.");
                    }
                    else if (font != null && text is Text legacy)
                    {
                        var asset = AssetDatabase.LoadAssetAtPath<Font>(font.Value<string>("assetPath"));
                        if (asset != null) legacy.font = asset; else warnings.Add(id + ": declared TMP font cannot be applied to legacy Text.");
                    }
                    if (material != null && text is Graphic graphic) graphic.material = AssetDatabase.LoadAssetAtPath<Material>(material.Value<string>("assetPath"));
                }
                if (material != null && image != null) image.material = AssetDatabase.LoadAssetAtPath<Material>(material.Value<string>("assetPath"));
                EditorUtility.SetDirty(visual);
            }
        }
        private static Selectable UiNavigationTarget(JObject nav, string direction, Dictionary<string, GameObject> elements)
        {
            var id = nav.Value<string>(direction); if (string.IsNullOrEmpty(id)) return null;
            if (!elements.TryGetValue(id, out var target) || target.GetComponent<Selectable>() == null) throw new InvalidOperationException("UiNavigationTargetInvalid: " + id);
            return target.GetComponent<Selectable>();
        }
        private static void InspectUiFont(Object font, JObject definition, Component text, JArray warnings)
        {
            var actualText = text.GetType().GetProperty("text")?.GetValue(text, null) as string ?? "";
            var required = definition.Value<string>("requiredCharacters") ?? actualText;
            var check = font.GetType().GetMethod("HasCharacter", new[] { typeof(int) });
            var missing = new List<string>();
            if (check != null)
            {
                foreach (var character in required.Distinct()) if (!char.IsWhiteSpace(character) && check.Invoke(font, new object[] { (int)character }) is bool has && !has) missing.Add(character.ToString());
            }
            else warnings.Add(text.gameObject.name + ": glyph coverage API unavailable; verify TMP fallback and CJK text in Play Mode.");
            if (missing.Count > 0) warnings.Add(text.gameObject.name + ": base font missing glyphs " + string.Join("", missing) + "; authored fallback chain must be inspected.");
            var fallbacks = font.GetType().GetProperty("fallbackFontAssetTable")?.GetValue(font, null) as IList;
            if ((definition["fallbackAssetIds"] as JArray)?.Count > 0 && (fallbacks == null || fallbacks.Count == 0)) warnings.Add(text.gameObject.name + ": fallback assets declared but font has no authored fallback chain; shared font assets were not mutated.");
        }
        private static readonly string UiObservationSession = Guid.NewGuid().ToString("N");

        private static void CheckUiProject(JObject parameters)
        {
            var expected = parameters.Value<string>("expectedProjectPath");
            var project = System.IO.Path.GetFullPath(System.IO.Path.Combine(Application.dataPath, "..")).TrimEnd('/', '\\');
            if (string.IsNullOrEmpty(expected) || !string.Equals(System.IO.Path.GetFullPath(expected).TrimEnd('/', '\\'), project, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("UiProjectMismatch");
            if (EditorApplication.isCompiling || EditorApplication.isUpdating) throw new InvalidOperationException("UiEditorBusy");
        }

        private static JObject UiScreenBounds(RectTransform rect, Canvas canvas)
        {
            var corners = new Vector3[4]; rect.GetWorldCorners(corners);
            var camera = canvas != null && canvas.renderMode != RenderMode.ScreenSpaceOverlay ? canvas.worldCamera : null;
            var points = corners.Select(p => RectTransformUtility.WorldToScreenPoint(camera, p)).ToArray();
            var left = points.Min(p => p.x); var right = points.Max(p => p.x); var bottom = points.Min(p => p.y); var top = points.Max(p => p.y);
            return new JObject { ["x"] = left, ["y"] = Screen.height - top, ["width"] = right - left, ["height"] = top - bottom };
        }

        private static JToken ObserveUiLayout(JObject parameters)
        {
            CheckUiProject(parameters);
            var root = RequireGameObject(parameters.Value<string>("rootPath"));
            var controller = root.GetComponent<AInvilGeneratedUiController>();
            if (controller == null) throw new InvalidOperationException("GeneratedUiMetadataMissing");
            Canvas.ForceUpdateCanvases();
            var rootRect = root.GetComponent<RectTransform>(); if (rootRect != null) LayoutRebuilder.ForceRebuildLayoutImmediate(rootRect);
            Canvas.ForceUpdateCanvases();
            var result = (JObject)ExportUiLayout(parameters); var measurements = new JArray();
            var canvas = root.GetComponentInParent<Canvas>();
            foreach (var definition in ((JArray)result["layout"]["screens"]).OfType<JObject>().SelectMany(s => ((JArray)s["elements"]).OfType<JObject>()))
            {
                var id = definition.Value<string>("id"); if (!controller.TryGetElement(id, out var element)) continue;
                var rect = element.GetComponent<RectTransform>(); var selectable = element.GetComponent<Selectable>();
                var measured = new JObject { ["id"] = id, ["activeInHierarchy"] = element.activeInHierarchy, ["interactable"] = selectable == null ? JValue.CreateNull() : new JValue(selectable.IsInteractable()),
                    ["bounds"] = rect == null ? null : UiScreenBounds(rect, canvas), ["clipBounds"] = null, ["text"] = null };
                var visual = element.GetComponent<AInvilUiPresentation>(); var graphic = element.GetComponent<Image>();
                measured["displayedState"] = visual == null ? "normal" : visual.CurrentState;
                measured["backgroundColor"] = graphic == null ? null : "#" + ColorUtility.ToHtmlStringRGBA(graphic.color);
                measured["states"] = visual == null ? null : new JArray(visual.States.Where(s => s != null).Select(s => new JObject { ["name"] = s.name, ["backgroundColor"] = "#" + ColorUtility.ToHtmlStringRGBA(s.background), ["textColor"] = "#" + ColorUtility.ToHtmlStringRGBA(s.text), ["fontSize"] = s.fontSize, ["opacity"] = s.opacity, ["spritePath"] = s.sprite == null ? "" : AssetDatabase.GetAssetPath(s.sprite) }));
                var masks = element.GetComponentsInParent<RectMask2D>().Where(m => m.enabled && m.gameObject != element).Select(m => m.rectTransform)
                    .Concat(element.GetComponentsInParent<Mask>().Where(m => m.enabled && m.gameObject != element).Select(m => m.rectTransform)).ToArray();
                // AABB clip intersection is an approximation for rotated masks; custom shaders are not measured.
                foreach (var mask in masks)
                {
                    var b = UiScreenBounds(mask, canvas); var previous = measured["clipBounds"] as JObject;
                    if (previous == null) measured["clipBounds"] = b;
                    else { var x = Math.Max(previous.Value<float>("x"), b.Value<float>("x")); var y = Math.Max(previous.Value<float>("y"), b.Value<float>("y"));
                        measured["clipBounds"] = new JObject { ["x"] = x, ["y"] = y, ["width"] = Math.Max(0, Math.Min(previous.Value<float>("x") + previous.Value<float>("width"), b.Value<float>("x") + b.Value<float>("width")) - x),
                            ["height"] = Math.Max(0, Math.Min(previous.Value<float>("y") + previous.Value<float>("height"), b.Value<float>("y") + b.Value<float>("height")) - y) }; }
                }
                foreach (var component in element.GetComponentsInChildren<Component>(true))
                {
                    if (component == null || component.gameObject != element && component.transform.parent != element.transform) continue;
                    if (component is Text legacy)
                    {
                        var r = legacy.rectTransform.rect; var overflow = legacy.preferredHeight > r.height + .5f || legacy.horizontalOverflow == HorizontalWrapMode.Overflow && legacy.preferredWidth > r.width + .5f;
                        measured["text"] = new JObject { ["kind"] = "Text", ["fontSize"] = legacy.fontSize, ["overflow"] = element.activeInHierarchy ? new JValue(overflow) : JValue.CreateNull(), ["fontPath"] = legacy.font == null ? "" : AssetDatabase.GetAssetPath(legacy.font), ["glyphCoverage"] = "Unknown" }; break;
                    }
                    if (component.GetType().Name == "TextMeshProUGUI")
                    {
                        component.GetType().GetMethod("ForceMeshUpdate", new[] { typeof(bool), typeof(bool) })?.Invoke(component, new object[] { false, false });
                        var overflow = component.GetType().GetProperty("isTextOverflowing")?.GetValue(component, null);
                        var font = component.GetType().GetProperty("font")?.GetValue(component, null) as Object;
                        measured["text"] = new JObject { ["kind"] = "TMP", ["fontSize"] = Convert.ToSingle(component.GetType().GetProperty("fontSize")?.GetValue(component, null) ?? 0),
                            ["overflow"] = element.activeInHierarchy && overflow is bool flag ? new JValue(flag) : JValue.CreateNull(), ["fontPath"] = font == null ? "" : AssetDatabase.GetAssetPath(font), ["glyphCoverage"] = "Unknown" }; break;
                    }
                }
                if (selectable != null) measured["navigation"] = new JObject { ["mode"] = selectable.navigation.mode.ToString(),
                    ["up"] = selectable.navigation.selectOnUp == null ? "" : GetPath(selectable.navigation.selectOnUp.gameObject), ["down"] = selectable.navigation.selectOnDown == null ? "" : GetPath(selectable.navigation.selectOnDown.gameObject),
                    ["left"] = selectable.navigation.selectOnLeft == null ? "" : GetPath(selectable.navigation.selectOnLeft.gameObject), ["right"] = selectable.navigation.selectOnRight == null ? "" : GetPath(selectable.navigation.selectOnRight.gameObject) };
                measurements.Add(measured);
            }
            var source = result["sourceDesign"] as JObject ?? new JObject();
            var revision = HashUiJson(new JObject { ["layout"] = result["layout"].DeepClone(), ["unityRefs"] = result["unityRefs"].DeepClone(), ["source"] = source.DeepClone(), ["elements"] = measurements.DeepClone(),
                ["width"] = Screen.width, ["height"] = Screen.height, ["scale"] = canvas == null ? 1 : canvas.scaleFactor });
            result["observation"] = new JObject { ["schemaVersion"] = "1.0.0", ["projectPath"] = System.IO.Path.GetFullPath(System.IO.Path.Combine(Application.dataPath, "..")),
                ["documentId"] = result["layout"]["documentId"], ["sessionId"] = UiObservationSession, ["revision"] = revision, ["authoringHash"] = source["authoringHash"]?.DeepClone(),
                ["observedAt"] = DateTime.UtcNow.ToString("O"), ["mode"] = Application.isPlaying ? "PlayMode" : "Editor", ["viewport"] = new JObject { ["width"] = Screen.width, ["height"] = Screen.height },
                ["safeArea"] = new JObject { ["x"] = Screen.safeArea.x, ["y"] = Screen.height - Screen.safeArea.yMax, ["width"] = Screen.safeArea.width, ["height"] = Screen.safeArea.height },
                ["scaleFactor"] = canvas == null ? 1 : canvas.scaleFactor, ["elements"] = measurements,
                ["capabilities"] = new JObject { ["bounds"] = "ScreenSpaceAABB", ["textOverflow"] = "TMPAndLegacyText", ["occlusion"] = "Unknown", ["glyphCoverage"] = "Unknown", ["inputVerified"] = false }, ["imageInputs"] = 0 };
            return result;
        }

        private static JToken SynchronizeUiLayout(JObject parameters)
        {
            CheckUiProject(parameters);
            if (Application.isPlaying) throw new InvalidOperationException("UiApplyRequiresEditMode");
            var rootPath = parameters.Value<string>("rootPath"); var existing = FindGameObjectByPath(rootPath); var create = parameters.Value<bool?>("create") == true;
            if (string.IsNullOrEmpty(rootPath) || rootPath != parameters.Value<string>("parentPath") + "/" + parameters.Value<string>("rootName")) throw new ArgumentException("UiRootPathMismatch");
            if (create && existing != null || !create && existing == null) throw new InvalidOperationException("UiRootCreationConflict");
            JObject before = null;
            if (!create)
            {
                before = (JObject)ObserveUiLayout(parameters);
                if (parameters.Value<string>("expectedSessionId") != UiObservationSession || parameters.Value<string>("expectedRevision") != before["observation"].Value<string>("revision")) throw new InvalidOperationException("UiRevisionConflict: read Unity again and resolve concurrent edits");
                if (before["layout"].Value<string>("documentId") != parameters["layout"]?.Value<string>("documentId")) throw new InvalidOperationException("UiDocumentMismatch");
            }
            var layout = parameters["layout"] as JObject; ValidateUiLayout(layout); ValidateUiDesignExtension(parameters, layout);
            Undo.IncrementCurrentGroup(); var undo = Undo.GetCurrentGroup(); Undo.SetCurrentGroupName("Synchronize AInvil UI");
            try
            {
                if (create || parameters.Value<bool?>("replaceStructure") == true)
                {
                    if (FindGameObjectByPath(parameters.Value<string>("parentPath")) == null && parameters.Value<string>("parentPath") == "/Canvas") parameters["parentPath"] = null;
                    ApplyUiLayout(parameters); parameters["rootPath"] = rootPath;
                }
                else UpdateUiInPlace(existing, layout, parameters, before);
                var result = (JObject)ObserveUiLayout(parameters); result["application"] = create ? "Created" : parameters.Value<bool?>("replaceStructure") == true ? "RebuiltGeneratedRoot" : "UpdatedInPlace";
                Undo.CollapseUndoOperations(undo); return result;
            }
            catch { Undo.RevertAllDownToGroup(undo); throw; }
        }

        private static void UpdateUiInPlace(GameObject root, JObject layout, JObject parameters, JObject before)
        {
            var controller = root.GetComponent<AInvilGeneratedUiController>();
            var previous = ((JArray)before["layout"]["screens"]).OfType<JObject>().SelectMany(s => ((JArray)s["elements"]).OfType<JObject>()).ToDictionary(e => e.Value<string>("id"));
            var definitions = ((JArray)layout["screens"]).OfType<JObject>().SelectMany(s => ((JArray)s["elements"]).OfType<JObject>()).ToArray();
            var oldScreenIds = before["layout"]["screens"].SelectMany(s => s["elements"].Select(e => new { Id = e.Value<string>("id"), Screen = s.Value<string>("id") })).ToDictionary(e => e.Id, e => e.Screen);
            var newScreenIds = layout["screens"].SelectMany(s => s["elements"].Select(e => new { Id = e.Value<string>("id"), Screen = s.Value<string>("id") })).ToDictionary(e => e.Id, e => e.Screen);
            var oldScreens = new JArray(before["layout"]["screens"].Select(s => new JObject(((JObject)s).Properties().Where(p => p.Name != "elements").Select(p => new JProperty(p.Name, p.Value.DeepClone())))));
            var newScreens = new JArray(layout["screens"].Select(s => new JObject(((JObject)s).Properties().Where(p => p.Name != "elements").Select(p => new JProperty(p.Name, p.Value.DeepClone())))));
            if (previous.Count != definitions.Length || !JToken.DeepEquals(before["layout"]["target"], layout["target"]) || !JToken.DeepEquals(oldScreens, newScreens))
                throw new InvalidOperationException("UiStructureChange: explicitly allow generated-root rebuild");
            foreach (var definition in definitions)
            {
                var id = definition.Value<string>("id");
                if (!previous.TryGetValue(id, out var old)) throw new InvalidOperationException("UiStructureChange");
                if (oldScreenIds[id] != newScreenIds[id]) throw new InvalidOperationException("UiStructureChange: screen membership");
                foreach (var field in new[] { "type", "parentId", "interaction", "responsive" }) if (!JToken.DeepEquals(old[field], definition[field])) throw new InvalidOperationException("UiStructureChange: " + id + "/" + field);
                if (!controller.TryGetElement(id, out var target)) throw new InvalidOperationException("UiElementMissing");
            }
            Undo.RegisterFullObjectHierarchyUndo(root, "Update AInvil UI"); var elements = new Dictionary<string, GameObject>();
            foreach (var definition in definitions)
            {
                var id = definition.Value<string>("id"); controller.TryGetElement(id, out var element); elements[id] = element;
                var rect = element.GetComponent<RectTransform>(); var r = (JObject)definition["rect"]; var parentId = definition.Value<string>("parentId");
                var parentRect = string.IsNullOrEmpty(parentId) ? layout["target"] : definitions.First(e => e.Value<string>("id") == parentId)["rect"];
                var size = new Vector2(parentRect.Value<float>("width"), parentRect.Value<float>("height"));
                rect.anchorMin = ToVector2(r["anchorMin"] as JObject, new Vector2(0, 1)); rect.anchorMax = ToVector2(r["anchorMax"] as JObject, new Vector2(0, 1)); rect.pivot = ToVector2(r["pivot"] as JObject, new Vector2(0, 1));
                var x = r.Value<float>("x"); var y = r.Value<float>("y"); var w = r.Value<float>("width"); var h = r.Value<float>("height");
                rect.offsetMin = new Vector2(x - rect.anchorMin.x * size.x, size.y - y - h - rect.anchorMin.y * size.y); rect.offsetMax = new Vector2(x + w - rect.anchorMax.x * size.x, size.y - y - rect.anchorMax.y * size.y);
                element.SetActive(definition.Value<bool?>("visible") ?? true);
                var style = definition["style"] as JObject ?? new JObject(); var content = definition["content"] as JObject ?? new JObject(); var image = element.GetComponent<Image>();
                var opacity = Mathf.Clamp01(style.Value<float?>("opacity") ?? 1); var backgroundColor = ParseHtmlColor(style.Value<string>("backgroundColor"), Color.clear); backgroundColor.a *= opacity;
                var textColor = ParseHtmlColor(style.Value<string>("textColor"), Color.white); textColor.a *= opacity;
                if (image != null) { image.color = backgroundColor; image.sprite = string.IsNullOrEmpty(style.Value<string>("spriteAssetPath")) ? null : AssetDatabase.LoadAssetAtPath<Sprite>(style.Value<string>("spriteAssetPath")); }
                foreach (var component in element.GetComponentsInChildren<Component>(true))
                {
                    if (component == null || component.gameObject != element && component.transform.parent != element.transform) continue;
                    if (component is Text legacy) { legacy.text = content.Value<string>("text") ?? ""; legacy.fontSize = Mathf.RoundToInt(style.Value<float?>("fontSize") ?? 24); legacy.color = textColor; }
                    else if (component.GetType().Name == "TextMeshProUGUI") { SetObjectMember(component, "text", content.Value<string>("text") ?? ""); SetObjectMember(component, "fontSize", style.Value<float?>("fontSize") ?? 24); SetObjectMember(component, "color", textColor); }
                }
                var selectable = element.GetComponent<Selectable>(); if (selectable != null) selectable.interactable = definition.Value<bool?>("interactable") ?? true;
                var toggle = element.GetComponent<Toggle>(); if (toggle != null) toggle.SetIsOnWithoutNotify(content.Value<bool?>("checked") ?? false);
                var slider = element.GetComponent<Slider>(); if (slider != null) { slider.minValue = content.Value<float?>("min") ?? 0; slider.maxValue = content.Value<float?>("max") ?? 1; slider.SetValueWithoutNotify(content.Value<float?>("value") ?? 0); }
                var input = element.GetComponent<InputField>(); if (input != null) input.SetTextWithoutNotify(content.Value<string>("text") ?? "");
                var dropdown = element.GetComponent<Dropdown>(); if (dropdown != null) { dropdown.options = (content["options"] as JArray ?? new JArray()).Select(v => new Dropdown.OptionData(v.ToString())).ToList(); dropdown.SetValueWithoutNotify(content.Value<int?>("value") ?? 0); }
            }
            var warnings = new JArray(); ApplyUiDesignExtension(parameters, elements, warnings);
            controller.Configure(layout.Value<string>("initialScreenId"), ((JArray)layout["screens"]).Select(s => s.Value<string>("id")).ToArray(), ((JArray)layout["screens"]).Select(s => root.transform.Find(s.Value<string>("id")).gameObject).ToArray(), definitions.Select(d => d.Value<string>("id")).ToArray(), definitions.Select(d => elements[d.Value<string>("id")]).ToArray(), layout.ToString(Formatting.None));
            controller.ConfigureSourceDesign(new JObject { ["designSystem"] = parameters["designSystem"]?.DeepClone(), ["sidecar"] = parameters["sidecar"]?.DeepClone(), ["presentation"] = parameters["presentation"]?.DeepClone(), ["provenance"] = parameters["provenance"]?.DeepClone(), ["ux"] = parameters["ux"]?.DeepClone(), ["profile"] = parameters["profile"]?.DeepClone(), ["authoringHash"] = parameters["authoringHash"]?.DeepClone() }.ToString(Formatting.None));
            foreach (var screen in ((JArray)layout["screens"]).OfType<JObject>()) SortUiLayoutChildren(root.transform.Find(screen.Value<string>("id")), definitions.ToDictionary(d => d.Value<string>("id")));
            EditorUtility.SetDirty(controller); EditorSceneManagerMarkDirty();
        }

        private static void ExportUiDesignProperties(GameObject element, JObject definition)
        {
            var style = definition["style"] as JObject ?? new JObject();
            // A transient focused/disabled appearance is an observation, not an edit of authored normal state.
            var visual = element.GetComponent<AInvilUiPresentation>();
            if (visual != null && visual.CurrentState != "normal") return;
            var opacity = Mathf.Clamp01(style.Value<float?>("opacity") ?? 1);
            var image = element.GetComponent<Image>();
            if (image != null) { if (opacity > 0) { var color = image.color; color.a = Mathf.Clamp01(color.a / opacity); style["backgroundColor"] = "#" + ColorUtility.ToHtmlStringRGBA(color); } style["spriteAssetPath"] = image.sprite == null ? "" : AssetDatabase.GetAssetPath(image.sprite); }
            foreach (var text in element.GetComponentsInChildren<Component>(true))
            {
                if (text == null || text.gameObject != element && text.transform.parent != element.transform) continue;
                if (text is Text legacy) { if (opacity > 0) { var color = legacy.color; color.a = Mathf.Clamp01(color.a / opacity); style["textColor"] = "#" + ColorUtility.ToHtmlStringRGBA(color); } style["fontSize"] = legacy.fontSize; break; }
                if (text.GetType().Name == "TextMeshProUGUI") { var color = text.GetType().GetProperty("color")?.GetValue(text, null); if (color is Color c && opacity > 0) { c.a = Mathf.Clamp01(c.a / opacity); style["textColor"] = "#" + ColorUtility.ToHtmlStringRGBA(c); } style["fontSize"] = Convert.ToSingle(text.GetType().GetProperty("fontSize")?.GetValue(text, null) ?? 24); break; }
            }
            definition["style"] = style;
        }
    }
}
