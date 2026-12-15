// REQ-AINVIL21-IMPROVEMENT-001: observations, causal hypotheses and authorized changes stay distinct.
import path from "node:path";
import { readFile, realpath, mkdir } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { semanticWorkspace, withSemanticWorkspaceLock } from "./semantic-lifecycle.mjs";
import { buildProjectIndex } from "./index-store.mjs";
import { createSourceSnapshot } from "./source-snapshot.mjs";
import { writeArtifact, writeImmutableArtifact } from "./artifact-io.mjs";

const owners = new Set(["Director Layer", "Orchestrator", "GDD Agent", "Unity Agent", "Input Agent", "User"]);
const hash = (value) => createHash("sha256").update(Buffer.isBuffer(value) ? value : JSON.stringify(stable(value))).digest("hex");
const stable = (value) => Array.isArray(value) ? value.map(stable) : value !== null && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])])) : value;
const clone = (value) => structuredClone(value);
const sameIds = (left, right) => Array.isArray(right) && right.length === new Set(right).size && hash([...left].sort()) === hash([...right].sort());
const safe = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const text = (value, label, max = 8000) => { if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(`${label} must contain 1–${max} characters`); return value.trim(); };
const inside = (root, file) => { const relative = path.relative(root, file); return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative); };
const ids = (values, prefix, label) => {
  if (!Array.isArray(values) || !values.length || values.length > 100 || values.some((value) => typeof value !== "string" || !new RegExp(`^${prefix}-[A-Za-z0-9-]+$`).test(value))) throw new Error(`Invalid ${label}`);
  return [...new Set(values)];
};
async function destination(file) { try { return await realpath(file); } catch (error) { if (error.code !== "ENOENT") throw error; const parent = path.dirname(file); if (parent === file) throw error; return path.join(await destination(parent), path.basename(file)); } }
async function store(options, create = false) {
  const c = await semanticWorkspace(options), root = await realpath(c.workspaceRoot), directory = await destination(path.join(root, "reports/improvements"));
  if (!inside(root, directory)) throw new Error("Improvement store escapes workspace");
  if (create) await mkdir(directory, { recursive: true });
  return { ...c, directory };
}
async function current(options, c) { return createSourceSnapshot((await (options.indexBuilder || buildProjectIndex)(c)).index); }
async function read(c, caseId) {
  if (!safe(caseId)) throw new Error("Invalid improvement case ID");
  const file = await realpath(path.join(c.directory, `${caseId}.json`)); if (!inside(c.directory, file)) throw new Error("Improvement record escapes store");
  const record = JSON.parse(await readFile(file, "utf8")), { recordHash, ...body } = record;
  if (recordHash !== hash(body) || record.schemaVersion !== "1.0.0" || record.caseId !== caseId || record.projectRoot !== c.projectRoot || record.projectId !== c.projectId || record.workspaceInstanceId !== c.workspaceInstanceId) throw new Error("Improvement case identity/integrity mismatch");
  return record;
}
async function save(c, record) {
  delete record.recordHash;
  if (JSON.stringify(record).length > 2 * 1024 * 1024 || record.events.length > 2048) throw new Error("Improvement history budget exceeded; start a linked case");
  record.recordHash = hash(record);
  await writeArtifact(path.join(c.directory, `${record.caseId}.json`), `${JSON.stringify(record, null, 2)}\n`);
  return record;
}
async function artifact(ref, c, { json = false, allowMissing = false } = {}) {
  const match = /^(project|workspace):(.+)$/.exec(ref || "");
  if (!match || path.isAbsolute(match[2]) || match[2].split(/[\\/]/).some((piece) => ["..", ""].includes(piece))) throw new Error("Improvement refs must be contained project:/workspace: files");
  const root = await realpath(match[1] === "project" ? c.projectRoot : c.workspaceRoot), file = await destination(path.resolve(root, match[2]));
  if (!inside(root, file)) throw new Error("Improvement reference symlink escapes its root");
  let bytes; try { bytes = await readFile(file); } catch (error) { if (allowMissing && error.code === "ENOENT") return { ref, sha256: null }; throw error; }
  if (!bytes.length || bytes.length > (json ? 1024 * 1024 : 64 * 1024 * 1024)) throw new Error("Improvement evidence JSON is limited to 1 MiB; referenced artifacts to 64 MiB");
  return { ref, sha256: hash(bytes), ...(json ? { data: JSON.parse(bytes.toString("utf8")) } : {}) };
}
async function evidence(ref, sourceVersion, record, c, requirePassed = false) {
  const proof = await artifact(ref, c, { json: true }), value = proof.data;
  const declaredRoot = value.projectRoot || value.unityProjectPath || value.provenance?.projectPath;
  if (typeof declaredRoot !== "string" || await realpath(path.resolve(declaredRoot)) !== await realpath(c.projectRoot)) throw new Error("Improvement evidence project mismatch");
  const version = value.sourceVersion || value.sourceSnapshot?.after || value.sourceSnapshot?.sourceVersion;
  if (version !== sourceVersion || value.sourceSnapshot?.before && value.sourceSnapshot.before !== version) throw new Error("Improvement evidence source mismatch or mixed-source observation");
  if (!record.requirementIds.every((id) => value.requirementIds?.includes(id))) throw new Error("Improvement evidence requirement scope mismatch");
  if (requirePassed && !["Passed", "Succeeded"].includes(value.status || value.outcome)) throw new Error("Improvement revalidation requires passing evidence");
  return proof;
}
async function artifacts(refs, c, options = {}) { const values = []; for (const ref of refs) values.push(await artifact(ref, c, options)); return values; }
function at(value, location) {
  if (typeof location !== "string" || !location || location.split(".").some((part) => !/^[A-Za-z0-9_-]+$/.test(part) || ["__proto__", "constructor", "prototype"].includes(part))) throw new Error("Evidence field paths must be explicit safe dotted keys");
  for (const part of location.split(".")) { if (value === null || typeof value !== "object" || !Object.hasOwn(value, part)) throw new Error(`Evidence path is missing: ${location}`); value = value[part]; }
  return value;
}
const predicate = (condition, data) => {
  const value = at(data, condition.path);
  switch (condition.operator) {
    case "equals": return hash(value) === hash(condition.value);
    case "notEquals": return hash(value) !== hash(condition.value);
    case "gt": return typeof value === "number" && value > condition.value;
    case "gte": return typeof value === "number" && value >= condition.value;
    case "lt": return typeof value === "number" && value < condition.value;
    case "lte": return typeof value === "number" && value <= condition.value;
    default: throw new Error("Unsupported experiment discrimination operator");
  }
};
function criteria(conditions) {
  if (!Array.isArray(conditions) || !conditions.length || conditions.length > 50) throw new Error("Supply explicit support/refutation criteria");
  for (const condition of conditions) if (!condition || typeof condition.path !== "string" || !condition.path || condition.path.split(".").some((part) => !/^[A-Za-z0-9_-]+$/.test(part) || ["__proto__", "constructor", "prototype"].includes(part)) || !["equals", "notEquals", "gt", "gte", "lt", "lte"].includes(condition.operator) || condition.value === undefined || ["gt", "gte", "lt", "lte"].includes(condition.operator) && !Number.isFinite(condition.value)) throw new Error("Invalid experiment criteria");
  return clone(conditions);
}
function find(record, list, id) { const value = record[list].find((item) => item.id === id); if (!value) throw new Error(`Unknown ${list} ID: ${id}`); return value; }
function budget(record, list, limit) { if (record[list].length >= record.budget[limit]) throw new Error(`Improvement ${limit} budget exhausted`); }
function requiredIds(values, list, label) { if (!Array.isArray(values) || !values.length || values.some((id) => !list.some((item) => item.id === id))) throw new Error(`Invalid ${label} references`); return [...new Set(values)]; }
function status(record) {
  return record.changes.length && record.changes.every((change) => change.status === "Revalidated") ? "Revalidated"
    : record.changes.some((change) => change.status === "NeedsRevalidation") ? "NeedsRevalidation"
    : record.changes.some((change) => change.status === "Approved" || change.status === "Implemented") ? "InProgress" : "Investigating";
}
async function drift(record, options, c) {
  const snapshot = await current(options, c), changes = [];
  for (const change of record.changes.filter((item) => ["Implemented", "Revalidated"].includes(item.status))) {
    let changed = change.implementationSourceVersion !== snapshot.sourceVersion;
    for (const item of change.changedArtifacts) if ((await artifact(item.ref, c, { allowMissing: true })).sha256 !== item.sha256) changed = true;
    if (changed) changes.push(change.id);
  }
  return { sourceVersion: snapshot.sourceVersion, changedChangeIds: changes, status: changes.length ? "NeedsRevalidation" : "Current", validationPromoted: false };
}

