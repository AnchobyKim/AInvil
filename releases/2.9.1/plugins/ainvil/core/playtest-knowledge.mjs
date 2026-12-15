import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { writeArtifact } from "./artifact-io.mjs";
import { normalizeProjectPath } from "./validation-coverage.mjs";
import { canonicalProject } from "./index-store.mjs";
import { semanticWorkspace, withSemanticWorkspaceLock } from "./semantic-lifecycle.mjs";
import { executionFingerprint } from "./execution-contract.mjs";

export async function readDiagnosticExperience({ projectRoot, workspaceRoot, episodeId, sourceVersion, purpose }) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(episodeId || "") ||
    !["InputTriage", "EffectTriage"].includes(purpose))
    throw new Error("Select one recorded Discovery episode and a bounded reuse purpose.");
  const workspace = await semanticWorkspace({ projectRoot, workspaceRoot });
  const relative = `playtests/discovery-${episodeId}.json`;
  const file = await realpath(path.join(workspace.workspaceRoot, relative));
  if (file !== path.join(await realpath(workspace.workspaceRoot), relative)) throw new Error("Discovery evidence escaped the selected workspace.");
  const { recordHash, ...record } = JSON.parse(await readFile(file, "utf8"));
  if (recordHash !== executionFingerprint(record) || record.id !== episodeId
    || record.projectId !== workspace.projectId || record.workspaceInstanceId !== workspace.workspaceInstanceId)
    throw new Error("Diagnostic experience integrity or project binding failed.");
  if (record.observationMode === "ScreenOnly") throw new Error("ScreenOnly evaluator evidence cannot be reused as host knowledge.");
  const current = Boolean(sourceVersion && record.sourceVersion === sourceVersion);
  const lessons = record.turns.filter(turn => turn.sourceUnchanged && turn.diagnosis && turn.decision)
    .filter(turn => purpose === "InputTriage" ? ["Route", "Consumption", "Application", "RuleGuard", "Observed"].includes(turn.diagnosis.signal)
      : ["Effect", "RuleGuard", "Observed"].includes(turn.diagnosis.signal))
    .map(turn => ({ signal: turn.diagnosis.signal, optionId: turn.decision.optionId, proposedWitness: turn.diagnosis.nextEvidence,
      confidence: turn.inputStatus === "Applied" && turn.cleanup?.status === "Passed" ? "ObservedInThisEpisode" : "DiagnosticLead" }));
  const sameSourceWitness = current && lessons.length > 0;
  return { ref: `workspace:${relative}`, recordHash, episodeId, purpose, sourceVersion: record.sourceVersion,
    sourceMatches: current, lessons, eligibleAsGuidance: sameSourceWitness, automaticExecutionAllowed: false,
    limitations: ["A matching snapshot scopes reuse to this project. A new run must establish current input and effect."] };
}

const digest = (value) => createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex");
const sameProject = (a, b) => normalizeProjectPath(a) === normalizeProjectPath(b);
const samePhysicalProject = async (a, b) => {
  try { return sameProject(await canonicalProject(a), await canonicalProject(b)); } catch { return false; }
};

async function storeFor(projectRoot, workspaceRoot) {
  ({ projectRoot, workspaceRoot } = await semanticWorkspace({ projectRoot, workspaceRoot }));
  const file = path.join(workspaceRoot, "memory/playtest_knowledge.json");
  let data;
  try { data = JSON.parse(await readFile(file, "utf8")); }
  catch (error) { if (error.code !== "ENOENT") throw error; data = { schemaVersion: "1.0.0", projectRoot, entries: [] }; }
  if (data.schemaVersion !== "1.0.0" || !await samePhysicalProject(data.projectRoot, projectRoot) || !Array.isArray(data.entries)) throw new Error("Invalid or foreign knowledge store.");
  data.projectRoot = projectRoot;
  return { file, data };
}

export function verifyKnowledgeSnapshot(snapshot, projectRoot) {
  if (!snapshot?.files || !sameProject(snapshot.projectRoot, projectRoot)) return false;
  const files = Object.fromEntries(Object.entries(snapshot.files).sort(([a], [b]) => a.localeCompare(b)));
  return digest({ projectRoot: snapshot.projectRoot, files }) === snapshot.sourceVersion;
}

