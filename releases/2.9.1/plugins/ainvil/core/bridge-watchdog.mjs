import { spawn } from "node:child_process";
import { readFile, realpath, access, lstat } from "node:fs/promises";
import path from "node:path";
import { normalizeProjectPath } from "./validation-coverage.mjs";
import { writeArtifact } from "./artifact-io.mjs";

export async function recoverBridge({ projectRoot, workspaceRoot, config = {}, probe, launch, sleep, signal } = {}) {
  projectRoot = await realpath(path.resolve(projectRoot)); workspaceRoot = await realpath(path.resolve(workspaceRoot));
  await guardDestination(path.join(workspaceRoot, "state/workspace_manifest.json"), workspaceRoot);
  await guardDestination(path.join(workspaceRoot, "state/bridge_recovery.json"), workspaceRoot);
  await guardDestination(path.join(workspaceRoot, "reports/bridge_recovery.json"), workspaceRoot);
  const manifest = await readFile(path.join(workspaceRoot, "state/workspace_manifest.json"), "utf8").then(JSON.parse);
  if (await projectIdentity(manifest.unityProjectPath) !== await projectIdentity(projectRoot)) throw new Error("Recovery workspace belongs to another Unity project.");
  const relative = path.relative(projectRoot, workspaceRoot).replaceAll("\\", "/");
  if (!relative || /^Assets(?:\/|$)/i.test(relative)) throw new Error("Recovery workspace must be separate from the Unity project root and Assets.");
  const persisted = await readFile(path.join(workspaceRoot, "state/bridge_recovery.json"), "utf8").then(JSON.parse).catch((error) => { if (error.code === "ENOENT") return {}; throw error; });
  config = { maxAttempts: 6, initialDelayMs: 1000, maxDelayMs: 30000, probeTimeoutMs: 3000, launchTimeoutMs: 15000, totalTimeoutMs: 120000, ...persisted, ...config };
  for (const [key, min, max] of [["maxAttempts", 1, 30], ["initialDelayMs", 0, 60000], ["maxDelayMs", 0, 60000],
    ["probeTimeoutMs", 1, 60000], ["launchTimeoutMs", 1, 60000], ["totalTimeoutMs", 1, 1800000]]) {
    if (!Number.isInteger(config[key]) || config[key] < min || config[key] > max) throw new Error(`${key} must be an integer between ${min} and ${max}.`);
  }
  const endpoint = new URL(config.unityUrl || "http://127.0.0.1:17777/rpc");
  if (!["http:", "https:"].includes(endpoint.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname)) throw new Error("Bridge recovery requires a local HTTP endpoint.");
  const deadline = Date.now() + config.totalTimeoutMs;
  const result = { schemaVersion: "1.0.0", projectRoot, workspaceRoot, startedAt: new Date().toISOString(), status: "EnvironmentBlocked", attempts: [], launch: null,
    limits: { maxAttempts: config.maxAttempts, totalTimeoutMs: config.totalTimeoutMs, probeTimeoutMs: config.probeTimeoutMs }, liveUnityChecked: false };
  let launchAttempted = false;
  const inspect = probe || (async ({ signal }) => {
    const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ method: "unity_get_status", params: {} }), signal });
    if (!response.ok) throw new Error(`Bridge HTTP ${response.status}`);
    const body = await response.json(); if (body.error) throw new Error(JSON.stringify(body.error)); return body.result ?? body;
  });
  const start = launch || (async ({ signal }) => {
    if (!config.editorPath) throw new Error("Configure editorPath before allowing launch recovery.");
    if (await exists(path.join(projectRoot, "Temp/UnityLockfile"))) return { skipped: true, reason: "Unity project lock exists; waiting for the existing Editor." };
    if (signal.aborted) throw signal.reason;
    const executable = await realpath(path.resolve(config.editorPath));
    if (signal.aborted) throw signal.reason;
    const child = spawn(executable, ["-projectPath", projectRoot, "-executeMethod", "Codex.UnityBridge.Editor.CodexUnityBridgeServer.StartServer"], { windowsHide: true, detached: true, stdio: "ignore" });
    await new Promise((resolve, reject) => { child.once("spawn", resolve); child.once("error", reject); }); child.unref();
    return { pid: child.pid, note: "Recovery cancellation does not close an Editor that was launched." };
  });
  try {
    for (let attempt = 1; attempt <= config.maxAttempts; attempt++) {
      checkBudget();
      const entry = { attempt, startedAt: new Date().toISOString() }; result.attempts.push(entry);
      try {
        result.liveUnityChecked = !probe;
        const status = await bounded(inspect, config.probeTimeoutMs, "Probe");
        if (!probe) result.liveUnityChecked = true;
        if (!status || typeof status.projectPath !== "string" || !status.projectPath.trim()) {
          result.status = "ProjectIdentityUnknown"; entry.error = "Connected bridge did not identify its Unity project; no launch attempted."; break;
        }
        let identity;
        try { identity = await bounded(() => projectIdentity(status.projectPath), config.probeTimeoutMs, "Identity"); }
        catch (error) {
          if (signal?.aborted || error.code === "RecoveryDeadline") throw error;
          result.status = "ProjectIdentityUnknown"; entry.error = `Project identity could not be checked: ${error.message}`; break;
        }
        if (identity !== normalizeProjectPath(projectRoot)) {
          result.status = "ProjectMismatch"; entry.error = "Connected Editor belongs to another project; no launch attempted."; break;
        }
        result.status = "Ready"; entry.connected = true; break;
      } catch (error) {
        entry.error = error.message;
        if (signal?.aborted || error.code === "RecoveryDeadline") throw error;
        if (config.allowLaunch === true && !launchAttempted) {
          launchAttempted = true;
          try { result.launch = await bounded(start, config.launchTimeoutMs, "Launch"); }
          catch (launchError) {
            entry.launchError = launchError.message;
            if (signal?.aborted || launchError.code === "RecoveryDeadline") throw launchError;
            result.status = "LaunchFailed"; break;
          }
        }
      }
      if (attempt < config.maxAttempts) {
        const ms = Math.min(config.maxDelayMs, config.initialDelayMs * 2 ** (attempt - 1));
        entry.nextDelayMs = ms;
        await bounded((context) => sleep ? sleep(ms, context) : abortableDelay(ms, context.signal), ms + 1000, "Delay");
      }
    }
  } catch (error) {
    result.status = signal?.aborted ? "Cancelled" : error.code === "RecoveryDeadline" ? "TimedOut" : "EnvironmentBlocked";
    result.error = error.message;
  } finally {
    result.finishedAt = new Date().toISOString();
    result.elapsedMs = config.totalTimeoutMs - Math.max(0, deadline - Date.now());
    await writeArtifact(path.join(workspaceRoot, "reports/bridge_recovery.json"), `${JSON.stringify(result, null, 2)}\n`);
  }
  return result;

  function checkBudget() {
    if (signal?.aborted) throw new Error("Recovery cancelled.");
    if (Date.now() >= deadline) throw Object.assign(new Error("Recovery total timeout exceeded."), { code: "RecoveryDeadline" });
  }
  async function bounded(operation, timeoutMs, label) {
    checkBudget();
    const remaining = deadline - Date.now(), ms = Math.min(timeoutMs, remaining), controller = new AbortController();
    let timer, abort;
    const stop = new Promise((_, reject) => {
      abort = () => { const error = new Error("Recovery cancelled."); controller.abort(error); reject(error); };
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) abort();
      timer = setTimeout(() => {
        const error = Object.assign(new Error(ms === remaining ? "Recovery total timeout exceeded." : `${label} timed out.`), { code: ms === remaining ? "RecoveryDeadline" : `${label}Timeout` });
        controller.abort(error); reject(error);
      }, ms);
    });
    try { return await Promise.race([Promise.resolve().then(() => operation({ signal: controller.signal })), stop]); }
    finally { clearTimeout(timer); signal?.removeEventListener("abort", abort); controller.abort(); }
  }
}

async function exists(file) { try { await access(file); return true; } catch (error) { if (error.code === "ENOENT") return false; throw error; } }
async function projectIdentity(value) {
  const normalized = normalizeProjectPath(value); if (!normalized) return null;
  try { return normalizeProjectPath(await realpath(normalized)); } catch (error) { if (error.code === "ENOENT") return normalized; throw error; }
}
function abortableDelay(ms, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); reject(new Error("Recovery cancelled.")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true }); if (signal.aborted) abort();
  });
}
async function guardDestination(file, root) {
  try { if ((await lstat(file)).isSymbolicLink()) throw new Error("Recovery report/configuration cannot be a symbolic link."); } catch (error) { if (error.code !== "ENOENT") throw error; }
  let target;
  try { target = await realpath(file); } catch (error) {
    if (error.code !== "ENOENT") throw error;
    try { target = path.join(await realpath(path.dirname(file)), path.basename(file)); } catch (parentError) { if (parentError.code !== "ENOENT") throw parentError; target = path.resolve(file); }
  }
  const relative = path.relative(root, target);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error("Recovery path escapes the selected workspace.");
}