export const createImprovementCase = (options) => withSemanticWorkspaceLock(options, async () => {
  const c = await store(options, true), snapshot = await current(options, c), owner = options.owner || "Orchestrator";
  if (!owners.has(owner)) throw new Error("Invalid improvement owner");
  const limits = { maxObservations: 64, maxHypotheses: 32, maxExperiments: 32, maxExperimentAttempts: 4, maxChanges: 32, ...options.budget };
  for (const [key, value] of Object.entries(limits)) if (!Number.isSafeInteger(value) || value < 1 || value > 256 || !["maxObservations", "maxHypotheses", "maxExperiments", "maxExperimentAttempts", "maxChanges"].includes(key)) throw new Error("Invalid improvement budget");
  const record = { schemaVersion: "1.0.0", caseId: `IMPROVE-${randomUUID()}`, projectRoot: c.projectRoot, projectId: c.projectId,
    workspaceInstanceId: c.workspaceInstanceId, owner, objective: text(options.objective, "Objective"),
    requirementIds: ids(options.requirementIds, "REQ", "requirement IDs"), acceptanceIds: ids(options.acceptanceIds, "AC", "acceptance IDs"),
    initialSourceVersion: snapshot.sourceVersion, revision: 1, createdAt: new Date().toISOString(), status: "Investigating", budget: limits,
    observations: [], hypotheses: [], experiments: [], changes: [], events: [],
    limitations: ["Source-referenced observations preserve their producer's declared provenance, not independent truth authentication", "Hypothesis support is conditional on the authored model/criteria and never becomes an observed fact", "Recorded approval documents retain declared User authority; no external identity provider is implied"] };
  return save(c, record);
}, "improvement-loop");