async function snapshotFor(report, projectRoot, workspaceRoot, supplied) {
  let snapshot = supplied;
  if (!snapshot && report.sourceSnapshot?.path) {
    const file = path.resolve(workspaceRoot, report.sourceSnapshot.path);
    const relative = path.relative(path.resolve(workspaceRoot), file);
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error("Snapshot path escapes workspace.");
    snapshot = JSON.parse(await readFile(file, "utf8"));
  }
  if (!snapshot || !await samePhysicalProject(snapshot.projectRoot, projectRoot) || !verifyKnowledgeSnapshot(snapshot, snapshot.projectRoot)) return null;
  if (snapshot.sourceVersion !== report.provenance?.sourceVersion || snapshot.sourceVersion !== report.sourceSnapshot?.before
    || snapshot.sourceVersion !== report.sourceSnapshot?.after || report.sourceStateVerified !== true) return null;
  return snapshot;
}

// REQ-AINVIL-PLAY-003: observations are version-bound facts, not universal game rules.
export async function ingestPlaytestKnowledge({ projectRoot, workspaceRoot, report, spec = null, snapshot = null, artifacts = [] }) {
  const store = await storeFor(projectRoot, workspaceRoot);
  if (!report || !await samePhysicalProject(report.provenance?.projectPath, projectRoot)) throw new Error("Report must identify this Unity project.");
  if (!report.scenarioId || !report.startedAt || !report.finishedAt) throw new Error("A completed report with provenance is required.");
  if (!["Passed", "Failed", "Blocked", "Inconclusive"].includes(report.outcome)) throw new Error("Unsupported playtest outcome.");
  if (spec && digest(spec) !== report.specHash) throw new Error("Specification hash does not match the executed report.");
  const source = await snapshotFor(report, projectRoot, workspaceRoot, snapshot);
  const verified = ["RuntimeState", "PlayerInput"].includes(report.track) && report.outcome === "Passed" && report.runtimeVerified === true && report.cleanup?.status === "Passed"
    && source !== null && (report.track !== "PlayerInput" || report.playerInputVerified === true && report.measuredMutations?.length === 0);
  const facts = [];
  if (verified) for (const event of report.trace || []) {
    if (event.type !== "observation" || event.effectsPassed !== true || report.track === "PlayerInput" && event.consumptionPassed !== true
      || !report.completedSteps?.includes(event.stepId)) continue;
    facts.push({ stepId: event.stepId, values: event.after, evidence: { scenarioId: report.scenarioId, specHash: report.specHash,
      sourceVersion: source.sourceVersion, observedAt: report.finishedAt }, scope: "Observed in this recorded run only" });
  }
  const procedures = [];
  if (spec) {
    const content = { schemaVersion: spec.schemaVersion, scenarioId: spec.scenarioId, track: spec.track, observations: spec.observations,
      steps: spec.steps.filter((step) => report.completedSteps?.includes(step.id)), setup: spec.setup || [] };
    if (content.steps.length) procedures.push({ kind: "ActionSpec", name: spec.scenarioId, content, contentHash: digest(content),
      status: verified ? "ObservedSuccessful" : "AuthoredUnverified", requiresReview: true,
      provenance: { scenarioId: report.scenarioId, specHash: report.specHash, sourceVersion: source?.sourceVersion || null } });
  }
  for (const artifact of artifacts) {
    if (!["ActionSpec", "ControllerSource"].includes(artifact.kind) || !artifact.name || !artifact.content) throw new Error("Reusable artifacts require kind, name and exact authored content.");
    const contentHash = digest(artifact.content);
    const executionProven = verified && report.executedArtifactHashes?.includes(contentHash);
    procedures.push({ kind: artifact.kind, name: artifact.name, content: artifact.content, contentHash,
      status: executionProven ? "ObservedSuccessful" : "AuthoredUnverified", requiresReview: true,
      provenance: { scenarioId: report.scenarioId, specHash: report.specHash, sourceVersion: source?.sourceVersion || null } });
  }
  const id = digest({ scenarioId: report.scenarioId, startedAt: report.startedAt, specHash: report.specHash }).slice(0, 24);
  const entry = { id, scenarioId: report.scenarioId, outcome: report.outcome, sourceVersion: source?.sourceVersion || null,
    sourceFiles: source?.files || {}, requirementIds: report.requirementIds || [], acceptanceIds: report.acceptanceIds || [],
    verified: verified && facts.length > 0, facts, procedures, recordedAt: new Date().toISOString(),
    failure: report.outcome !== "Passed" ? { class: report.failureClass || "Unknown", reason: report.reason || "", attemptedSteps: report.completedSteps || [] } : null,
    limitations: [...(report.limitations || []), "Knowledge does not execute code or promote project validation.",
      ...(!verified ? ["Report lacks complete version/cleanup/runtime proof; retained as unverified experience."] : [])] };
  store.data.entries = [...store.data.entries.filter((item) => item.id !== id), entry];
  await writeArtifact(store.file, `${JSON.stringify(store.data, null, 2)}\n`);
  return entry;
}

