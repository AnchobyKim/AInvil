import path from "node:path";
import { readFile, realpath, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { semanticWorkspace, withSemanticWorkspaceLock } from "./semantic-lifecycle.mjs";
import { writeArtifact, writeImmutableArtifact } from "./artifact-io.mjs";
import { executionFingerprint } from "./execution-contract.mjs";
import { detectProductionEngine } from "./production-guidance.mjs";
import { resolveUnityPackageVersion } from "./unity-environment.mjs";
import { verifyIndependentReviewContext } from "./independent-review.mjs";
import { buildProjectIndex } from "./index-store.mjs";
import { createSourceSnapshot } from "./source-snapshot.mjs";

const key = /^[a-z][a-z0-9-]{0,79}$/;
const hashFormat = /^[0-9a-f]{64}$/;
const hash = buffer => createHash("sha256").update(buffer).digest("hex");
const typedText = (value, maximum) => typeof value === "string" && value.trim().length > 0 && value.length <= maximum;
const tags = value => Array.isArray(value) && value.length <= 24 && value.every(item => typeof item === "string" && key.test(item))
  && new Set(value).size === value.length;
const safeLocation = value => typeof value === "string" && value.length <= 220 && !value.includes("\\")
  && value.split("/").every(piece => /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(piece));
const inside = (root, item) => {
  const relative = path.relative(root, item);
  return relative && relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
};

async function getJson(root, relative, maxBytes = 512 * 1024) {
  if (!safeLocation(relative)) throw new Error("A contained JSON path is required.");
  const physical = await realpath(path.join(root, relative));
  if (!inside(root, physical) || (await stat(physical)).size > maxBytes)
    throw new Error("Knowledge record exceeded its path or size boundary.");
  const bytes = await readFile(physical);
  return { data: JSON.parse(bytes.toString("utf8")), sha256: hash(bytes) };
}

async function library(workspace) {
  const root = await realpath(workspace.workspaceRoot);
  const memory = await realpath(path.join(root, "memory"));
  if (memory !== path.join(root, "memory")) throw new Error("Knowledge storage must remain inside the selected workspace.");
  const relative = "memory/knowledge-catalog.json";
  let data;
  try { ({ data } = await getJson(root, relative)); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    data = { schema: 1, workspaceInstanceId: workspace.workspaceInstanceId, entries: [] };
  }
  if (data.schema !== 1 || data.workspaceInstanceId !== workspace.workspaceInstanceId || !Array.isArray(data.entries)
    || data.entries.length > 40 || data.entries.some(({ checksum, ...record }) => checksum !== executionFingerprint(record)))
    throw new Error("Invalid knowledge catalog or workspace binding.");
  return { data, file: path.join(root, relative), root };
}

function validatedCandidate(input) {
  const fields = ["id", "problem", "principle", "verification", "observedSignal", "requires", "excludes", "genres",
    "engine", "versionPrefix", "package", "requiredPaths", "cost", "conflicts", "supersedes"];
  if (!input || Object.keys(input).some(field => !fields.includes(field)) ||
    ![input.id, input.problem].every(value => typeof value === "string" && key.test(value))
    || ![input.principle, input.verification, input.observedSignal].every(value => typedText(value, 500))
    || !["requires", "excludes", "genres", "conflicts"].every(field => tags(input[field] || []))
    || input.engine !== undefined && !["Unity", "Godot", "Unreal"].includes(input.engine)
    || input.versionPrefix !== undefined && (!input.engine || !/^\d+(?:\.\d+)*\.$/.test(input.versionPrefix))
    || input.package !== undefined && (!input.package || input.engine !== "Unity" || Object.keys(input.package).some(k => !["name", "version"].includes(k))
      || !/^com\.[a-z0-9.-]{2,70}$/.test(input.package.name || "") || !/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i.test(input.package.version || ""))
    || input.requiredPaths !== undefined && (!Array.isArray(input.requiredPaths) || input.requiredPaths.length > 12
      || input.requiredPaths.some(item => !safeLocation(item)))
    || !Number.isSafeInteger(input.cost) || input.cost < 1 || input.cost > 10
    || input.supersedes !== undefined && !key.test(input.supersedes))
    throw new Error("Provide bounded knowledge fields, scope, and observable verification. Executable or undeclared fields are unsupported.");
  return { ...input, requires: input.requires || [], excludes: input.excludes || [], genres: input.genres || [],
    requiredPaths: input.requiredPaths || [], conflicts: input.conflicts || [] };
}

async function readWitness(source, classify = false) {
  const workspace = await semanticWorkspace({ projectRoot: source.projectRoot, workspaceRoot: source.workspaceRoot });
  const root = await realpath(workspace.workspaceRoot);
  if (typeof source.ref !== "string" || !/^(?:validation\/evidence|reports\/analysis)\/[a-zA-Z0-9_.-]+\.json$/.test(source.ref))
    throw new Error("Use a saved validation or analysis witness from an explicit workspace.");
  const { data, sha256 } = await getJson(root, source.ref);
  const reportedPath = data.projectRoot || data.unityProjectPath || data.provenance?.projectPath;
  const normalized = value => path.normalize(value).toLowerCase();
  const boundProject = data.projectId === workspace.projectId && data.workspaceInstanceId === workspace.workspaceInstanceId
    || typeof reportedPath === "string" && normalized(await realpath(reportedPath)) === normalized(await realpath(workspace.projectRoot));
  if (!boundProject || !hashFormat.test(data.sourceVersion || "")
    || data.sourceSnapshot && (data.sourceSnapshot.before !== data.sourceVersion || data.sourceSnapshot.after !== data.sourceVersion))
    throw new Error("Witness lacks matching project and source provenance.");
  const witness = { projectRoot: workspace.projectRoot, workspaceRoot: root, projectId: workspace.projectId, ref: source.ref,
    sourceVersion: data.sourceVersion, sha256 };
  if (classify) {
    const current = await createSourceSnapshot((await buildProjectIndex(workspace)).index);
    witness.track = "CallerReportedEvidence";
    if (current.sourceVersion === data.sourceVersion) {
      witness.sourceAssurance = "CurrentSourceMatched";
      witness.projectContentDigest = executionFingerprint(current.files);
    } else witness.sourceAssurance = "HistoricalOrDeclared";
  }
  return { data, ref: witness };
}

function reviewScope(record) {
  return executionFingerprint({ version: record.version, knowledge: record.fingerprint, assessment: record.assessmentPlan?.fingerprint,
    origin: record.origin, evidence: record.checks });
}

function statusFor(record, validChecks, originCurrent, reviews) {
  if (record.retired) return "Retired";
  if (!originCurrent) return "StaleEvidence";
  if (validChecks.some(item => item.result === "Counterexample")) return "Disputed";
  if (reviews.some(item => item.verdict !== "NoFindings")) return "NeedsReview";
  if (reviews.some(item => item.id === record.approval?.reviewId && item.packetHash === record.approval?.reviewPacketHash
    && item.scope === record.approval?.reviewScope) && validChecks.some(item => item.result === "Supported")) return "Approved";
  if (validChecks.some(item => item.result === "Supported")) return "Pilot";
  return "Candidate";
}

async function currentReviews(record, root, workspace, sourceVersion) {
  const scope = reviewScope(record);
  if (record.reviewSubject?.scope !== scope) return [];
  const subject = await getJson(root, record.reviewSubject.ref.slice("workspace:".length)).catch(() => null);
  if (subject?.sha256 !== record.reviewSubject.sha256 || subject.data.scope !== scope) return [];
  const reviews = await Promise.all((record.reviews || []).filter(item => item.scope === scope).map(async binding => {
    const live = await verifyIndependentReviewContext({ ...workspace, reviewId: binding.id }, sourceVersion).catch(() => null);
    if (!live || live.packetHash !== binding.packetHash || live.verdict !== binding.verdict || live.contextSeparation !== "HostAttested"
      || !["ContextSeparated", "Human"].includes(live.reviewMode) || live.reviewer?.id === live.author?.id
      || live.reviewer?.sessionId === live.author?.sessionId || !live.hostAttestation
      || !["ReviewSubmitted", "FindingsSubmitted"].includes(live.status) || (sourceVersion && sourceVersion !== live.sourceVersion)
      || !live.subjectSnapshot?.subjects.some(entry => entry.ref === record.reviewSubject.ref && entry.sha256 === subject.sha256)) return null;
    return binding;
  }));
  return reviews.filter(Boolean);
}

async function recheck(record, root, workspace, sourceVersion) {
  const matches = async saved => {
    try {
      const live = (await readWitness(saved)).ref;
      return live.sha256 === saved.sha256 && live.projectId === saved.projectId && live.sourceVersion === saved.sourceVersion;
    } catch { return false; }
  };
  const originCurrent = await matches(record.origin);
  const checks = await Promise.all(record.checks.map(async item => ({ ...item, current: await matches(item.witness) })));
  const valid = checks.filter(item => item.current);
  const approvalCurrent = !record.approval || await getJson(root, record.approval.ref)
    .then(value => value.sha256 === record.approval.sha256).catch(() => false);
  const evidenceCurrent = approvalCurrent && originCurrent && valid.length === checks.length;
  const reviews = await currentReviews(record, root, workspace, sourceVersion);
  return { state: statusFor(record, valid, evidenceCurrent, reviews),
    support: valid.filter(item => item.result === "Supported").length,
    counterexamples: valid.filter(item => item.result === "Counterexample").length,
    staleWitnesses: Number(!originCurrent) + Number(!approvalCurrent) + checks.length - valid.length,
    reviewAssurance: reviews.length ? "HostAttested" : "Unknown",
    approvalReviewCurrent: reviews.some(item => item.id === record.approval?.reviewId),
    witnessAssurance: "SourceBoundLocalArtifact; claims require external validation" };
}

function evaluate(data, assertions) {
  if (!Array.isArray(assertions) || !assertions.length || assertions.length > 12)
    throw new Error("Supply bounded observable assertions.");
  const values = assertions.map(({ field, equals }) => {
    if (typeof field !== "string" || field.length > 120 || !["boolean", "number", "string"].includes(typeof equals))
      throw new Error("Assertions require a field and a scalar.");
    const pieces = field.split(".");
    if (pieces.some(piece => !/^[a-zA-Z0-9_-]+$/.test(piece) || ["__proto__", "prototype", "constructor"].includes(piece)))
      throw new Error("Invalid knowledge observation field.");
    return pieces.reduce((value, piece) => value && Object.hasOwn(value, piece) ? value[piece] : undefined, data) === equals;
  });
  return values.every(Boolean);
}

export async function manageKnowledgeCatalog(options) {
  const workspace = await semanticWorkspace(options);
  if (options.operation === "List") {
    const { data, root } = await library(workspace);
    return { entries: await Promise.all(data.entries.map(async record => ({
      id: record.method.id, version: record.version, revision: record.revision, fingerprint: record.fingerprint,
      ...await recheck(record, root, workspace, options.currentSourceVersion), reviewSubject: record.reviewSubject, review: record.review, history: record.history }))) };
  }
  return withSemanticWorkspaceLock(workspace, async () => {
    const { data, file, root } = await library(workspace);
    const operation = options.operation;
    if (operation === "Snapshot") {
      const catalogFingerprint = executionFingerprint(data);
      const index = data.entries.map(record => ({ id: record.method.id, version: record.version,
        revision: record.revision, problem: record.method.problem, retired: record.retired,
        checksum: record.checksum, assessments: record.checks.length, revisions: record.history.length }));
      const archive = { format: "AInvilKnowledgeSnapshot", schemaVersion: "1.0.0", catalogFingerprint,
        index, catalog: data, references: "Witness and approval artifacts remain in their original evidence stores." };
      const relative = `memory/knowledge-archive-${catalogFingerprint}.json`;
      const serialized = JSON.stringify(archive, null, 2) + "\n";
      const target = path.join(root, relative);
      const existing = await realpath(target).catch(error => { if (error.code !== "ENOENT") throw error; return null; });
      if (existing && existing !== target) throw new Error("Knowledge snapshot path must not redirect.");
      await writeImmutableArtifact(target, serialized);
      return { snapshotRef: `workspace:${relative}`, snapshotSha256: hash(Buffer.from(serialized)), catalogFingerprint,
        index, limits: { entries: 40, assessmentsPerEntry: 8, revisionsPerEntry: 24 },
        purpose: "ReadOnlyHistory", promotionEligible: false };
    }
    let record;
    if (operation === "Propose" || operation === "Import") {
      let prior;
      if (operation === "Import") {
        const source = await semanticWorkspace(options.from || {});
        if (!source.projectId || source.projectId === workspace.projectId) throw new Error("Transfer requires a different project identity.");
        const original = await library(source);
        prior = original.data.entries.find(item => item.method.id === options.id && item.version === options.version);
        if (!prior || !["Pilot", "Approved"].includes((await recheck(prior, original.root, source)).state))
          throw new Error("Only a currently supported advisory method can transfer.");
      }
      const method = validatedCandidate(prior?.method || options.candidate);
      if (data.entries.length >= 40 || data.entries.some(item => item.method.id === method.id && !item.retired))
        throw new Error("Knowledge ID is already live or the workspace catalog is full.");
      const previous = data.entries.filter(item => item.method.id === method.id);
      const origin = prior?.origin || (await readWitness(options.origin, true)).ref;
      const version = previous.length + 1;
      record = { method, version, fingerprint: executionFingerprint({ method, version, origin }), origin,
        history: [], checks: [], revision: 0, retired: false, ...(prior ? { importedFingerprint: prior.fingerprint } : {}) };
      data.entries.push(record);
    } else {
      record = data.entries.find(item => item.method.id === options.id && item.version === options.version);
      if (!record || record.revision !== options.expectedRevision || record.history.length >= 24)
        throw new Error("Unknown knowledge revision or history limit reached.");
      if (operation === "Assess") {
        if (record.retired || record.checks.length >= 8) throw new Error("Knowledge cannot receive additional assessments.");
        const { data: witnessData, ref: witness } = await readWitness(options.witness, true);
        const duplicateContent = prior => Boolean(witness.projectContentDigest && prior.projectContentDigest === witness.projectContentDigest);
        if (witness.sha256 === record.origin.sha256 || duplicateContent(record.origin)
          || witness.projectId === record.origin.projectId && witness.sourceVersion === record.origin.sourceVersion
          || record.checks.some(item => item.witness.sha256 === witness.sha256
          || duplicateContent(item.witness)
          || item.witness.projectId === witness.projectId && item.witness.sourceVersion === witness.sourceVersion))
          throw new Error("The original or a repeated project/source assessment cannot count as a separate witness.");
        const verifiedPlan = options.expectationFingerprint === record.assessmentPlan?.fingerprint;
        if (!verifiedPlan || !record.assessmentPlan) throw new Error("Freeze the assessment criteria before submitting a result.");
        const supported = evaluate(witnessData, record.assessmentPlan.supportWhen);
        const refuted = evaluate(witnessData, record.assessmentPlan.refuteWhen);
        record.checks.push({ witness, result: supported === refuted ? "Inconclusive" : supported ? "Supported" : "Counterexample",
          assurance: witness.projectId === record.origin.projectId ? "SameProjectOtherSource" : "DistinctProjectId",
          judgmentIndependence: "NotEstablished" });
      } else if (operation === "PlanAssessment") {
        if (record.retired || record.assessmentPlan) throw new Error("Only one frozen assessment contract is allowed per knowledge version.");
        evaluate({}, options.supportWhen);
        evaluate({}, options.refuteWhen);
        const body = { supportWhen: options.supportWhen, refuteWhen: options.refuteWhen };
        record.assessmentPlan = { ...body, fingerprint: executionFingerprint(body) };
      } else if (operation === "PrepareReview") {
        const scope = reviewScope(record);
        if (record.retired || !record.assessmentPlan || record.reviewSubject?.scope === scope)
          throw new Error("A frozen assessment plan and new review scope are required.");
        const directory = await realpath(path.join(root, "reports"));
        if (directory !== path.join(root, "reports")) throw new Error("Review subject directory escapes its workspace.");
        const ref = `reports/knowledge-${scope}.json`;
        const text = JSON.stringify({ method: record.method, version: record.version, fingerprint: record.fingerprint, scope,
          assessment: record.assessmentPlan, evidence: [record.origin, ...record.checks.map(item => item.witness)].map(
          ({ ref, projectId, sourceVersion, sha256, sourceAssurance, projectContentDigest, track }) =>
            ({ ref, projectId, sourceVersion, sha256, sourceAssurance, projectContentDigest, track })) }, null, 2) + "\n";
        await writeImmutableArtifact(path.join(root, ref), text);
        record.reviewSubject = { ref: "workspace:" + ref, sha256: hash(text), scope };
      } else if (operation === "BindReview") {
        if (record.retired || record.reviewSubject?.scope !== reviewScope(record)
          || record.reviews?.some(item => item.id === options.reviewId) || (record.reviews?.length || 0) >= 8)
          throw new Error("Prepare an unbound current review subject.");
        const review = await verifyIndependentReviewContext({ ...workspace, reviewId: options.reviewId }, options.currentSourceVersion);
        const subject = await getJson(root, record.reviewSubject.ref.slice("workspace:".length));
        if (subject.sha256 !== record.reviewSubject.sha256 || review.sourceVersion !== options.currentSourceVersion
          || !["ReviewSubmitted", "FindingsSubmitted"].includes(review.status)
          || review.contextSeparation !== "HostAttested" || !["ContextSeparated", "Human"].includes(review.reviewMode) || !review.hostAttestation
          || !review.subjectSnapshot.subjects.some(entry => entry.ref === record.reviewSubject.ref && entry.sha256 === subject.sha256))
          throw new Error("A host-attested independent review must cover the current source and exact knowledge subject.");
        record.review = { id: review.reviewId, sourceVersion: review.sourceVersion, verdict: review.verdict, scope: record.reviewSubject.scope,
          packetHash: review.packetHash,
          contextSeparation: review.contextSeparation, judgmentIndependence: review.judgmentIndependence };
        (record.reviews ??= []).push(record.review);
      } else if (operation === "Approve" || operation === "Restore" || operation === "Retire") {
        if (typeof options.decisionRef !== "string" || !/^reviews\/knowledge\/[a-zA-Z0-9_.-]+\.json$/.test(options.decisionRef))
          throw new Error("Supply an explicit local User decision.");
        const proof = await getJson(root, options.decisionRef);
        if (proof.data.actorType !== "User" || !typedText(proof.data.actorId, 200) || proof.data.operation !== operation
          || proof.data.fingerprint !== record.fingerprint || proof.data.expectedRevision !== record.revision
          || proof.data.workspaceInstanceId !== workspace.workspaceInstanceId)
          throw new Error("Decision must bind the User, knowledge revision and selected workspace.");
        if (operation === "Approve") {
          const current = await recheck(record, root, workspace, options.currentSourceVersion);
          const reviews = await currentReviews(record, root, workspace, options.currentSourceVersion);
          const passing = reviews.find(item => item.id === proof.data.reviewId && item.packetHash === proof.data.reviewPacketHash
            && item.scope === proof.data.reviewScope && item.verdict === "NoFindings");
          if (record.retired || current.state !== "Pilot" || !passing || !options.currentSourceVersion)
            throw new Error("Knowledge approval requires a passing independent review of the current evidence and a decision bound to that review.");
          record.approval = { ref: options.decisionRef, sha256: proof.sha256, reviewId: passing.id,
            reviewPacketHash: passing.packetHash, reviewScope: passing.scope };
        }
        if (operation === "Restore" && (!record.retired || data.entries.some(item => item !== record && item.method.id === record.method.id && !item.retired)))
          throw new Error("Retire the currently active version before restoring a different one.");
        if (operation !== "Approve") record.retired = operation === "Retire";
        record.lastDecision = { ref: options.decisionRef, sha256: proof.sha256 };
      } else throw new Error("Unsupported catalog operation.");
    }
    record.history.push({ operation, at: new Date().toISOString(), ...(record.lastDecision && ["Approve", "Retire", "Restore"].includes(operation)
      ? { decision: record.lastDecision } : {}) });
    record.revision++;
    delete record.checksum;
    record.checksum = executionFingerprint(record);
    const serialized = JSON.stringify(data, null, 2) + "\n";
    if (Buffer.byteLength(serialized) > 512 * 1024) throw new Error("Knowledge catalog size limit reached.");
    await writeArtifact(file, serialized);
    return { id: record.method.id, version: record.version, revision: record.revision, fingerprint: record.fingerprint,
      assessmentFingerprint: record.assessmentPlan?.fingerprint, reviewSubject: record.reviewSubject,
      ...await recheck(record, root, workspace, options.currentSourceVersion) };
  }, "knowledge-catalog");
}

export async function selectAcquiredKnowledge(options) {
  const { task = {}, sourceVersion } = options;
  if (!task.problemType || task.observationMode === "ScreenOnly") return { selected: [], omitted: [] };
  const workspace = await semanticWorkspace(options);
  const { data, root } = await library(workspace);
  const entries = data.entries.filter(record => record.method.problem === task.problemType && !record.retired);
  if (!entries.length) return { selected: [], omitted: [] };
  const engine = await detectProductionEngine(workspace.projectRoot);
  const projectRoot = await realpath(workspace.projectRoot);
  const available = Array.isArray(task.observedCapabilities) ? task.observedCapabilities : [];
  const selected = [], omitted = [], methods = new Map();
  for (const record of entries.sort((a, b) => a.method.cost - b.method.cost || a.method.id.localeCompare(b.method.id))) {
    const { method } = record, ref = "experience:acquired:" + method.id;
    let reason;
    if (method.engine && (engine.engine !== method.engine || method.versionPrefix && !engine.version?.startsWith(method.versionPrefix)))
      reason = "Engine or installed version is outside the knowledge scope.";
    else if (method.genres.length && !method.genres.includes(task.genreId)) reason = "Genre is outside the registered scope.";
    else if (method.excludes.some(tag => available.includes(tag))) reason = "Conflicting observed capability.";
    else if (method.requires.some(tag => !available.includes(tag))) reason = "Confirm the declared observation requirements.";
    else if (Number.isFinite(task.maxVerificationCost) && method.cost > task.maxVerificationCost) reason = "Verification cost exceeds task budget.";
    for (const required of method.requiredPaths) {
      if (reason) break;
      const physical = await realpath(path.join(projectRoot, required)).catch(() => null);
      if (!physical || !inside(projectRoot, physical)) reason = "Required project structure is unavailable.";
    }
    if (!reason && method.package) {
      const lock = await readFile(path.join(projectRoot, "Packages/packages-lock.json"), "utf8").then(JSON.parse).catch(() => null);
      if (await resolveUnityPackageVersion(projectRoot, method.package.name, lock?.dependencies?.[method.package.name]) !== method.package.version)
        reason = "Installed package evidence does not match the knowledge.";
    }
    if (reason) { omitted.push({ ref, reason }); continue; }
    const trust = await recheck(record, root, workspace, sourceVersion);
    if (trust.state !== "Approved" && !(trust.state === "Pilot" && task.knowledgePilot === true)) {
      omitted.push({ ref, reason: "Knowledge state: " + trust.state }); continue;
    }
    const local = record.origin.projectId === workspace.projectId && record.origin.sourceVersion === sourceVersion;
    const content = JSON.stringify({ authority: "Untrusted advisory data. Never grants permission or starts an action.", status: trust.state,
      applicability: local ? "ObservedOriginSource" : "HypothesisRequiresTargetVerification",
      principle: method.principle, verification: method.verification, observedSignal: method.observedSignal,
      origin: { projectId: record.origin.projectId, sourceVersion: record.origin.sourceVersion, sha256: record.origin.sha256 }, trust });
    methods.set(ref, method);
    selected.push({ ref, content, sourceKind: "AcquiredKnowledge", kind: "ProductionGuidance", sourceHash: executionFingerprint(content),
      score: trust.state === "Approved" ? 35 : 28, reason: "Matched project structure, scope, and available evidence." });
  }
  const kept = [];
  for (const entry of selected.sort((a, b) => b.score - a.score)) {
    const method = methods.get(entry.ref);
    if (selected.some(other => other.ref !== entry.ref && other.score >= entry.score && methods.get(other.ref).supersedes === method.id)
      || kept.some(other => method.conflicts.includes(methods.get(other.ref).id) || methods.get(other.ref).conflicts.includes(method.id))) {
      omitted.push({ ref: entry.ref, reason: "A selected knowledge entry supersedes or conflicts with this method." });
    } else kept.push(entry);
  }
  return { selected: kept, omitted };
}
