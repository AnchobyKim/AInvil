// REQ-AINVIL21-EVALUATION-001: freeze platform first, bind later GDD/task evidence, reuse measured trials.
import path from "node:path";
import { readFile, realpath, stat } from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";
import { semanticWorkspace, withSemanticWorkspaceLock } from "./semantic-lifecycle.mjs";
import { buildProjectIndex } from "./index-store.mjs";
import { createSourceSnapshot } from "./source-snapshot.mjs";
import { executionFingerprint } from "./execution-contract.mjs";
import { verifyPlatformVersion } from "./platform-freeze.mjs";
import { createExperimentPlan, importExperimentRun, analyzeExperiment } from "./experiment-runner.mjs";
import { writeArtifact } from "./artifact-io.mjs";
const safe = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);
async function physical(file) { try { return await realpath(file); } catch (e) { if (e.code !== "ENOENT") throw e; return path.join(await physical(path.dirname(file)), path.basename(file)); } }
async function sealedRef(ref, c) {
  const m = /^(project|workspace):(.+)$/.exec(ref || "");
  if (!m || path.isAbsolute(m[2]) || m[2].split(/[\\/]/).includes("..")) throw new Error("Design/evaluation references must stay inside the selected project/workspace");
  const root = await realpath(m[1] === "project" ? c.projectRoot : c.workspaceRoot), file = await realpath(path.resolve(root, m[2]));
  const rel = path.relative(root, file); if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error("Design reference symlink escapes selected root");
  const info = await stat(file); if (!info.isFile() || info.size > 16 * 1024 * 1024) throw new Error("Campaign evidence must be a file at most 16 MiB");
  const bytes = await readFile(file); if (!bytes.length) throw new Error("Design/evaluation evidence is empty");
  return { ref, sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length };
}
async function campaignPath(c, id) {
  if (!safe(id)) throw new Error("Invalid campaign ID");
  const directory = path.join(c.workspaceRoot, "reports", "campaigns");
  const reportRoot = await realpath(path.join(c.workspaceRoot, "reports"));
  const target = await physical(path.join(directory, `${id}.json`));
  const rel = path.relative(reportRoot, target); if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error("Campaign store escapes workspace reports");
  return target;
}
export function validateEvaluationProtocol(protocol) {
  const errors = [];
  if (protocol?.schemaVersion !== "1.0.0" || !safe(protocol.protocolId)) errors.push("Protocol needs a version and safe ID");
  if (!["platformVersion", "uiWorkflow", "retrieval"].includes(protocol?.comparisonAxis)) errors.push("Seal one comparison axis");
  if (!Array.isArray(protocol?.treatments) || protocol.treatments.length < 2 || protocol.treatments.length > 8 || new Set(protocol.treatments).size !== protocol.treatments.length || protocol.treatments.some((id) => !safe(id))) errors.push("Supply distinct treatment IDs");
  if (!protocol?.treatments?.includes(protocol.baselineTreatment)) errors.push("Declare the baseline treatment");
  for (const field of ["fixedFactors", "rubric", "coldWarmDefinitions"]) if (!protocol?.[field] || typeof protocol[field] !== "object" || Array.isArray(protocol[field]) || !Object.keys(protocol[field]).length) errors.push(`Protocol requires ${field}`);
  if (!Array.isArray(protocol?.tasks) || !protocol.tasks.length || protocol.tasks.length > 100 || protocol.tasks.some((t) => !safe(t.id) || typeof t.objective !== "string" || !t.objective.trim() || !Array.isArray(t.acceptanceIds) || !t.acceptanceIds.length || t.acceptanceIds.some((id) => !/^AC-[A-Za-z0-9-]+$/.test(id)))) errors.push("Seal 1–100 tasks, objectives and acceptance IDs before trials");
  if (Array.isArray(protocol?.tasks) && new Set(protocol.tasks.map((t) => t.id)).size !== protocol.tasks.length) errors.push("Duplicate evaluation task IDs");
  return errors;
}