export async function queryPlaytestKnowledge({ projectRoot, workspaceRoot, sourceVersion = null, query = "", limit = 20 }) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("limit must be 1–100.");
  const { data } = await storeFor(projectRoot, workspaceRoot);
  const words = String(query).toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return { schemaVersion: "1.0.0", entries: data.entries.filter((entry) => words.every((word) => JSON.stringify(entry).toLocaleLowerCase().includes(word)))
    .slice(-limit).reverse().map((entry) => ({ ...entry, sourceMatch: sourceVersion ? entry.sourceVersion === sourceVersion : null,
      reusableNow: Boolean(sourceVersion && entry.verified && entry.sourceVersion === sourceVersion) })),
    limitations: ["No supplied current source version means no reuse eligibility is established."] };
}

export async function planKnowledgeReuse({ projectRoot, workspaceRoot, currentSnapshot, entryId }) {
  if (!currentSnapshot || !await samePhysicalProject(currentSnapshot.projectRoot, projectRoot) || !verifyKnowledgeSnapshot(currentSnapshot, currentSnapshot.projectRoot)) throw new Error("A valid current source snapshot is required.");
  const { data } = await storeFor(projectRoot, workspaceRoot);
  const entry = data.entries.find((item) => item.id === entryId);
  if (!entry) throw new Error("Unknown playtest knowledge entry.");
  const changedFiles = [...new Set([...Object.keys(entry.sourceFiles), ...Object.keys(currentSnapshot.files)])]
    .filter((file) => entry.sourceFiles[file] !== currentSnapshot.files[file]);
  const sourceMatch = entry.sourceVersion === currentSnapshot.sourceVersion;
  const procedures = entry.procedures.map((procedure) => ({ ...procedure, integrityPassed: digest(procedure.content) === procedure.contentHash,
    eligible: entry.verified && sourceMatch && changedFiles.length === 0 && procedure.status === "ObservedSuccessful" && digest(procedure.content) === procedure.contentHash }));
  return { entryId, sourceMatch, changedFiles,
    reusableFacts: entry.verified && sourceMatch && !changedFiles.length ? entry.facts : [], procedures,
    nextAction: !sourceMatch || changedFiles.length ? "Review source changes and rerun the scenario before reusing verified knowledge." : "Review exact authored actions and instrumentation before reuse.",
    automaticExecutionAllowed: false };
}

// Only product-authored methods cross the project boundary. Source records are witnesses.
const transferMethods = {
  "input-effect-canary": {
    problem: "input-effect", purpose: "InputTriage", requires: ["normal-input", "effect-observation"],
    excludes: ["screen-only", "state-injection"],
    principle: "Test a legal control with a visible effect before attributing an intermittent failure to rules. Observe delivery, consumption, and the gameplay effect separately.",
    verification: "In the target game, compare the same control in a legal and a rule-blocked state. Keep measured world changes distinct from input arrival.",
    limit: "The source episode only supports the observed control and effect on its own build. Engine bindings, timing and outcomes need new measurements."
  },
  "matched-risk-trials": {
    problem: "strategy-balance", requires: ["seeded-rules", "rule-adapter"], excludes: ["unknown-seed"],
    principle: "Compare risk-seeking and conservative policies on matched starts. Track the extraction objective and the cost of getting there. Preserve failures and multiple outcomes per start.",
    verification: "Freeze development and evaluation seeds. Run the target rules with each policy and confirm a prefix using normal target inputs before interpreting results.",
    limit: "The origin is a model-bound strategy comparison. It supplies a method, with no numerical claims about this game."
  }
};

async function transferPath(workspace) {
  const root = await realpath(workspace.workspaceRoot);
  const file = path.join(root, "memory", "production-transfer.json");
  for (const entry of [path.dirname(file), file]) {
    const physical = await realpath(entry).catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (physical !== null && physical !== entry) throw new Error("Experience storage must remain inside the selected workspace.");
  }
  return file;
}

async function transferRecords(workspace) {
  const file = await transferPath(workspace);
  try {
    if ((await stat(file)).size > 128 * 1024) throw new Error("Transfer library exceeds 128 KiB.");
    const data = JSON.parse(await readFile(file, "utf8"));
    if (data.version !== 1 || data.target !== workspace.workspaceInstanceId || !Array.isArray(data.records)
      || data.records.some(({ hash, ...record }) => hash !== executionFingerprint(record) || !Object.hasOwn(transferMethods, record.methodId)))
      throw new Error("Invalid workspace transfer library.");
    return { file, data };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { file, data: { version: 1, target: workspace.workspaceInstanceId, records: [] } };
  }
}