export async function readImprovementCase(options) {
  const c = await store(options), record = await read(c, options.caseId);
  return { ...record, currentness: await drift(record, options, c) };
}

export const continueImprovementCase = (options) => withSemanticWorkspaceLock(options, async () => {
  const target = await store(options, true);
  const baseline = await store({ projectRoot: options.baselineProjectRoot, workspaceRoot: options.baselineWorkspaceRoot });
  if (target.projectRoot === baseline.projectRoot || target.workspaceInstanceId === baseline.workspaceInstanceId)
    throw new Error("Continuation requires a distinct candidate project and workspace");
  const original = await read(baseline, options.caseId);
  if (original.revision !== options.expectedRevision || original.changes.length)
    throw new Error("Continue the expected discovery-only case revision");
  const source = await current({}, baseline), candidate = await current({}, target);
  if (original.initialSourceVersion !== source.sourceVersion || hash(source.files) !== hash(candidate.files))
    throw new Error("Continuation requires an unchanged source-equivalent candidate");
  const record = { ...original, projectRoot: target.projectRoot, projectId: target.projectId, workspaceInstanceId: target.workspaceInstanceId,
    continuation: { baselineProjectRoot: baseline.projectRoot, baselineWorkspaceInstanceId: baseline.workspaceInstanceId,
      baselineCaseHash: original.recordHash, baselineSourceVersion: source.sourceVersion, candidateStartSourceVersion: candidate.sourceVersion } };
  for (const observation of original.observations) for (const item of observation.evidence) {
    if (!item.ref.startsWith("workspace:")) throw new Error("Continuation observation must be workspace-contained");
    const proof = await artifact(item.ref, baseline);
    if (proof.sha256 !== item.sha256) throw new Error("Baseline observation evidence drifted");
    const relative = item.ref.slice("workspace:".length);
    const directory = path.join(target.workspaceRoot, path.dirname(relative));
    await mkdir(directory, { recursive: true });
    const file = await destination(path.join(target.workspaceRoot, relative));
    if (!inside(await realpath(target.workspaceRoot), file)) throw new Error("Candidate observation reference escapes workspace");
    await writeImmutableArtifact(file, await readFile(path.resolve(baseline.workspaceRoot, relative)));
  }
  record.events.push({ action: "continue-isolated", at: new Date().toISOString(), baselineRevision: original.revision });
  record.revision++;
  delete record.recordHash;
  record.recordHash = hash(record);
  await writeImmutableArtifact(path.join(target.directory, `${record.caseId}.json`), `${JSON.stringify(record, null, 2)}\n`);
  return record;
}, "improvement-loop");

