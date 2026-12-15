using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Newtonsoft.Json.Linq;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;
using Object = UnityEngine.Object;

namespace Codex.UnityBridge.Editor
{
    public static partial class CodexUnityBridgeServer
    {
        private static string ContentHash(string file)
        {
            if (!File.Exists(file)) return null;
            using (var hash = SHA256.Create()) return BitConverter.ToString(hash.ComputeHash(File.ReadAllBytes(file))).Replace("-", "").ToLowerInvariant();
        }
        private static string ContentPath(string root, string asset)
        {
            if (asset == null || !asset.StartsWith("Assets/", StringComparison.Ordinal) || asset.Contains('\\') || asset.Contains(':') || asset.Split('/').Any(p => p == "" || p == "." || p == "..")) throw new ArgumentException("Unsafe content asset path");
            var full = Path.GetFullPath(Path.Combine(root, asset));
            if (!full.StartsWith(Path.GetFullPath(Path.Combine(root, "Assets")) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("Content path escaped Assets");
            for (var parent = full; parent != null && parent.Length >= root.Length; parent = Path.GetDirectoryName(parent))
                if ((File.Exists(parent) || Directory.Exists(parent)) && (File.GetAttributes(parent) & FileAttributes.ReparsePoint) != 0) throw new ArgumentException("Content path cannot traverse links/junctions");
            return full;
        }
        private static void ContentSnapshot(string root, JObject state)
        {
            var file = ContentPath(root, state.Value<string>("assetPath"));
            ContentPath(root, state.Value<string>("assetPath") + ".meta");
            if (File.Exists(file) != state.Value<bool>("exists") || ContentHash(file) != state.Value<string>("sha256") || ContentHash(file + ".meta") != state.Value<string>("metaSha256")) throw new ArgumentException("Content source/import/output drift: " + state.Value<string>("assetPath"));
        }
        private static bool ContentKind(Object asset, string kind)
        {
            switch (kind) {
                case "Texture2D": return asset is Texture2D;
                case "Sprite": return asset is Sprite;
                case "AudioClip": return asset is AudioClip;
                case "Material": return asset is Material;
                case "Prefab": return asset is GameObject go && PrefabUtility.IsPartOfPrefabAsset(go);
                case "AnimationClip": return asset is AnimationClip;
                default: return false;
            }
        }
        private static JObject ContentPipeline(JObject parameters)
        {
            if (EditorApplication.isPlayingOrWillChangePlaymode || EditorApplication.isCompiling || EditorApplication.isUpdating) throw new InvalidOperationException("Content requires an idle Edit Mode editor");
            var operation = parameters.Value<string>("operation");
            if (operation != "inspect" && operation != "apply") throw new ArgumentException("Content operation must be inspect or apply");
            var plan = parameters["plan"] as JObject ?? throw new ArgumentException("Content plan required");
            var root = Path.GetFullPath(Path.GetDirectoryName(Application.dataPath));
            if (!string.Equals(root.TrimEnd('\\', '/'), Path.GetFullPath(plan.Value<string>("projectRoot") ?? "").TrimEnd('\\', '/'), StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("Selected Unity project mismatch");
            var hash = plan.Value<string>("planHash");
            var spec = plan["spec"] as JObject ?? throw new ArgumentException("Content spec required");
            var id = spec.Value<string>("contentId");
            if (plan.Value<string>("schemaVersion") != "1.0.0" || spec.Value<string>("schemaVersion") != "1.0.0" || !Regex.IsMatch(hash ?? "", "^[a-f0-9]{64}$") || !Regex.IsMatch(id ?? "", "^[A-Za-z0-9_-]{1,80}$") || id != plan.Value<string>("contentId")) throw new ArgumentException("Invalid content identity/version");
            foreach (var field in new [] { "requirementIds", "acceptanceIds" }) if (!(spec[field] is JArray trace) || trace.Count == 0 || trace.Any(t => !Regex.IsMatch(t.Value<string>() ?? "", field == "requirementIds" ? "^REQ-[A-Za-z0-9-]+$" : "^AC-[A-Za-z0-9-]+$"))) throw new ArgumentException("Content requires traceability IDs");
            var family = spec.Value<string>("family");
            if (family != "AssetReferences" && family != "SpriteAnimation2D") throw new NotSupportedException("Unsupported content family: " + family);
            var assets = (spec["assets"] as JArray)?.OfType<JObject>().ToArray() ?? throw new ArgumentException("Source assets required");
            if (assets.Length < 1 || assets.Length > 128 || assets.Select(a => a.Value<string>("id")).Distinct().Count() != assets.Length || assets.Select(a => a.Value<string>("assetPath")).Distinct(StringComparer.OrdinalIgnoreCase).Count() != assets.Length) throw new ArgumentException("Invalid/duplicate source assets");
            var inputStates = (plan["inputs"] as JArray)?.OfType<JObject>().ToArray() ?? throw new ArgumentException("Input snapshots required");
            if (!inputStates.Select(s => s.Value<string>("assetPath")).SequenceEqual(assets.Select(a => a.Value<string>("assetPath")))) throw new ArgumentException("Input scope mismatch");
            foreach (var state in inputStates) ContentSnapshot(root, state);
            var blockers = new JArray(); var references = new JArray();
            foreach (var asset in assets) {
                if (!Regex.IsMatch(asset.Value<string>("id") ?? "", "^[A-Za-z0-9_-]{1,80}$") || (asset["guid"] != null && !Regex.IsMatch(asset.Value<string>("guid"), "^[a-fA-F0-9]{32}$"))) throw new ArgumentException("Invalid asset identity/GUID");
                var file = asset.Value<string>("assetPath"); ContentPath(root, file);
                var source = asset["source"] as JObject; var license = source?["license"] as JObject;
                if (!new [] {"Artist", "External", "Generated"}.Contains(source?.Value<string>("kind")) || string.IsNullOrWhiteSpace(source?.Value<string>("uri")) || string.IsNullOrWhiteSpace(license?.Value<string>("id"))) throw new ArgumentException("Source provenance/license missing");
                if (license.Value<string>("status") != "Confirmed") blockers.Add("LicenseNotConfirmed:" + file);
                var candidates = AssetDatabase.LoadAllAssetsAtPath(file);
                var actual = candidates.FirstOrDefault(a => ContentKind(a, asset.Value<string>("kind")));
                if (actual == null) blockers.Add("AssetKindMissing:" + file);
                var guid = AssetDatabase.AssetPathToGUID(file);
                if (asset["guid"] != null && !string.Equals(asset.Value<string>("guid"), guid, StringComparison.OrdinalIgnoreCase)) blockers.Add("GuidMismatch:" + file);
                references.Add(new JObject { ["assetPath"] = file, ["kind"] = asset["kind"], ["guid"] = guid, ["exists"] = actual != null });
            }
            var animations = (spec["animations"] as JArray ?? new JArray()).OfType<JObject>().ToArray();
            var outputRoot = "Assets/AInvilGenerated/Content/" + id;
            var expectedOutputs = family == "SpriteAnimation2D" ? animations.Select(a => outputRoot + "/" + a.Value<string>("id") + ".anim").Concat(new [] { outputRoot + "/Animation.controller", outputRoot + "/" + id + ".prefab" }).ToArray() : Array.Empty<string>();
            var outputs = (plan["outputs"] as JArray)?.OfType<JObject>().ToArray() ?? throw new ArgumentException("Output snapshots required");
            if (!outputs.Select(o => o.Value<string>("assetPath")).SequenceEqual(expectedOutputs)) throw new ArgumentException("Generated output scope mismatch");
            if (expectedOutputs.Any(p => assets.Any(a => string.Equals(p, a.Value<string>("assetPath"), StringComparison.OrdinalIgnoreCase)))) throw new ArgumentException("Source references overlap generated outputs");
            foreach (var output in outputs) ContentSnapshot(root, output);
            JObject sheet = null; JObject sheetAsset = null; int paletteColors = 0;
            JObject alphaEvidence = null;
            if (family == "SpriteAnimation2D") {
                sheet = spec["spriteSheet"] as JObject ?? throw new ArgumentException("Sheet required");
                sheetAsset = assets.FirstOrDefault(a => a.Value<string>("id") == sheet.Value<string>("assetId"));
                if (sheetAsset == null || sheetAsset.Value<string>("kind") != "Texture2D" || !sheetAsset.Value<string>("assetPath").EndsWith(".png", StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("PNG texture source required");
                var decoded = new Texture2D(2, 2, TextureFormat.RGBA32, false);
                try {
                    if (!decoded.LoadImage(File.ReadAllBytes(ContentPath(root, sheetAsset.Value<string>("assetPath"))))) throw new ArgumentException("Cannot decode sheet PNG");
                    if (decoded.width != sheet.Value<int>("width") || decoded.height != sheet.Value<int>("height") || decoded.width > 8192 || decoded.height > 8192) blockers.Add("SheetDimensionsMismatch");
                    var alpha = sheet["alpha"];
                    var palette = sheet["palette"]?["maxColors"];
                    var pixels = alpha != null || palette != null ? decoded.GetPixels32() : null;
                    if (alpha != null) {
                        if (!(alpha is JObject policy) || !policy.HasValues || policy.Properties().Any(property =>
                            (property.Name != "requireTransparent" && property.Name != "requireBinary") ||
                            property.Value.Type != JTokenType.Boolean)) throw new ArgumentException("Invalid sprite alpha policy");
                        var transparent = 0;
                        var partial = 0;
                        foreach (var pixel in pixels) {
                            if (pixel.a == 0) transparent++;
                            else if (pixel.a < 255) partial++;
                        }
                        alphaEvidence = new JObject { ["transparentPixels"] = transparent, ["partialAlphaPixels"] = partial };
                        if (policy.Value<bool?>("requireTransparent") == true && transparent == 0)
                            blockers.Add("TransparentPixelsRequired");
                        if (policy.Value<bool?>("requireBinary") == true && partial > 0)
                            blockers.Add("PartialAlphaNotAllowed");
                    }
                    if (palette != null) {
                        var max = sheet["palette"].Value<int>("maxColors"); if (max < 1 || max > 16777216) throw new ArgumentException("Invalid palette budget");
                        var colors = new HashSet<Color32>(); foreach (var color in pixels) { colors.Add(color); if (colors.Count > max) break; }
                        paletteColors = colors.Count; if (paletteColors > max) blockers.Add("PaletteBudgetExceeded");
                    }
                } finally { Object.DestroyImmediate(decoded); }
                var frames = (sheet["frames"] as JArray)?.OfType<JObject>().ToArray() ?? throw new ArgumentException("Sheet frames required");
                var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                if (frames.Length < 1 || frames.Length > 4096 || animations.Length < 1 || animations.Length > 128 || !Enum.TryParse<FilterMode>(sheet.Value<string>("filterMode"), out _) || sheet.Value<float>("pixelsPerUnit") <= 0 || sheet.Value<float>("pixelsPerUnit") > 10000) throw new ArgumentException("Invalid sheet profile");
                var pivot = sheet["pivot"] as JObject; if (pivot == null || pivot.Value<float>("x") < 0 || pivot.Value<float>("x") > 1 || pivot.Value<float>("y") < 0 || pivot.Value<float>("y") > 1) throw new ArgumentException("Invalid normalized pivot");
                foreach (var frame in frames) {
                    var r = frame["rect"] as JObject;
                    if (!Regex.IsMatch(frame.Value<string>("id") ?? "", "^[A-Za-z0-9_-]{1,80}$") || !names.Add(frame.Value<string>("id")) || r == null || r.Value<int>("x") < 0 || r.Value<int>("y") < 0 || r.Value<int>("width") < 1 || r.Value<int>("height") < 1 || r.Value<int>("x") + r.Value<int>("width") > sheet.Value<int>("width") || r.Value<int>("y") + r.Value<int>("height") > sheet.Value<int>("height")) throw new ArgumentException("Invalid frame rectangle/identity");
                }
                var animationNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var animation in animations) if (!Regex.IsMatch(animation.Value<string>("id") ?? "", "^[A-Za-z0-9_-]{1,80}$") || !animationNames.Add(animation.Value<string>("id")) || animation.Value<float>("fps") <= 0 || animation.Value<float>("fps") > 240 || !(animation["loop"] is JValue loop) || loop.Type != JTokenType.Boolean || !(animation["frames"] is JArray af) || af.Count < 1 || af.Count > 4096 || af.Any(f => !names.Contains(f.Value<string>()))) throw new ArgumentException("Invalid animation frames/fps/loop");
                if (!animationNames.Contains(spec["prefab"]?.Value<string>("defaultAnimationId"))) throw new ArgumentException("Default animation missing");
                if (outputs.Any(o => o.Value<bool>("exists"))) {
                    if (parameters.Value<bool?>("allowOverwrite") != true) blockers.Add("OverwriteNotAuthorized");
                    var existingPrefab = AssetDatabase.LoadAssetAtPath<GameObject>(expectedOutputs.Last());
                    var owner = existingPrefab == null ? null : existingPrefab.GetComponent<AInvilContentMetadata>();
                    if (owner == null || owner.contentId != id || owner.generatedAssetPaths == null || !expectedOutputs.All(p => owner.generatedAssetPaths.Contains(p))) blockers.Add("ExistingOutputsNotOwnedByContent");
                    var controller = AssetDatabase.LoadAssetAtPath<AnimatorController>(outputRoot + "/Animation.controller");
                    if (controller != null && (controller.layers.Length != 1 || controller.layers[0].stateMachine.states.Any(s => !animationNames.Contains(s.state.name) || s.state.transitions.Length != 0 || s.state.behaviours.Length != 0) || controller.layers[0].stateMachine.stateMachines.Length != 0 || controller.layers[0].stateMachine.behaviours.Length != 0 || controller.layers[0].stateMachine.anyStateTransitions.Length != 0 || controller.layers[0].stateMachine.entryTransitions.Length != 0 || controller.parameters.Length != 0)) blockers.Add("ControllerHasAdditionalAuthoring");
                }
            }
            if (operation == "apply" && blockers.Count > 0) throw new InvalidOperationException("Content preflight blocked: " + blockers.ToString(Newtonsoft.Json.Formatting.None));
            if (operation == "apply" && family == "SpriteAnimation2D") ContentApplySprites(spec, sheet, sheetAsset, animations, outputRoot, hash);
            var readback = new JArray();
            foreach (var output in expectedOutputs) readback.Add(new JObject { ["assetPath"] = output, ["exists"] = File.Exists(ContentPath(root, output)), ["guid"] = AssetDatabase.AssetPathToGUID(output), ["sha256"] = ContentHash(ContentPath(root, output)) });
            var importer = sheetAsset == null ? null : AssetImporter.GetAtPath(sheetAsset.Value<string>("assetPath")) as TextureImporter;
            return new JObject { ["ok"] = true, ["operation"] = operation, ["planHash"] = hash, ["projectRoot"] = root, ["applied"] = operation == "apply", ["blockers"] = blockers, ["references"] = references, ["outputs"] = readback,
                ["importProfile"] = importer == null ? null : new JObject { ["pixelsPerUnit"] = importer.spritePixelsPerUnit, ["filterMode"] = importer.filterMode.ToString(), ["spriteMode"] = importer.spriteImportMode.ToString(), ["spriteCount"] = AssetDatabase.LoadAllAssetsAtPath(sheetAsset.Value<string>("assetPath")).OfType<Sprite>().Count(), ["paletteObservedUpToBudgetPlusOne"] = paletteColors },
                ["alphaEvidence"] = alphaEvidence, ["runtimeVerified"] = false, ["qualityVerified"] = false };
        }
        private static void ContentApplySprites(JObject spec, JObject sheet, JObject source, JObject[] animations, string outputRoot, string hash)
        {
            var sourcePath = source.Value<string>("assetPath");
            var importer = AssetImporter.GetAtPath(sourcePath) as TextureImporter;
            if (importer == null) throw new ArgumentException("TextureImporter required");
            importer.textureType = TextureImporterType.Sprite; importer.spriteImportMode = SpriteImportMode.Multiple; importer.spritePixelsPerUnit = sheet.Value<float>("pixelsPerUnit");
            importer.filterMode = (FilterMode)Enum.Parse(typeof(FilterMode), sheet.Value<string>("filterMode")); importer.mipmapEnabled = false; importer.textureCompression = TextureImporterCompression.Uncompressed;
            importer.npotScale = TextureImporterNPOTScale.None; importer.maxTextureSize = 8192;
            var pivot = new Vector2(sheet["pivot"].Value<float>("x"), sheet["pivot"].Value<float>("y"));
#pragma warning disable 0618
            importer.spritesheet = ((JArray)sheet["frames"]).OfType<JObject>().Select(f => { var r = f["rect"]; return new SpriteMetaData { name = f.Value<string>("id"), alignment = (int)SpriteAlignment.Custom, pivot = pivot, rect = new Rect(r.Value<int>("x"), sheet.Value<int>("height") - r.Value<int>("y") - r.Value<int>("height"), r.Value<int>("width"), r.Value<int>("height")) }; }).ToArray();
#pragma warning restore 0618
            importer.SaveAndReimport();
            Directory.CreateDirectory(Path.Combine(Path.GetDirectoryName(Application.dataPath), outputRoot)); AssetDatabase.Refresh();
            var sprites = AssetDatabase.LoadAllAssetsAtPath(sourcePath).OfType<Sprite>().ToDictionary(s => s.name);
            var clips = new Dictionary<string, AnimationClip>();
            foreach (var animation in animations) {
                var name = animation.Value<string>("id"); var fps = animation.Value<float>("fps"); var frames = ((JArray)animation["frames"]).Values<string>().ToArray();
                var clip = new AnimationClip { name = name, frameRate = fps };
                var keys = frames.Select((frame, i) => new ObjectReferenceKeyframe { time = i / fps, value = sprites[frame] }).ToList();
                keys.Add(new ObjectReferenceKeyframe { time = frames.Length / fps, value = sprites[animation.Value<bool>("loop") ? frames[0] : frames.Last()] });
                AnimationUtility.SetObjectReferenceCurve(clip, new EditorCurveBinding { path = "", type = typeof(SpriteRenderer), propertyName = "m_Sprite" }, keys.ToArray());
                var settings = AnimationUtility.GetAnimationClipSettings(clip); settings.loopTime = animation.Value<bool>("loop"); AnimationUtility.SetAnimationClipSettings(clip, settings);
                var clipPath = outputRoot + "/" + name + ".anim"; var existing = AssetDatabase.LoadAssetAtPath<AnimationClip>(clipPath);
                if (existing != null) { EditorUtility.CopySerialized(clip, existing); Object.DestroyImmediate(clip); clip = existing; EditorUtility.SetDirty(existing); } else AssetDatabase.CreateAsset(clip, clipPath);
                clips.Add(name, clip);
            }
            var controllerPath = outputRoot + "/Animation.controller";
            var controller = AssetDatabase.LoadAssetAtPath<AnimatorController>(controllerPath);
            if (controller == null) controller = AnimatorController.CreateAnimatorControllerAtPath(controllerPath);
            var machine = controller.layers[0].stateMachine;
            foreach (var pair in clips) { var state = machine.states.FirstOrDefault(s => s.state.name == pair.Key).state; if (state == null) state = machine.AddState(pair.Key); state.motion = pair.Value; if (pair.Key == spec["prefab"].Value<string>("defaultAnimationId")) machine.defaultState = state; }
            EditorUtility.SetDirty(controller); AssetDatabase.SaveAssets();
            var prefabPath = outputRoot + "/" + spec.Value<string>("contentId") + ".prefab";
            var exists = AssetDatabase.LoadAssetAtPath<GameObject>(prefabPath) != null;
            var go = exists ? PrefabUtility.LoadPrefabContents(prefabPath) : new GameObject(spec.Value<string>("contentId"));
            try {
                var renderer = go.GetComponent<SpriteRenderer>(); if (renderer == null) renderer = go.AddComponent<SpriteRenderer>();
                renderer.sprite = sprites[((JArray)animations.First(a => a.Value<string>("id") == spec["prefab"].Value<string>("defaultAnimationId"))["frames"])[0].Value<string>()];
                var animator = go.GetComponent<Animator>(); if (animator == null) animator = go.AddComponent<Animator>(); animator.runtimeAnimatorController = controller;
                var metadata = go.GetComponent<AInvilContentMetadata>(); if (metadata == null) metadata = go.AddComponent<AInvilContentMetadata>();
                metadata.contentId = spec.Value<string>("contentId"); metadata.planHash = hash; metadata.sourceGuid = AssetDatabase.AssetPathToGUID(sourcePath);
                metadata.generatedAssetPaths = clips.Keys.Select(k => outputRoot + "/" + k + ".anim").Concat(new [] { controllerPath, prefabPath }).ToArray();
                PrefabUtility.SaveAsPrefabAsset(go, prefabPath);
            } finally { if (exists) PrefabUtility.UnloadPrefabContents(go); else Object.DestroyImmediate(go); }
            AssetDatabase.SaveAssets();
        }
    }
}
