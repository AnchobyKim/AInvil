using System;
using System.IO;
using System.Diagnostics;
using System.Linq;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Newtonsoft.Json.Linq;
using UnityEditor;
using UnityEngine;

namespace Codex.UnityBridge.Editor
{
    // A backend command fence, not a host scheduler. All entry points run on the Editor main thread.
    public static partial class CodexUnityBridgeServer
    {
        private static JObject ownershipJournal;
        private static string backendInstance;
        private static string OwnershipDirectory => Path.Combine(Path.GetDirectoryName(Application.dataPath), "Library", "AInvilOwnership");
        private static long OwnershipNow => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        private static string OwnershipProject => CanonicalOwnershipPath(Path.GetDirectoryName(Application.dataPath));
#if UNITY_EDITOR_WIN
        [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        private static extern uint GetLongPathName(string shortPath, System.Text.StringBuilder longPath, uint size);
#endif
        private static string CanonicalOwnershipPath(string value)
        {
            if (string.IsNullOrEmpty(value)) return "";
            value = Path.GetFullPath(value);
#if UNITY_EDITOR_WIN
            var expanded = new System.Text.StringBuilder(32768);
            if (GetLongPathName(value, expanded, 32768) > 0) value = expanded.ToString();
#endif
            return value.Replace('\\', '/').TrimEnd('/');
        }
        private static bool OwnershipProjectMatches(string value) => string.Equals(CanonicalOwnershipPath(value), OwnershipProject,
            Application.platform == RuntimePlatform.WindowsEditor ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal);

        private static void LoadOwnership()
        {
            if (ownershipJournal != null) return;
            backendInstance = SessionState.GetString("AInvil.BackendInstance", "");
            if (string.IsNullOrEmpty(backendInstance))
            {
                backendInstance = Guid.NewGuid().ToString("N");
                SessionState.SetString("AInvil.BackendInstance", backendInstance);
            }
            Directory.CreateDirectory(OwnershipDirectory);
            var file = Path.Combine(OwnershipDirectory, "journal.json");
            // Malformed journals deliberately fail closed. A process/domain restart never erases ownership.
            ownershipJournal = File.Exists(file) ? ParseOwnershipRecord(File.ReadAllText(file)) : new JObject { ["generation"] = 0L };
            if (ownershipJournal.Value<long?>("generation") == null) { ownershipJournal = null; throw new InvalidOperationException("Ownership journal invalid"); }
        }

        private static void WriteOwnershipFile(string file, JToken value)
        {
            var temp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                using (var writer = new StreamWriter(stream)) { writer.Write(value.ToString()); writer.Flush(); stream.Flush(true); }
                for (var attempt = 0; ; attempt++)
                {
                    try { if (File.Exists(file)) File.Replace(temp, file, null); else File.Move(temp, file); break; }
                    catch (IOException) { if (attempt >= 7) throw; System.Threading.Thread.Sleep(Math.Min(100, 10 << attempt)); }
                    catch (UnauthorizedAccessException) { if (attempt >= 7) throw; System.Threading.Thread.Sleep(Math.Min(100, 10 << attempt)); }
                }
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }
        private static void SaveOwnership()
        {
            try { WriteOwnershipFile(Path.Combine(OwnershipDirectory, "journal.json"), ownershipJournal); }
            catch { ownershipJournal = null; throw; }
        }
        private static JObject CurrentOwner => ownershipJournal["owner"] as JObject;
        private static string OperationFile(string attempt)
        {
            if (string.IsNullOrEmpty(attempt) || !Regex.IsMatch(attempt, "^ATTEMPT-[a-f0-9-]+$")) throw new InvalidOperationException("Invalid operation ID");
            return Path.Combine(OwnershipDirectory, attempt + ".json");
        }
        private static JObject PublicOwner(JObject owner)
        {
            if (owner == null) return null;
            var result = (JObject)owner.DeepClone(); result.Remove("token");
            result["expired"] = owner.Value<string>("state") == "Expired" || OwnershipNow >= owner.Value<long>("expiresAtMs");
            result["instanceCurrent"] = owner.Value<string>("backendInstanceId") == backendInstance;
            return result;
        }
        private static JObject RequireOwnership(JObject proof, bool current = true)
        {
            if (proof == null) throw new InvalidOperationException("BackendOwnershipRequired");
            var saved = current ? CurrentOwner : ParseOwnershipRecord(File.ReadAllText(OperationFile(proof.Value<string>("attemptId"))));
            if (saved == null || saved.Value<string>("token") != proof.Value<string>("token")
                || saved.Value<long>("generation") != proof.Value<long>("generation")
                || saved.Value<string>("backendInstanceId") != proof.Value<string>("backendInstanceId")
                || saved.Value<string>("attemptId") != proof.Value<string>("attemptId")
                || saved.Value<string>("workspaceInstanceId") != proof.Value<string>("workspaceInstanceId")) throw new InvalidOperationException("BackendFenceRejected");
            if (current && saved.Value<string>("backendInstanceId") != backendInstance) throw new InvalidOperationException("BackendInstanceChanged: unresolved previous owner");
            return saved;
        }
        private static JObject OwnershipInfo()
        {
            LoadOwnership();
            return new JObject {
                ["protocolVersion"] = "1.0.0", ["backendId"] = "unity:" + backendInstance, ["backendInstanceId"] = backendInstance,
                ["projectPath"] = OwnershipProject, ["processId"] = Process.GetCurrentProcess().Id,
                ["assemblyModuleId"] = typeof(CodexUnityBridgeServer).Module.ModuleVersionId.ToString(),
                ["identityBasis"] = "Editor SessionState nonce + process ID + actual Application.dataPath; survives domain reload, changes on Editor restart",
                ["generation"] = ownershipJournal["generation"], ["owner"] = PublicOwner(CurrentOwner),
                ["sharedMode"] = ownershipJournal.Value<long>("generation") > 0,
                ["enforcement"] = "Editor main-thread dispatch fence", ["defaultBackendCertified"] = false,
                ["limitations"] = new JArray("Local trusted clients, not hostile-client authentication", "Arbitrary asynchronous game callbacks need independent project readback")
            };
        }
        private static JObject AcquireOwnership(JObject p)
        {
            LoadOwnership();
            if (p.Value<string>("backendInstanceId") != backendInstance || !OwnershipProjectMatches(p.Value<string>("expectedProjectPath")))
                throw new InvalidOperationException("BackendProjectOrInstanceMismatch");
            if (CurrentOwner != null) throw new InvalidOperationException("BackendOwnershipBusy: expiration or host death does not transfer ownership");
            var identity = p["identity"] as JObject;
            if (identity == null || !OwnershipProjectMatches(identity.Value<string>("projectPath"))
                || string.IsNullOrEmpty(identity.Value<string>("workspaceInstanceId")) || identity.Value<string>("backendId") != "unity:" + backendInstance)
                throw new InvalidOperationException("BackendIdentityMismatch");
            var attempt = identity.Value<string>("attemptId"); var operationFile = OperationFile(attempt);
            if (File.Exists(operationFile)) throw new InvalidOperationException("BackendOperationAlreadyExists: original operations cannot be replayed");
            var expires = p.Value<long>("expiresAtMs");
            if (expires <= OwnershipNow || expires > OwnershipNow + 300000) throw new InvalidOperationException("Invalid ownership deadline");
            var owner = new JObject { ["backendInstanceId"] = backendInstance, ["generation"] = checked(ownershipJournal.Value<long>("generation") + 1),
                ["token"] = Guid.NewGuid().ToString("N"), ["attemptId"] = attempt, ["workspaceInstanceId"] = identity["workspaceInstanceId"],
                ["identity"] = identity.DeepClone(), ["expiresAtMs"] = expires, ["state"] = "Owned", ["wasPlaying"] = EditorApplication.isPlaying,
                ["expiresEditorTime"] = EditorApplication.timeSinceStartup + (expires - OwnershipNow) / 1000.0,
                ["driver"] = p["driver"]?.DeepClone(), ["started"] = false, ["driverRestored"] = false, ["driverStopped"] = false };
            ownershipJournal["generation"] = owner["generation"].DeepClone(); ownershipJournal["owner"] = owner;
            SaveOwnership(); WriteOwnershipFile(operationFile, owner);
            return (JObject)owner.DeepClone();
        }
        private static bool SafeOwnershipRead(string method) => method == "unity_get_status" || method == "unity_compile_status"
            || method == "unity_get_hierarchy" || method == "unity_get_game_object" || method == "unity_get_console_logs"
            || method == "unity_get_ui_text";
        private static bool CleanupCommand(string method, JObject p, JObject owner)
        {
            if (method == "unity_exit_play_mode") return owner.Value<bool>("wasPlaying") == false && owner.Value<bool>("driverRestored");
            return method == "unity_invoke_component_method" && JToken.DeepEquals(p["targetPath"], owner["driver"]?["targetPath"])
                && JToken.DeepEquals(p["componentType"], owner["driver"]?["componentType"])
                && new[] { "StopOperation", "GetOperationState", "RestoreOperation", "GetState" }.Contains(p.Value<string>("methodName"));
        }
        private static bool InvocationComponentMatches(string requested, string resolved)
        {
            if (string.IsNullOrEmpty(requested) || string.IsNullOrEmpty(resolved)) return false;
            if (requested == resolved) return true;
            // RequireComponent also accepts Type.Name. Preserve that existing owned-call spelling.
            return requested.IndexOf('.') < 0 && requested.IndexOf('+') < 0
                && requested == resolved.Substring(Math.Max(resolved.LastIndexOf('.'), resolved.LastIndexOf('+')) + 1);
        }
        // Backend-authored metadata is separate from the user method's unchanged "result" payload.
        // Only called after fencing, or for the original owner's internal state readback.
        private static JObject BindInvocationOwnership(JObject owner, JObject p, JToken result)
        {
            if (owner.Value<string>("backendInstanceId") != backendInstance)
                throw new InvalidOperationException("BackendInvocationIdentityMismatch: backend instance");
            var receipt = result as JObject;
            if (receipt == null || receipt["ok"]?.Type != JTokenType.Boolean || receipt.Value<bool>("ok") != true
                || receipt.Value<string>("targetPath") != p.Value<string>("targetPath")
                || !InvocationComponentMatches(p.Value<string>("componentType"), receipt.Value<string>("componentType"))
                || receipt.Value<string>("methodName") != p.Value<string>("methodName"))
                throw new InvalidOperationException("BackendInvocationReceiptInvalid");
            var operation = owner.Value<string>("attemptId");
            var workspace = owner.Value<string>("workspaceInstanceId");
            if (string.IsNullOrEmpty(operation) || string.IsNullOrEmpty(workspace))
                throw new InvalidOperationException("BackendInvocationIdentityMismatch: missing operation/workspace");
            var session = owner.Value<string>("driverSession");
            if (p.Value<string>("methodName") == "BeginOperation"
                && p.Value<string>("targetPath") == owner["driver"]?.Value<string>("targetPath")
                && p.Value<string>("componentType") == owner["driver"]?.Value<string>("componentType"))
            {
                var args = p["args"] as JArray;
                if (args?.Count != 2 || args[0].Type != JTokenType.String || args[0].Value<string>() != operation
                    || args[1].Type != JTokenType.String || string.IsNullOrEmpty(args[1].Value<string>())
                    || session != null && session != args[1].Value<string>())
                    throw new InvalidOperationException("BackendInvocationIdentityMismatch: BeginOperation arguments");
                session = args[1].Value<string>();
            }
            receipt["invocation"] = new JObject { ["backendInstanceId"] = backendInstance, ["workspaceInstanceId"] = workspace,
                ["operationId"] = operation, ["sessionId"] = session, ["targetPath"] = p["targetPath"],
                ["componentType"] = receipt["componentType"], ["methodName"] = p["methodName"] };
            return receipt;
        }
        private static void ObserveDriver(JObject owner, JObject p, JToken result)
        {
            if (p.Value<string>("targetPath") != owner["driver"]?.Value<string>("targetPath")
                || p.Value<string>("componentType") != owner["driver"]?.Value<string>("componentType")) return;
            var receipt = result as JObject;
            var invocation = receipt?["invocation"] as JObject;
            var method = p.Value<string>("methodName");
            var beginning = method == "BeginOperation";
            var discovery = method == "GetState" && owner.Value<bool?>("started") != true && owner["driverSession"] == null;
            var expectedSession = beginning ? (p["args"] as JArray)?.ElementAtOrDefault(1)?.Value<string>() : owner.Value<string>("driverSession");
            if (receipt == null || receipt["ok"]?.Type != JTokenType.Boolean || receipt.Value<bool>("ok") != true || invocation == null
                || invocation.Value<string>("backendInstanceId") != backendInstance || owner.Value<string>("backendInstanceId") != backendInstance
                || invocation["operationId"]?.Type != JTokenType.String || string.IsNullOrEmpty(invocation.Value<string>("operationId")) || invocation.Value<string>("operationId") != owner.Value<string>("attemptId")
                || invocation.Value<string>("workspaceInstanceId") != owner.Value<string>("workspaceInstanceId")
                || invocation.Value<string>("sessionId") != expectedSession || !discovery && string.IsNullOrEmpty(expectedSession)
                || beginning && (p["args"] as JArray)?.ElementAtOrDefault(0)?.Value<string>() != owner.Value<string>("attemptId")
                || invocation.Value<string>("targetPath") != p.Value<string>("targetPath") || receipt.Value<string>("targetPath") != p.Value<string>("targetPath")
                || invocation.Value<string>("componentType") != receipt.Value<string>("componentType")
                || !InvocationComponentMatches(p.Value<string>("componentType"), receipt.Value<string>("componentType"))
                || invocation.Value<string>("methodName") != method || receipt.Value<string>("methodName") != method)
                throw new InvalidOperationException("BackendInvocationIdentityMismatch: driver receipt");

            var value = receipt["result"]; // Legacy return-value field is preserved, including strings.
            var payload = value as JObject;
            if (payload == null && value?.Type == JTokenType.String && receipt.Value<string>("returnType") == "System.String"
                && (method == "GetDebugStateJson" || method == "GetTraceJson"))
            {
                try { payload = JToken.Parse(value.Value<string>()) as JObject; }
                catch (Newtonsoft.Json.JsonReaderException error) { throw new InvalidOperationException("BackendDriverPayloadInvalid: malformed JSON", error); }
            }
            if (payload == null) throw new InvalidOperationException("BackendDriverPayloadInvalid: expected object payload");
            var stateReceipt = new[] { "GetState", "BeginOperation", "GetOperationState", "StopOperation", "RestoreOperation" }.Contains(method);
            if (!discovery && (stateReceipt || payload.Property("operationId") != null)
                && (payload["operationId"]?.Type != JTokenType.String || payload.Value<string>("operationId") != invocation.Value<string>("operationId")))
                throw new InvalidOperationException("BackendInvocationIdentityMismatch: payload operation");
            if (stateReceipt && (payload["accepted"]?.Type != JTokenType.Boolean || payload.Value<bool>("accepted") != true)
                || (stateReceipt || payload.Property("sessionId") != null) && (payload["sessionId"]?.Type != JTokenType.String
                    || !discovery && payload.Value<string>("sessionId") != expectedSession || discovery && string.IsNullOrEmpty(payload.Value<string>("sessionId"))))
                throw new InvalidOperationException("BackendInvocationIdentityMismatch: payload session/acceptance");
            foreach (var field in new[] { "executionQuiescent", "environmentRestored", "anyKeyPressed" })
                if (payload.Property(field) != null && payload[field].Type != JTokenType.Boolean)
                    throw new InvalidOperationException("BackendDriverPayloadInvalid: " + field);
            if (discovery || !stateReceipt) return; // Discovery and game/debug payloads never establish stop/restoration.
            if (beginning) { owner["started"] = true; owner["driverSession"] = expectedSession; }
            if (payload.Value<bool?>("executionQuiescent") == true) owner["driverStopped"] = true;
            if (payload.Value<bool?>("environmentRestored") == true && payload.Value<bool?>("anyKeyPressed") == false) owner["driverRestored"] = true;
        }
        private static JObject ObserveOwnership(JObject owner)
        {
            if (owner.Value<string>("state") == "Released" && owner["releaseReceipt"] is JObject released) return (JObject)released.DeepClone();
            if (owner.Value<string>("backendInstanceId") != backendInstance)
                return new JObject { ["owner"] = PublicOwner(owner), ["executionQuiescent"] = false, ["environmentRestored"] = false, ["applicationStatus"] = "Unknown", ["instanceChanged"] = true };
            if (owner.Value<string>("state") != "Released" && owner.Value<bool>("started") && EditorApplication.isPlaying && owner["driver"] is JObject binding)
            {
                var p = (JObject)binding.DeepClone(); p["methodName"] = "GetOperationState";
                p["args"] = new JArray(owner["attemptId"], owner["driverSession"]); p["requirePlaying"] = true;
                try { ObserveDriver(owner, p, BindInvocationOwnership(owner, p, InvokeComponentMethod(p))); }
                catch (Exception error) { owner["driverStopped"] = false; owner["driverRestored"] = false; owner["driverObservationError"] = error.Message; }
            }
            var notApplied = !owner.Value<bool>("started") && owner.Value<bool?>("hasCommands") != true;
            var quiet = (owner.Value<bool>("driverStopped") || notApplied) && owner.Value<string>("state") != "Owned" && owner["uncertainCommand"] == null;
            var restored = quiet && (owner.Value<bool>("driverRestored") || notApplied) && EditorApplication.isPlaying == owner.Value<bool>("wasPlaying");
            return new JObject { ["owner"] = PublicOwner(owner), ["started"] = owner["started"], ["executionQuiescent"] = quiet,
                ["environmentRestored"] = restored, ["applicationStatus"] = quiet ? notApplied ? "NotApplied" : "Applied" : "Unknown" };
        }
        private static JToken DispatchOwned(string method, JObject p, JObject proof)
        {
            LoadOwnership();
            if (CurrentOwner?.Value<string>("backendInstanceId") == backendInstance && CurrentOwner.Value<string>("state") == "Owned"
                && (OwnershipNow >= CurrentOwner.Value<long>("expiresAtMs") || EditorApplication.timeSinceStartup >= CurrentOwner.Value<double>("expiresEditorTime")))
            {
                CurrentOwner["state"] = "Expired"; SaveOwnership(); WriteOwnershipFile(OperationFile(CurrentOwner.Value<string>("attemptId")), CurrentOwner);
            }
            if (method == "ainvil_backend_info") return OwnershipInfo();
            if (method == "ainvil_backend_acquire") return AcquireOwnership(p);
            if (method == "ainvil_backend_status")
            {
                var original = RequireOwnership(proof, false);
                if (CurrentOwner?.Value<string>("attemptId") == original.Value<string>("attemptId")) original = CurrentOwner;
                return ObserveOwnership(original);
            }
            if (method == "ainvil_backend_collect") { var original = RequireOwnership(proof, false); return original["packet"]?.DeepClone() ?? throw new InvalidOperationException("CollectionMissing"); }
            if (method == "ainvil_backend_render_collect") { var original = RequireOwnership(proof, false); return ParseOwnershipRecord(File.ReadAllText(Path.Combine(OwnershipDirectory, original.Value<string>("attemptId") + "-render.json"))); }
            if (method == "ainvil_backend_release")
            {
                var original = RequireOwnership(proof, false);
                if (original.Value<string>("state") == "Released") return ObserveOwnership(original);
            }
            if (method.StartsWith("ainvil_backend_"))
            {
                var owner = RequireOwnership(proof);
                if (method == "ainvil_backend_stop") owner["state"] = "Stopping"; // revoke before any later queued command
                else if (method == "ainvil_backend_publish")
                {
                    var packet = p["packet"];
                    if (!JToken.DeepEquals(packet?["identity"], owner["identity"])) throw new InvalidOperationException("Result identity mismatch");
                    if (owner["packet"] != null && !JToken.DeepEquals(owner["packet"], packet)) throw new InvalidOperationException("Immutable backend result conflict");
                    owner["packet"] = packet.DeepClone();
                }
                else if (method == "ainvil_backend_release")
                {
                    var observed = ObserveOwnership(owner);
                    if (observed.Value<bool>("executionQuiescent") != true || observed.Value<bool>("environmentRestored") != true)
                        throw new InvalidOperationException("BackendNeedsReconciliation: stop/restoration unconfirmed");
                    owner["state"] = "Released"; owner["releaseReceipt"] = observed.DeepClone(); WriteOwnershipFile(OperationFile(owner.Value<string>("attemptId")), owner);
                    ownershipJournal.Remove("owner"); SaveOwnership(); return observed;
                }
                else throw new InvalidOperationException("Unsupported ownership command");
                SaveOwnership(); WriteOwnershipFile(OperationFile(owner.Value<string>("attemptId")), owner); return ObserveOwnership(owner);
            }
            var active = CurrentOwner;
            // Explicit adoption is sticky: an idle shared backend cannot be bypassed through an old uncredentialed writer.
            // Cold, never-adopted backends preserve their existing legacy behavior.
            if (ownershipJournal.Value<long>("generation") > 0 && proof == null && !SafeOwnershipRead(method))
                throw new InvalidOperationException("BackendOwnershipRequired: shared backend mode");
            if (proof != null) RequireOwnership(proof); // delayed credentials are rejected even after release
            if (active != null && !SafeOwnershipRead(method))
            {
                var owner = RequireOwnership(proof);
                if (method == "unity_execute_batch") throw new InvalidOperationException("Owned batch unsupported: nested commands must be fenced individually");
                if ((owner.Value<string>("state") != "Owned" || OwnershipNow >= owner.Value<long>("expiresAtMs")) && !CleanupCommand(method, p, owner))
                    throw new InvalidOperationException("BackendFenceExpiredOrStopped");
            }
            JToken result;
            if (active != null && !SafeOwnershipRead(method) && !(method == "unity_invoke_component_method"
                && CleanupCommand(method, p, active) && new[] { "GetState", "GetOperationState" }.Contains(p.Value<string>("methodName"))))
            {
                active["hasCommands"] = true; SaveOwnership(); WriteOwnershipFile(OperationFile(active.Value<string>("attemptId")), active);
            }
            // A bounded disk retry above can cross the deadline. Recheck immediately before the effect.
            if (active != null && !SafeOwnershipRead(method) && !CleanupCommand(method, p, active)
                && (OwnershipNow >= active.Value<long>("expiresAtMs") || EditorApplication.timeSinceStartup >= active.Value<double>("expiresEditorTime")))
            {
                active["state"] = "Expired"; SaveOwnership(); WriteOwnershipFile(OperationFile(active.Value<string>("attemptId")), active);
                throw new InvalidOperationException("BackendFenceExpiredOrStopped");
            }
            try
            {
                result = method == "ainvil_capture_render" ? CaptureOwnedRenderCommand(RequireOwnership(proof), p) : Dispatch(method, p);
                if (active != null && method == "unity_invoke_component_method")
                {
                    result = BindInvocationOwnership(active, p, result);
                    ObserveDriver(active, p, result); SaveOwnership(); WriteOwnershipFile(OperationFile(active.Value<string>("attemptId")), active);
                }
            }
            catch
            {
                if (active != null && !SafeOwnershipRead(method))
                {
                    active["uncertainCommand"] = new JObject { ["method"] = method, ["atMs"] = OwnershipNow };
                    active["state"] = "NeedsReconciliation";
                    try { SaveOwnership(); WriteOwnershipFile(OperationFile(active.Value<string>("attemptId")), active); }
                    catch (Exception persistenceError) { UnityEngine.Debug.LogError("Ownership failure persistence: " + persistenceError.Message); }
                }
                throw;
            }
            return result;
        }

        private static JArray CaptureVector(Vector3 v) => new JArray(v.x, v.y, v.z);
        private static JArray CaptureRect(Rect r) => new JArray(r.x, r.y, r.width, r.height);
        private static string CaptureDigest(byte[] bytes) { using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant(); }

        private sealed class CaptureValidationException : InvalidOperationException
        {
            public CaptureValidationException(string condition, string message) : base(message) { Condition = condition; }
            public string Condition { get; }
        }

        private static void RequireCapture(bool condition, string code, string message)
        {
            if (!condition) throw new CaptureValidationException(code, message);
        }

        private static JObject CaptureOwnedRenderCommand(JObject owner, JObject p)
        {
            var operationId = owner.Value<string>("attemptId");
            var sessionId = owner.Value<string>("driverSession");
            var commandId = p.Value<string>("captureCommandId");
            var file = Path.Combine(OwnershipDirectory, operationId + "-render.json");
            string rejectionFile = null;
            if (commandId != null)
            {
                if (!Guid.TryParseExact(commandId, "D", out _) || string.IsNullOrEmpty(sessionId)
                    || p.Value<string>("captureSessionId") != sessionId || string.IsNullOrEmpty(p.Value<string>("measurementId")))
                    throw new InvalidOperationException("Invalid render command identity");
                rejectionFile = Path.Combine(OwnershipDirectory, operationId + "-render-rejected-" + commandId + ".json");
                if (File.Exists(rejectionFile)) throw new InvalidOperationException("Capture command already rejected");
            }
            if (File.Exists(file)) throw new InvalidOperationException("CaptureAlreadyExists: recollect original operation instead");
            if (owner.Value<string>("state") != "Owned" || owner.Value<bool>("started") != true || !EditorApplication.isPlaying
                || string.IsNullOrEmpty(sessionId)) throw new InvalidOperationException("Render requires an actually started owned operation");

            var pipeline = UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline;
            var urp = pipeline != null && pipeline.GetType().FullName == "UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset";
            var width = p.Value<int>("width"); var height = p.Value<int>("height");
            var scene = UnityEngine.SceneManagement.SceneManager.GetActiveScene();
            var camera = FindCaptureTarget(p.Value<string>("cameraPath"))?.GetComponent<Camera>();
            var rect = p["viewport"] as JArray ?? new JArray(0, 0, 1, 1);
            var canvases = new List<Tuple<string, Canvas>>();
            try
            {
                var requestedPipeline = p.Value<string>("renderPipeline");
                RequireCapture(SystemInfo.graphicsDeviceType != UnityEngine.Rendering.GraphicsDeviceType.Null
                    && (urp ? requestedPipeline == "URP" : pipeline == null && (requestedPipeline == null || requestedPipeline == "BuiltIn")),
                    "RenderUnsupported", "Explicit matching Built-in/URP graphics device required");
                RequireCapture(width >= 32 && height >= 32 && width <= 2048 && height <= 2048 && !string.IsNullOrEmpty(p.Value<string>("measurementId")),
                    "Bounds", "Invalid capture bounds/measurement");
                RequireCapture(scene.path == p.Value<string>("scenePath"), "Scene", "Render scene mismatch");
                RequireCapture(camera && camera.isActiveAndEnabled, "Camera", "Active capture camera missing");
                var projection = p.Value<string>("projection");
                RequireCapture(projection == null || projection == (camera.orthographic ? "Orthographic" : "Perspective"),
                    "Projection", "Camera projection mismatch");
                RequireCapture((p["viewport"] == null || p["viewport"] is JArray) && rect.Count == 4
                    && rect.All(x => CaptureNumeric(x) && x.Value<double>() >= 0 && x.Value<double>() <= 1)
                    && rect[2].Value<float>() > 0 && rect[3].Value<float>() > 0
                    && rect[0].Value<double>() + rect[2].Value<double>() <= 1 && rect[1].Value<double>() + rect[3].Value<double>() <= 1,
                    "Viewport", "Invalid viewport");
                foreach (var canvasPath in CapturePaths(p, "canvasPaths", 50))
                {
                    var canvas = FindCaptureTarget(canvasPath)?.GetComponent<Canvas>();
                    RequireCapture(canvas && canvas.isActiveAndEnabled, "Canvas", "Requested active Canvas missing");
                    RequireCapture(canvas.renderMode != RenderMode.ScreenSpaceOverlay || p.Value<bool>("includeOverlay"),
                        "Overlay", "Overlay Canvas requires explicit offscreen conversion permission");
                    RequireCapture(canvas.renderMode != RenderMode.ScreenSpaceCamera || canvas.worldCamera == camera,
                        "CanvasCamera", "Canvas uses another camera");
                    canvases.Add(Tuple.Create(canvasPath, canvas));
                }
                RequireCapture(p["canvasScaleFactors"] == null || p["canvasScaleFactors"] is JObject, "CanvasScale", "Invalid Canvas scale map");
                if (p["canvasScaleFactors"] is JObject scales)
                    foreach (var scale in scales.Properties())
                        RequireCapture(canvases.Any(x => x.Item1 == scale.Name) && CaptureNumeric(scale.Value)
                            && scale.Value.Value<float>() >= .1f && scale.Value.Value<float>() <= 5,
                            "CanvasScale", "Unsupported capture Canvas scale");
                foreach (var target in CapturePaths(p, "visiblePaths", 100))
                {
                    var visible = FindCaptureTarget(target);
                    RequireCapture(visible && visible.activeInHierarchy, "VisibleTarget", "Requested active visible target missing");
                }
                foreach (var target in CapturePaths(p, "worldPaths", 100))
                {
                    var world = FindCaptureTarget(target);
                    var renderer = world ? world.GetComponent<Renderer>() : null;
                    RequireCapture(world && world.activeInHierarchy && renderer && renderer.enabled, "WorldTarget", "Requested active World Renderer missing");
                }
            }
            catch (CaptureValidationException error) when (rejectionFile != null)
            {
                var rejection = new JObject { ["protocolVersion"] = "I4-1.0.0", ["method"] = "ainvil_capture_render",
                    ["identity"] = owner["identity"].DeepClone(), ["backendInstanceId"] = backendInstance,
                    ["ownershipGeneration"] = owner["generation"], ["sessionId"] = sessionId,
                    ["measurementId"] = p["measurementId"], ["captureCommandId"] = commandId, ["request"] = p.DeepClone(),
                    ["condition"] = error.Condition, ["effectStarted"] = false, ["effectStatus"] = "NotApplied",
                    ["persisted"] = true, ["reason"] = error.Message };
                WriteOwnershipFile(rejectionFile, rejection);
                owner["state"] = "Stopping";
                SaveOwnership(); WriteOwnershipFile(OperationFile(operationId), owner);
                return new JObject { ["captureRejection"] = rejection };
            }

            // Persistence can take time. Recheck the fence before entering the effect phase.
            if (OwnershipNow >= owner.Value<long>("expiresAtMs") || EditorApplication.timeSinceStartup >= owner.Value<double>("expiresEditorTime"))
                throw new InvalidOperationException("BackendFenceExpiredOrStopped");
            return CaptureOwnedRender(owner, p, file, pipeline, urp, width, height, scene, camera, rect, canvases);
        }

        private static GameObject FindCaptureTarget(string path)
        {
            var target = FindGameObjectByPath(path);
            return target && target.scene == UnityEngine.SceneManagement.SceneManager.GetActiveScene() && GetPath(target) == "/" + path.TrimStart('/') ? target : null;
        }

        private static bool CaptureNumeric(JToken token) => (token.Type == JTokenType.Float || token.Type == JTokenType.Integer)
            && !double.IsNaN(token.Value<double>()) && !double.IsInfinity(token.Value<double>());

        private static IEnumerable<string> CapturePaths(JObject p, string key, int limit)
        {
            if (p[key] == null) return Array.Empty<string>();
            var paths = p[key] as JArray;
            RequireCapture(paths != null && paths.Count <= limit && paths.All(x => x.Type == JTokenType.String && !string.IsNullOrWhiteSpace(x.Value<string>())),
                "Paths", "Invalid capture object paths: " + key);
            return paths.Values<string>().ToArray();
        }

        private static JObject CaptureOwnedRender(JObject owner, JObject p, string file, UnityEngine.Rendering.RenderPipelineAsset pipeline,
            bool urp, int width, int height, UnityEngine.SceneManagement.Scene scene, Camera camera, JArray rect, List<Tuple<string, Canvas>> canvases)
        {
            var savedCanvas = canvases.Select(x => Tuple.Create(x.Item2, x.Item2.renderMode, x.Item2.worldCamera, x.Item2.planeDistance, x.Item2.scaleFactor)).ToList();
            var oldTarget = camera.targetTexture; var oldAspect = camera.aspect; var oldRect = camera.rect; var oldActive = RenderTexture.active;
            Canvas.ForceUpdateCanvases();
            Func<JObject> state = () => new JObject { ["targetTexture"] = camera.targetTexture ? GetObjectId(camera.targetTexture) : 0,
                ["position"] = CaptureVector(camera.transform.position), ["rotation"] = CaptureVector(camera.transform.eulerAngles), ["fieldOfView"] = camera.fieldOfView,
                ["orthographic"] = camera.orthographic, ["orthographicSize"] = camera.orthographicSize, ["near"] = camera.nearClipPlane, ["far"] = camera.farClipPlane, ["timeScale"] = Time.timeScale,
                ["aspect"] = camera.aspect, ["rect"] = CaptureRect(camera.rect), ["activeTexture"] = RenderTexture.active ? GetObjectId(RenderTexture.active) : 0,
                ["canvases"] = new JArray(canvases.Select(x => new JObject { ["path"] = x.Item1, ["renderMode"] = x.Item2.renderMode.ToString(),
                    ["camera"] = x.Item2.worldCamera ? GetObjectId(x.Item2.worldCamera) : 0, ["planeDistance"] = x.Item2.planeDistance, ["active"] = x.Item2.gameObject.activeInHierarchy,
                    ["scaleFactor"] = x.Item2.scaleFactor, ["rect"] = CaptureRect(((RectTransform)x.Item2.transform).rect) })) };
            var before = state(); var observedCanvases = new JArray(canvases.Select(x => new JObject { ["path"] = x.Item1,
                ["renderMode"] = x.Item2.renderMode.ToString(), ["active"] = x.Item2.isActiveAndEnabled }));
            RenderTexture rt = null; Texture2D texture = null; byte[] png = null;
            var changes = new JArray(); JObject receipt = null;
            try
            {
                rt = RenderTexture.GetTemporary(width, height, 24, RenderTextureFormat.ARGB32);
                camera.targetTexture = rt; camera.aspect = (float)width / height; camera.rect = new Rect(rect[0].Value<float>(), rect[1].Value<float>(), rect[2].Value<float>(), rect[3].Value<float>());
                changes.Add("Camera.targetTexture/aspect/rect; RenderTexture.active");
                foreach (var x in canvases)
                {
                    if (p["canvasScaleFactors"]?[x.Item1] != null) {
                        var scale = p["canvasScaleFactors"][x.Item1].Value<float>();
                        x.Item2.scaleFactor = scale; changes.Add("Temporary Canvas scale:" + x.Item1);
                    }
                    if (x.Item2.renderMode == RenderMode.ScreenSpaceOverlay)
                    {
                        x.Item2.renderMode = RenderMode.ScreenSpaceCamera; x.Item2.worldCamera = camera; x.Item2.planeDistance = Mathf.Max(camera.nearClipPlane + 0.1f, 1f); changes.Add("Temporary overlay conversion:" + x.Item1);
                    }
                }
                foreach (JObject observed in observedCanvases) { var canvas = canvases.First(x => x.Item1 == observed.Value<string>("path")).Item2; observed["captureRenderMode"] = canvas.renderMode.ToString(); observed["captureScaleFactor"] = canvas.scaleFactor; }
                Canvas.ForceUpdateCanvases();
                if (urp)
                {
                    var request = new UnityEngine.Rendering.RenderPipeline.StandardRequest { destination = rt };
                    if (!UnityEngine.Rendering.RenderPipeline.SupportsRenderRequest(camera, request)) throw new InvalidOperationException("RenderUnsupported: URP StandardRequest unsupported by active renderer");
                    UnityEngine.Rendering.RenderPipeline.SubmitRenderRequest(camera, request);
                }
                else camera.Render();
                RenderTexture.active = rt;
                texture = new Texture2D(width, height, TextureFormat.RGB24, false); texture.ReadPixels(new Rect(0, 0, width, height), 0, 0); texture.Apply(); png = texture.EncodeToPNG();
                Func<string, JObject> project = objectPath => {
                    var go = FindCaptureTarget(objectPath); var renderer = go ? go.GetComponent<Renderer>() : null;
                    var point = go ? (renderer ? renderer.bounds.center : go.transform.position) : Vector3.zero; var projected = camera.WorldToViewportPoint(point);
                    return new JObject { ["path"] = objectPath, ["active"] = go && go.activeInHierarchy, ["world"] = CaptureVector(point), ["projected"] = CaptureVector(projected),
                        ["renderer"] = renderer && renderer.enabled, ["inViewport"] = go && go.activeInHierarchy && projected.z >= camera.nearClipPlane && projected.z <= camera.farClipPlane && projected.x >= 0 && projected.x <= 1 && projected.y >= 0 && projected.y <= 1 };
                };
                var world = new JArray((p["worldPaths"] as JArray ?? new JArray()).Select(x => project(x.ToString())));
                receipt = new JObject { ["protocolVersion"] = "I4-1.0.0", ["kind"] = "ActualUnityRender", ["renderer"] = urp ? "UnityURP.StandardRequest" : "UnityCamera.RenderTexture",
                    ["renderPipeline"] = new JObject { ["kind"] = urp ? "URP" : "BuiltIn", ["type"] = pipeline ? pipeline.GetType().FullName : "BuiltIn", ["assembly"] = pipeline ? pipeline.GetType().Assembly.FullName : typeof(Camera).Assembly.FullName },
                    ["identity"] = owner["identity"].DeepClone(), ["backendInstanceId"] = backendInstance, ["ownershipGeneration"] = owner["generation"],
                    ["sessionId"] = owner["driverSession"], ["measurementId"] = p["measurementId"], ["captureCommandId"] = p["captureCommandId"], ["phase"] = "PostMeasurementCapture",
                    ["scene"] = new JObject { ["path"] = scene.path, ["name"] = scene.name },
                    ["camera"] = new JObject { ["path"] = p["cameraPath"], ["position"] = CaptureVector(camera.transform.position), ["rotation"] = CaptureVector(camera.transform.eulerAngles),
                        ["projection"] = camera.orthographic ? "Orthographic" : "Perspective", ["fieldOfView"] = camera.fieldOfView, ["orthographicSize"] = camera.orthographicSize, ["near"] = camera.nearClipPlane, ["far"] = camera.farClipPlane },
                    ["canvases"] = observedCanvases, ["viewport"] = new JObject { ["width"] = width, ["height"] = height, ["aspect"] = (double)width / height, ["rect"] = rect.DeepClone() },
                    ["frame"] = Time.frameCount, ["time"] = Time.realtimeSinceStartupAsDouble, ["imageSha256"] = CaptureDigest(png), ["environmentChanges"] = changes,
                    ["visibleObjects"] = new JArray((p["visiblePaths"] as JArray ?? new JArray()).Select(x => project(x.ToString()))),
                    ["world3D"] = new JObject { ["observed"] = world.Count > 0 && world.All(x => x.Value<bool>("renderer")), ["objects"] = world },
                    ["captureEffects"] = new JObject { ["inputEvents"] = 0, ["gameplayInvocations"] = 0, ["measurementMixed"] = false },
                    ["limitations"] = new JArray("Built-in offscreen camera render; overlay conversion differs from OS GameView/DPI", "Projection/inViewport is not an occlusion or aesthetics verdict; blind review required", "Camera callbacks/custom scripts may have external effects; use approved instrumentation") };
            }
            finally
            {
                foreach (var x in savedCanvas) { x.Item1.renderMode = x.Item2; x.Item1.worldCamera = x.Item3; x.Item1.planeDistance = x.Item4; x.Item1.scaleFactor = x.Item5; }
                camera.targetTexture = oldTarget; camera.aspect = oldAspect; camera.rect = oldRect; RenderTexture.active = oldActive;
                if (texture) UnityEngine.Object.DestroyImmediate(texture); if (rt) RenderTexture.ReleaseTemporary(rt);
                Canvas.ForceUpdateCanvases();
                var after = state();
                if (!JToken.DeepEquals(before, after)) throw new InvalidOperationException("Capture restoration failed; operation requires reconciliation");
                if (receipt != null) receipt["restoration"] = new JObject { ["status"] = "Passed", ["before"] = before, ["after"] = after };
            }
            // One capture per operation. Recollection reads the original bytes, never renders again.
            var result = new JObject { ["receipt"] = receipt, ["pngBase64"] = Convert.ToBase64String(png) };
            WriteOwnershipFile(file, result); return result;
        }
    }
}