export const updateImprovementCase = (options) => withSemanticWorkspaceLock(options, async () => {
  const c = await store(options), record = await read(c, options.caseId), action = options.action;
  if (options.expectedRevision !== record.revision) throw Object.assign(new Error("Improvement revision conflict"), { code: "RevisionConflict", currentRevision: record.revision });
  const snapshot = await current(options, c), now = new Date().toISOString(), event = { action, at: now };
  if (action === "observe") {
    budget(record, "observations", "maxObservations"); const input = options.observation || {}, sourceVersion = text(input.sourceVersion || snapshot.sourceVersion, "Observation source version", 200);
    if (!Array.isArray(input.facts) || !input.facts.length || input.facts.length > 100) throw new Error("Observation needs explicit evidence-backed facts");
    const proofs = new Map(), facts = [];
    for (const fact of input.facts) {
      if (!proofs.has(fact.evidenceRef)) proofs.set(fact.evidenceRef, await evidence(fact.evidenceRef, sourceVersion, record, c));
      const value = at(proofs.get(fact.evidenceRef).data, fact.path);
      if (fact.value !== undefined && hash(fact.value) !== hash(value)) throw new Error("Observation value differs from referenced raw evidence");
      facts.push({ name: text(fact.name, "Fact name", 200), evidenceRef: fact.evidenceRef, path: fact.path, value: clone(value), ...(fact.unit ? { unit: text(fact.unit, "Fact unit", 100) } : {}) });
    }
    const observation = { id: `OBS-${randomUUID()}`, summary: text(input.summary, "Observation summary"), sourceVersion,
      sourceKind: "SourceReferencedObservation", facts, evidence: [...proofs.values()].map(({ data, ...proof }) => proof),
      producer: text(input.producer, "Observation producer", 300), recordedAt: now, currentAtIngestion: sourceVersion === snapshot.sourceVersion };
    observation.contentHash = hash(observation); record.observations.push(observation); event.id = observation.id;
  } else if (action === "hypothesize") {
    budget(record, "hypotheses", "maxHypotheses"); const input = options.hypothesis || {};
    if (input.sourceKind || input.status || input.isFact || input.confirmed) throw new Error("A hypothesis cannot be submitted as a confirmed observation/fact");
    const value = { id: `HYP-${randomUUID()}`, claim: text(input.claim, "Hypothesis claim"), mechanism: text(input.mechanism, "Hypothesis mechanism"),
      observationIds: requiredIds(input.observationIds, record.observations, "observation"), refutationConditions: Array.isArray(input.refutationConditions) && input.refutationConditions.length && input.refutationConditions.length <= 50 ? input.refutationConditions.map((s) => text(s, "Refutation condition")) : (() => { throw new Error("Hypotheses require 1–50 refutation conditions"); })(),
      sourceKind: "Hypothesis", status: "Open", createdAt: now, assessments: [] };
    record.hypotheses.push(value); event.id = value.id;
  } else if (action === "plan-experiment") {
    budget(record, "experiments", "maxExperiments"); const input = options.experiment || {}, hypothesis = find(record, "hypotheses", input.hypothesisId);
    const value = { id: `INVEST-${randomUUID()}`, hypothesisId: hypothesis.id, objective: text(input.objective, "Experiment objective"),
      sourceVersion: snapshot.sourceVersion, supportWhen: criteria(input.supportWhen), refuteWhen: criteria(input.refuteWhen),
      kind: ["StaticInvestigation", "Simulation", "Playtest", "HumanReview"].includes(input.kind) ? input.kind : (() => { throw new Error("Declare investigation kind"); })(),
      status: "Planned", createdAt: now, results: [] };
    record.experiments.push(value); hypothesis.status = "Investigating"; event.id = value.id;
  } else if (action === "record-experiment") {
    const input = options.result || {}, experiment = find(record, "experiments", input.experimentId), hypothesis = find(record, "hypotheses", experiment.hypothesisId);
    if (experiment.results.length >= record.budget.maxExperimentAttempts) throw new Error("Experiment attempt budget exhausted");
    const proof = await evidence(input.evidenceRef, experiment.sourceVersion, record, c), outcome = proof.data.outcome || proof.data.status;
    if (!["Passed", "Succeeded", "Failed", "Blocked", "Inconclusive"].includes(outcome)) throw new Error("Experiment evidence requires an explicit outcome");
    let interpretation = "Inconclusive";
    if (!["Blocked", "Inconclusive"].includes(outcome)) {
      const supports = experiment.supportWhen.every((criterion) => predicate(criterion, proof.data)), refutes = experiment.refuteWhen.every((criterion) => predicate(criterion, proof.data));
      interpretation = supports === refutes ? "Inconclusive" : supports ? "Supported" : "Refuted";
    }
    const result = { id: `RESULT-${randomUUID()}`, sourceVersion: experiment.sourceVersion, evidenceRef: proof.ref, sha256: proof.sha256,
      executionOutcome: outcome, interpretation, recordedAt: now, attempt: experiment.results.length + 1 };
    experiment.results.push(result); experiment.status = "Recorded"; hypothesis.assessments.push({ experimentId: experiment.id, resultId: result.id, interpretation, sourceVersion: experiment.sourceVersion });
    const conclusions = new Set(hypothesis.assessments.filter((a) => a.sourceVersion === experiment.sourceVersion).map((a) => a.interpretation).filter((i) => i !== "Inconclusive"));
    hypothesis.status = conclusions.size === 1 ? [...conclusions][0] : "Inconclusive"; event.id = result.id;
  } else if (action === "propose-change") {
    budget(record, "changes", "maxChanges"); const input = options.change || {}, hypothesisIds = requiredIds(input.hypothesisIds, record.hypotheses, "hypothesis");
    if (hypothesisIds.some((id) => !find(record, "hypotheses", id).assessments.some((a) => a.sourceVersion === snapshot.sourceVersion))) throw new Error("Changes need current-source investigation, not an untested causal assertion");
    if (!Array.isArray(input.expectedArtifacts) || !input.expectedArtifacts.length || input.expectedArtifacts.length > 100) throw new Error("Proposed change needs bounded expected artifact refs");
    const owner = input.owner || "Unity Agent"; if (!owners.has(owner) || owner === "Director Layer") throw new Error("A change needs an existing execution owner, not supervisory approval authority");
    const proposal = { title: text(input.title, "Change title", 500), description: text(input.description, "Change description"), hypothesisIds,
      expectedArtifacts: await artifacts([...new Set(input.expectedArtifacts)], c, { allowMissing: true }),
      owner, changesDesign: input.changesDesign === true, requirementIds: record.requirementIds, acceptanceIds: record.acceptanceIds, sourceVersion: snapshot.sourceVersion, sourceFiles: snapshot.files };
    const change = { id: `CHANGE-${randomUUID()}`, ...proposal, proposalHash: hash(proposal), taskId: null, status: "Proposed", proposedAt: now, validations: [] };
    record.changes.push(change); event.id = change.id;
  } else if (action === "approve-change") {
    const change = find(record, "changes", options.changeId);
    if (change.status !== "Proposed" || change.sourceVersion !== snapshot.sourceVersion) throw new Error("Only a current, unchanged proposed scope can be approved");
    const proof = await artifact(options.approvalRef, c, { json: true }), approval = proof.data;
    if (approval.actorType !== "User" || typeof approval.actorId !== "string" || !approval.actorId.trim() || approval.decision !== "Approved" || approval.caseId !== record.caseId || approval.changeId !== change.id
      || approval.proposalHash !== change.proposalHash || approval.sourceVersion !== snapshot.sourceVersion
      || !sameIds(record.requirementIds, approval.requirementIds) || !sameIds(record.acceptanceIds, approval.acceptanceIds)) throw new Error("Approval must be an explicit User decision bound to this proposal/source/requirement/acceptance scope");
    for (const item of change.expectedArtifacts) if ((await artifact(item.ref, c, { allowMissing: true })).sha256 !== item.sha256) throw new Error("Proposed artifact scope drifted before approval");
    change.approval = { ref: proof.ref, sha256: proof.sha256, actorType: "User", actorId: approval.actorId, assurance: "SourceReferencedUserDeclaration", recordedAt: now };
    change.taskId = `TASK-IMPROVE-${randomUUID()}`; change.status = "Approved"; event.id = change.id;
  } else if (action === "mark-implemented") {
    const change = find(record, "changes", options.changeId); if (change.status !== "Approved") throw new Error("Only an approved change can be implemented");
    const allowed = new Set(change.expectedArtifacts.filter((item) => item.ref.startsWith("project:")).map((item) => item.ref.slice(8).replaceAll("\\", "/")));
    const changedFiles = [...new Set([...Object.keys(change.sourceFiles), ...Object.keys(snapshot.files)])].filter((file) => change.sourceFiles[file] !== snapshot.files[file]);
    if (changedFiles.some((file) => !allowed.has(file.replaceAll("\\", "/")))) throw new Error("Implementation changed unapproved source scope; propose and approve the expanded change");
    if ((await artifact(change.approval.ref, c)).sha256 !== change.approval.sha256) throw new Error("Recorded approval changed after authorization");
    change.changedArtifacts = await artifacts(change.expectedArtifacts.map((item) => item.ref), c);
    if (change.changedArtifacts.every((item, i) => item.sha256 === change.expectedArtifacts[i].sha256)) throw new Error("Change implementation produced no artifact changes");
    change.implementationSourceVersion = snapshot.sourceVersion; change.status = "Implemented"; event.id = change.id;
  } else if (action === "revalidate") {
    const change = find(record, "changes", options.changeId); if (!["Implemented", "NeedsRevalidation"].includes(change.status)) throw new Error("Implement an approved change before revalidation");
    if (change.implementationSourceVersion !== snapshot.sourceVersion) throw new Error("Implementation source drifted; reopen and record current implementation");
    const proof = await evidence(options.evidenceRef, snapshot.sourceVersion, record, c, true);
    if (!record.acceptanceIds.every((id) => proof.data.acceptanceIds?.includes(id)) || !(proof.data.taskId === change.taskId || proof.data.taskIds?.includes(change.taskId))) throw new Error("Revalidation needs approved task and acceptance scope");
    for (const item of change.changedArtifacts) {
      if ((await artifact(item.ref, c)).sha256 !== item.sha256 || !proof.data.artifactHashes?.some((p) => p.ref === item.ref && p.sha256 === item.sha256)) throw new Error("Revalidation artifact hash mismatch");
    }
    if ((await current(options, c)).sourceVersion !== snapshot.sourceVersion) throw new Error("Source changed during revalidation");
    change.validations.push({ evidenceRef: proof.ref, sha256: proof.sha256, sourceVersion: snapshot.sourceVersion, at: now }); change.status = "Revalidated"; event.id = change.id;
  } else if (action === "refresh") {
    const assessment = await drift(record, options, c);
    for (const id of assessment.changedChangeIds) find(record, "changes", id).status = "NeedsRevalidation";
    event.assessment = assessment;
  } else if (action === "reopen") {
    const change = find(record, "changes", options.changeId); if (!["Implemented", "Revalidated", "NeedsRevalidation"].includes(change.status)) throw new Error("Only an implemented change can be reopened");
    change.status = "Approved"; event.id = change.id; event.reason = text(options.reason, "Reopen reason");
  } else throw new Error("Unsupported improvement action");
  if ((await current(options, c)).sourceVersion !== snapshot.sourceVersion) throw new Error("Source changed during improvement update; retry against current source");
  record.events.push(event); record.revision++; record.status = status(record); return save(c, record);
}, "improvement-loop");