export async function importProductionExperience(options) {
  const { source, methodId } = options;
  if (!Object.hasOwn(transferMethods, methodId) || !source?.projectRoot || !source.workspaceRoot)
    throw new Error("Select a documented transfer method and an explicit source workspace.");
  const target = await semanticWorkspace(options);
  const origin = await semanticWorkspace({ projectRoot: source.projectRoot, workspaceRoot: source.workspaceRoot });
  if (origin.projectId === target.projectId || await samePhysicalProject(origin.projectRoot, target.projectRoot))
    throw new Error("Cross-project experience needs a distinct originating project.");
  let witness;
  const method = transferMethods[methodId];
  if (method.purpose) {
    const diagnostic = await readDiagnosticExperience({ ...origin, episodeId: source.episodeId, purpose: method.purpose });
    if (!diagnostic.lessons.some(lesson => lesson.signal === "Observed" && lesson.confidence === "ObservedInThisEpisode"))
      throw new Error("The source has no complete input and effect witness.");
    witness = { ref: diagnostic.ref, hash: diagnostic.recordHash, sourceVersion: diagnostic.sourceVersion, track: "RuntimeObservation" };
  } else {
    const relative = source.report;
    if (typeof relative !== "string" || !/^reports\/analysis\/design-compare-strategies-[a-f0-9-]{36}\.json$/.test(relative))
      throw new Error("Select a local saved strategy comparison report.");
    const file = path.join(await realpath(origin.workspaceRoot), relative);
    if (await realpath(file) !== file || (await stat(file)).size > 1024 * 1024)
      throw new Error("The strategy report must be a bounded file within the origin workspace.");
    const body = await readFile(file, "utf8");
    const report = JSON.parse(body);
    if (report.projectId !== origin.projectId || report.workspaceInstanceId !== origin.workspaceInstanceId
      || report.status !== "Compared" || report.sourceStateVerified !== true || report.runtimeVerified !== false
      || !/^[a-f0-9]{64}$/.test(report.sourceVersion || "") || report.sourceVersion !== report.sourceSnapshot?.before
      || report.sourceVersion !== report.sourceSnapshot?.after || report.strategies?.length < 2
      || !Array.isArray(report.scenarios) || report.scenarios.length < 2 || !Array.isArray(report.comparisons) || !report.comparisons.length)
      throw new Error("The source has no matched, workspace-bound strategy comparison.");
    witness = { ref: "workspace:" + relative, hash: digest(body), sourceVersion: report.sourceVersion, track: "ModelComparison" };
  }
  const record = { methodId, origin: { projectId: origin.projectId, ...witness } };
  const hash = executionFingerprint(record);
  return withSemanticWorkspaceLock(target, async () => {
    const { file, data } = await transferRecords(target);
    if (!data.records.some(entry => entry.hash === hash)) {
      if (data.records.length >= 64) throw new Error("Transfer library holds at most 64 witnesses.");
      data.records.push({ ...record, hash });
      await writeArtifact(file, JSON.stringify(data, null, 2) + "\n");
    }
    return { hash, methodId, status: "HypothesisOnly" };
  }, "production-transfer");
}

export async function findProductionExperience(options) {
  const { problem, capabilities = [], exclusions = [] } = options;
  if (![capabilities, exclusions].every(values => Array.isArray(values) && values.length <= 24
    && values.every(value => typeof value === "string" && value.length < 80)))
    throw new Error("Expected bounded applicability tags.");
  if (!problem) return { selected: [], omitted: [] };
  const workspace = await semanticWorkspace(options);
  const { data } = await transferRecords(workspace);
  const selected = [], omitted = [];
  for (const [id, method] of Object.entries(transferMethods)) {
    const witnesses = data.records.filter(record => record.methodId === id).map(record => record.origin);
    if (!witnesses.length) continue;
    const ref = "experience:transfer:" + id;
    let reason;
    if (method.problem !== problem) reason = "Different production problem.";
    else if (method.excludes.some(tag => capabilities.includes(tag) || exclusions.includes(tag))) reason = "The current observation or intervention boundary excludes this method.";
    else if (method.requires.some(tag => !capabilities.includes(tag))) reason = "Confirm capabilities: " + method.requires.filter(tag => !capabilities.includes(tag)).join(", ");
    if (reason) omitted.push({ ref, reason });
    else {
      const content = JSON.stringify({ status: "HypothesisOnly", principle: method.principle, applicability: method.requires,
        verification: method.verification, limitation: method.limit, witnesses: witnesses.slice(0, 3), automaticExecutionAllowed: false });
      selected.push({ ref, content, kind: "ProductionGuidance", sourceKind: "CrossProjectHypothesis",
        sourceHash: executionFingerprint(content), score: 35, reason: "Matched current problem and declared capabilities. Fresh target evidence required." });
    }
  }
  return { selected, omitted };
}
