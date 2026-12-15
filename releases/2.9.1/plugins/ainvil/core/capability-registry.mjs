import { inspectUnityEnvironment } from "./unity-environment.mjs";
import { access, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { normalizeProjectPath } from "./validation-coverage.mjs";
import { getIntegratedContractSupport } from "./execution-contract.mjs";
import { inspectPlatformDeployment } from "./platform-freeze.mjs";

// Static support is deliberately separate from the environment observation below.
export const capabilityDeclarations = Object.freeze([
  ["index.build", "Local", "Write", "Static Analysis", "index"],
  ["context.retrieve", "Local", "Read", "Static Analysis", "index"],
  ["context.plan", "Local", "Read", "Document Review", "workspace"],
  ["production.pipeline", "Pipeline", "Write", "Not Checked", "workspace"],
  ["production.reconcile", "Pipeline", "Read", "Not Checked", "bridge"],
  ["review.modules", "CodexHost", "Write", "Document Review", "workspace"],
  ["specialist.route", "Local", "Read", "Document Review", "workspace"],
  ["review.independent", "CodexHost", "Write", "Document Review", "workspace"],
  ["improvement.loop", "Local", "Write", "Document Review", "workspace"],
  ["content.plan", "Local", "Read", "Static Analysis", "workspace"],
  ["content.apply", "Unity", "Write", "Unity Inspection", "bridge"],
  ["design.simulate", "Local", "Write", "Static Analysis", "workspace"],
  ["design.exact-balance", "Local", "Read", "Static Analysis", "workspace"],
  ["design.paired-sample-assessment", "Local", "Read", "Static Analysis", "workspace"],
  ["qa.route", "Local", "Read", "Document Review", "workspace"],
  ["qa.golden-draft", "Local", "Read", "Static Analysis", "workspace"],
  ["qa.content-traces", "Local", "Read", "Static Analysis", "workspace"],
  ["qa.face-mapping", "Local", "Read", "Static Analysis", "workspace"],
  ["qa.pixel-grid", "Local", "Read", "Static Analysis", "workspace"],
  ["qa.platform-matrix", "Local", "Read", "Static Analysis", "workspace"],
  ["level.analyze", "Local", "Write", "Static Analysis", "workspace"],
  ["evaluation.campaign", "Local", "Write", "Not Checked", "workspace"],
  ["ui.resolve", "Local", "Read", "Static Analysis", "workspace"],
  ["ui.merge", "Local", "Read", "Static Analysis", "workspace"],
  ["ui.apply", "Unity", "Write", "Unity Inspection", "bridge"],
  ["ui.export", "Unity", "Read", "Unity Inspection", "bridge"],
  ["unity.compile", "Unity", "Execute", "Compile Verified", "bridge"],
  ["playtest.regression", "Unity", "Execute", "Runtime Tested", "runtime"],
  ["playtest.goal", "Unity", "Execute", "Not Checked", "runtime"],
  ["evidence.assess", "Local", "Read", "Static Analysis", "workspace"],
  ["data.retention", "Local", "Write", "Static Analysis", "workspace"],
  ["experiment.record", "Local", "Write", "Not Checked", "workspace"]
].map(([capabilityId, provider, requiredPermission, maximumValidationLevel, prerequisite]) => Object.freeze({
  capabilityId, provider, contractVersion: "1.0.0", supported: true, requiredPermission,
  prerequisite, maximumValidationLevel, environment: provider === "Unity" ? "Unity Editor with AInvil Bridge" : "Local Node",
  permissionGranted: false, recovery: prerequisite === "runtime" ? "Inspect cleanup and reconcile before retry" : "Recheck prerequisites before execution"
})));

const exists = async (file) => { try { await access(file); return true; } catch (e) { if (e.code === "ENOENT") return false; throw e; } };
export async function inspectCapabilities({ projectRoot, workspaceRoot = path.join(projectRoot, ".ainvil"), inspectUnity = false, unityUrl = "http://127.0.0.1:17777/rpc", probeTimeoutMs = 1500, bridgeProbe } = {}) {
  projectRoot = await realpath(path.resolve(projectRoot));
  workspaceRoot = path.resolve(workspaceRoot);
  if (!Number.isInteger(probeTimeoutMs) || probeTimeoutMs < 1 || probeTimeoutMs > 10000) throw new Error("Capability probe timeout must be 1–10000 ms");
  let manifest = null, workspaceReason = "Initialize the selected project's workspace";
  try {
    manifest = JSON.parse(await readFile(path.join(workspaceRoot, "state/workspace_manifest.json"), "utf8"));
    const bound = await realpath(manifest.unityProjectPath);
    if (normalizeProjectPath(bound) !== normalizeProjectPath(projectRoot)) { manifest = null; workspaceReason = "Workspace belongs to a different checkout; use explicit adoption"; }
  } catch (e) { if (!["ENOENT", "ENOTDIR"].includes(e.code)) workspaceReason = `Workspace cannot be read: ${e.message}`; }
  const indexReady = Boolean(manifest) && await exists(path.join(workspaceRoot, "index/project-index.json"));
  const bridge = { readiness: "Unknown", runtimeReadiness: "Unknown", observedAt: null, reason: "Unity not probed; request inspectUnity to observe current readiness", status: null };
  if (inspectUnity || bridgeProbe) {
    bridge.observedAt = new Date().toISOString();
    try {
      const endpoint = new URL(unityUrl);
      if (!["http:", "https:"].includes(endpoint.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)) throw new Error("Capability probes require a local Unity endpoint");
      const rpc = async (method) => {
        const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ method, params: {} }), signal: AbortSignal.timeout(probeTimeoutMs) });
        const body = await response.json(); if (!response.ok || body.error) throw new Error(body.error?.message || `Unity HTTP ${response.status}`); return body.result ?? body;
      };
      const probe = bridgeProbe || (async () => ({ status: await rpc("unity_get_status"), compile: await rpc("unity_compile_status"),
        ownership: await rpc("ainvil_backend_info").catch(() => null) }));
      let timer;
      const result = await Promise.race([Promise.resolve().then(probe), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Unity readiness probe timed out")), probeTimeoutMs * 2 + 100); })]).finally(() => clearTimeout(timer));
      if (typeof result?.status?.projectPath !== "string") throw new Error("Unity did not identify its project");
      const observedProject = normalizeProjectPath(await realpath(result.status.projectPath));
      if (observedProject !== normalizeProjectPath(projectRoot)) throw new Error("Connected Unity Editor belongs to another project");
      bridge.status = { projectPath: result.status.projectPath, isPlaying: result.status.isPlaying === true, isCompiling: result.status.isCompiling === true };
      bridge.ownership = result.ownership || null;
      const busy = result.status.isCompiling === true || result.status.isUpdating === true;
      bridge.readiness = busy ? "Unavailable" : "Available";
      bridge.runtimeReadiness = !busy && result.compile?.editorCanEnterPlayMode === true ? "Available" : "Unavailable";
      bridge.reason = busy ? "Unity is compiling/importing" : bridge.runtimeReadiness === "Available" ? "Selected Editor observed ready; execute-time checks still required" : "Compile status does not establish Play Mode readiness";
    } catch (e) { bridge.readiness = "Unavailable"; bridge.runtimeReadiness = "Unavailable"; bridge.reason = e.message; }
  }
  const capabilities = capabilityDeclarations.map((declaration) => {
    let readiness = manifest ? "Available" : "Unavailable", reason = manifest ? "Selected workspace is initialized" : workspaceReason;
    if (declaration.capabilityId === "index.build" && manifest) reason = "Local indexing can run without Unity";
    if (declaration.capabilityId === "context.retrieve" && manifest && !indexReady) { readiness = "Unavailable"; reason = "Build the selected project's index first"; }
    if (["bridge", "runtime"].includes(declaration.prerequisite) && manifest) { readiness = declaration.prerequisite === "runtime" ? bridge.runtimeReadiness : bridge.readiness; reason = bridge.reason; }
    return { ...declaration, readiness, reason, observedAt: ["bridge", "runtime"].includes(declaration.prerequisite) ? bridge.observedAt : new Date().toISOString() };
  });
  return { schemaVersion: "1.0.0", projectRoot, workspaceRoot, projectId: manifest?.projectId ?? null, workspaceInstanceId: manifest?.workspaceInstanceId ?? null,
    capabilities, bridge, developmentContracts: { integrated: await getIntegratedContractSupport() },
    backendCertification: { status: "Uncertified", executionEnabled: false, advertisedIdentity: bridge.ownership || null,
      evidenceRequired: ["Actual instance binding", "Cross-workspace/backend fence", "Stop and restoration readback", "Original result recollection", "Host restart lookup"],
      reason: "Capability/identity responses and source hashes alone do not certify backend behavior; no default backend certificate is installed" },
    nextActions: [...new Set(capabilities.filter((c) => c.readiness !== "Available").map((c) => c.reason))],
    limitations: ["Readiness is an observation, not permission or validation evidence", "Every operation must recheck its own execution prerequisites"] };
}

export async function buildOnboardingPlan(options) {
  const [report, deployment, unityEnvironment] = await Promise.all([
    inspectCapabilities(options), inspectPlatformDeployment({ referenceRoot: options.deploymentReference }),
    inspectUnityEnvironment(options)
  ]);
  return { ...report, deployment, unityEnvironment, initialized: report.capabilities.find((c) => c.capabilityId === "production.pipeline").readiness === "Available",
    dataPolicy: { shared: ["ProjectSettings/AInvilProjectIdentity.json", "docs/ui", "Assets (authored UI fonts/sprites/materials)"],
      regenerate: [".ainvil/index", ".ainvil/generated"], retain: [".ainvil/validation/evidence", ".ainvil/workflow", ".ainvil/playtests"], localOnly: [".ainvil/memory leases", ".ainvil/state instance/locks", "installation backups"] },
    applied: false };
}