export const publishImprovementGraph = (options) => withSemanticWorkspaceLock(options, async () => {
  const c = await store(options), record = await read(c, options.caseId), graphFile = await realpath(path.join(c.workspaceRoot, "state/production_state_graph.json"));
  if (!inside(await realpath(c.workspaceRoot), graphFile)) throw new Error("Graph path escapes workspace");
  const original = await readFile(graphFile, "utf8"), graph = JSON.parse(original);
  if (options.expectedGraphHash && hash(Buffer.from(original)) !== options.expectedGraphHash) throw new Error("Graph revision/hash conflict");
  if (graph.projectId !== c.projectId || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) throw new Error("Improvement graph must match selected logical project");
  const producer = "AInvilImprovementLoop", nodes = new Map(graph.nodes.map((n) => [n.id, n])), edges = new Map(graph.edges.map((e) => [e.id, e])), generated = new Set();
  const upsert = (item) => {
    const old = nodes.get(item.id); if (old && old.metadata?.producer !== producer) throw new Error("Improvement graph node ID collision");
    if (old) {
      const prior = { status: old.status, validationLevel: old.validationLevel, sourceVersion: old.metadata?.sourceVersion, originalStatus: old.metadata?.originalStatus };
      const history = [...(old.metadata?.projectionHistory || [])];
      if (hash(prior) !== hash({ status: item.status, validationLevel: item.validationLevel, sourceVersion: item.metadata.sourceVersion, originalStatus: item.metadata.originalStatus })) history.push({ ...prior, recordedAt: new Date().toISOString() });
      item = { ...old, ...item, metadata: { ...old.metadata, ...item.metadata, projectionHistory: history } };
    }
    nodes.set(item.id, item); generated.add(item.id);
  };
  const node = (item, type, title, nodeStatus, sourceVersion) => upsert({ id: item.id, type, title, status: nodeStatus, owner: record.owner,
    validationLevel: "Not Checked", refs: [{ kind: "Improvement record", path: path.relative(c.workspaceRoot, path.join(c.directory, `${record.caseId}.json`)).replaceAll("\\", "/") }],
    metadata: { producer, caseId: record.caseId, sourceVersion, sourceKind: type === "Hypothesis" ? "Hypothesis" : type === "Observation" ? "SourceReferencedObservation" : "Investigation", originalStatus: item.status || null } });
  const link = (type, from, to) => { const id = `EDGE-IMPROVE-${hash([record.caseId, type, from, to]).slice(0, 24)}`; edges.set(id, { id, type, from, to, status: "Implemented" }); };
  for (const observation of record.observations) node(observation, "Observation", observation.summary, "Implemented", observation.sourceVersion);
  for (const hypothesis of record.hypotheses) { node(hypothesis, "Hypothesis", hypothesis.claim, "Proposed", record.initialSourceVersion); for (const id of hypothesis.observationIds) link("derives_from", hypothesis.id, id); }
  for (const experiment of record.experiments) { node(experiment, "Experiment", experiment.objective, experiment.results.length ? "Implemented" : "Planned", experiment.sourceVersion); link("investigates", experiment.id, experiment.hypothesisId); }
  for (const change of record.changes) if (change.taskId) {
    upsert({ id: change.taskId, type: "ImplementationTask", title: change.title, status: change.status === "Revalidated" ? "Needs validation" : change.status === "Implemented" ? "Implemented" : "Planned", owner: change.owner, validationLevel: "Not Checked",
      metadata: { producer, caseId: record.caseId, changeId: change.id, approvalRef: change.approval.ref, sourceVersion: change.implementationSourceVersion || change.sourceVersion, originalStatus: change.status } });
    for (const id of change.hypothesisIds) link("derives_from", change.taskId, id);
    for (const id of record.requirementIds) if (nodes.has(id)) link("implements", change.taskId, id);
  }
  for (const edge of edges.values()) if (!nodes.has(edge.from) || !nodes.has(edge.to)) throw new Error("Improvement publication produced a dangling edge");
  graph.nodes = [...nodes.values()]; graph.edges = [...edges.values()]; graph.updatedAt = new Date().toISOString();
  await writeArtifact(graphFile, `${JSON.stringify(graph, null, 2)}\n`);
  return { schemaVersion: "1.0.0", caseId: record.caseId, publishedNodeIds: [...generated], previousGraphHash: hash(Buffer.from(original)), graphHash: hash(Buffer.from(`${JSON.stringify(graph, null, 2)}\n`)), applied: true, validationPromoted: false };
}, "improvement-graph-publication");