export const createValidationCampaign = (options) => withSemanticWorkspaceLock(options, async () => {
  const c = await semanticWorkspace(options), errors = validateEvaluationProtocol(options.protocol);
  if (errors.length) throw new Error(errors.join("; "));
  const frozen = await verifyPlatformVersion({ manifestPath: options.freezeManifestPath, ...(options.platformRoot ? { root: options.platformRoot } : {}) });
  if (!frozen.currentSourceMatches || !frozen.archivedSourceMatches) throw new Error("Frozen platform differs from current source or retained baseline; assign a new version before GDD trials");
  if (!Array.isArray(options.designRefs) || !options.designRefs.length || options.designRefs.length > 64) throw new Error("Bind 1–64 independently prepared GDD/design refs before creating a validation campaign");
  const design = await Promise.all(options.designRefs.map((ref) => sealedRef(ref, c)));
  const snapshot = await createSourceSnapshot((await (options.indexBuilder || buildProjectIndex)(c)).index);
  const protocolHash = executionFingerprint(options.protocol), conditions = { ...options.conditions, protocolHash, platformFreezeId: frozen.freezeId,
    designHash: executionFingerprint(design), coldWarmDefinitions: options.protocol.coldWarmDefinitions, fixedFactors: options.protocol.fixedFactors };
  const experiment = await createExperimentPlan({ ...c, experimentId: options.experimentId,
    tasks: options.protocol.tasks.map((task) => ({ ...task, sourceVersion: snapshot.sourceVersion })),
    treatments: options.protocol.treatments, baselineTreatment: options.protocol.baselineTreatment, comparisonAxis: options.protocol.comparisonAxis,
    conditions, repeats: options.repeats ?? 3, memoryModes: options.memoryModes || ["cold", "warm"], trialTimeoutMs: options.trialTimeoutMs ?? 300000 });
  const campaignId = `CAMPAIGN-${randomUUID()}`;
  const campaign = { schemaVersion: "1.0.0", campaignId, projectRoot: c.projectRoot, projectId: c.projectId, workspaceInstanceId: c.workspaceInstanceId, createdAt: new Date().toISOString(),
    freezeManifestPath: frozen.manifestPath, platformFreezeId: frozen.freezeId, platformSourceDigest: frozen.sourceDigest,
    protocol: structuredClone(options.protocol), protocolHash, design, subjectSnapshot: snapshot,
    experimentId: experiment.experimentId, conditionsHash: experiment.conditionsHash,
    limitations: ["Future GDD is bound after platform freeze, never used to tune this frozen implementation", "Trial reset/tool-use isolation and telemetry provenance must be provided by the actual host; no automatic game-quality or independence certification"] };
  campaign.recordHash = executionFingerprint(campaign);
  await writeArtifact(await campaignPath(c, campaignId), `${JSON.stringify(campaign, null, 2)}\n`);
  return { ...campaign, nextAction: "Execute the declared trials from equal initial subject state and import source-referenced actual results" };
}, "validation-campaign");
export async function readValidationCampaign(options) {
  const c = await semanticWorkspace(options), campaign = JSON.parse(await readFile(await campaignPath(c, options.campaignId), "utf8"));
  const { recordHash, ...record } = campaign;
  if (campaign.projectRoot !== c.projectRoot || campaign.workspaceInstanceId !== c.workspaceInstanceId || campaign.campaignId !== options.campaignId || executionFingerprint(record) !== recordHash || executionFingerprint(campaign.protocol) !== campaign.protocolHash) throw new Error("Campaign identity/integrity changed");
  return campaign;
}
async function assertCampaignCurrent(options, c, campaign) {
  const frozen = await verifyPlatformVersion({ manifestPath: campaign.freezeManifestPath, ...(options.platformRoot ? { root: options.platformRoot } : {}) });
  if (!frozen.currentSourceMatches || !frozen.archivedSourceMatches || frozen.sourceDigest !== campaign.platformSourceDigest) throw new Error("Platform changed after campaign was sealed");
  for (const ref of campaign.design) if ((await sealedRef(ref.ref, c)).sha256 !== ref.sha256) throw new Error("GDD/design changed after campaign seal; preserve results and create a new campaign");
  const results = await readFile(path.join(c.workspaceRoot, "reports/experiments", campaign.experimentId, "results.json"), "utf8").then(JSON.parse).catch((e) => { if (e.code === "ENOENT") return { runs: [] }; throw e; });
  for (const run of results.runs) for (const ref of run.result.evidenceManifest || []) if ((await sealedRef(ref.ref, c)).sha256 !== ref.sha256) throw new Error("Stored trial evidence changed; historical result cannot certify current evidence");
}
export const importCampaignTrial = (options) => withSemanticWorkspaceLock(options, async () => {
  const c = await semanticWorkspace(options), campaign = await readValidationCampaign(options);
  await assertCampaignCurrent(options, c, campaign);
  if (options.protocolHash !== campaign.protocolHash || options.subjectSourceVersion !== campaign.subjectSnapshot.sourceVersion) throw new Error("Trial protocol/initial subject version mismatch");
  const refs = [...new Set([...(options.result?.artifactRefs || []), ...Object.values(options.result?.metrics || {}).map((metric) => metric.sourceRef)])];
  if (refs.length > 256) throw new Error("Campaign trial evidence exceeds 256 file refs; split the trial");
  const evidenceManifest = await Promise.all(refs.map((ref) => sealedRef(ref, c)));
  if (["Succeeded", "Failed"].includes(options.result?.outcome) && !evidenceManifest.length) throw new Error("Completed campaign trials require stored source evidence");
  return importExperimentRun({ ...c, experimentId: campaign.experimentId, trialId: options.trialId,
    result: { ...options.result, evidenceManifest, evidenceAssurance: "StoredBytesNotMeasurementAuthentication" } });
}, "validation-campaign");
export async function analyzeValidationCampaign(options) {
  const c = await semanticWorkspace(options), campaign = await readValidationCampaign(options);
  let current = true, driftReason = null;
  try { await assertCampaignCurrent(options, c, campaign); } catch (error) { current = false; driftReason = error.message; }
  const analysis = await analyzeExperiment({ ...c, experimentId: campaign.experimentId });
  return { schemaVersion: "1.0.0", campaignId: campaign.campaignId, platformFreezeId: campaign.platformFreezeId, protocolHash: campaign.protocolHash,
    current, driftReason, analysis, qualitySuperiorityEstablished: false,
    limitations: ["Descriptive outcomes only; human rubric and intervention/defect/usage provenance remain visible", "Historical results are retained when design/platform drifts; they do not certify the changed version"] };
}
