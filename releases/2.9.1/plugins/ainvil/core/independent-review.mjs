import { tick, note, encoded } from "./phase1-observation.mjs";
// REQ-AINVIL21-REVIEW-001: source-bound review packets; host attestation is separate from model output.
import { readFile, realpath, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { semanticWorkspace, withSemanticWorkspaceLock } from "./semantic-lifecycle.mjs";
import { buildProjectIndex } from "./index-store.mjs";
import { createSourceSnapshot } from "./source-snapshot.mjs";
import { executionFingerprint } from "./execution-contract.mjs";
import { writeArtifact } from "./artifact-io.mjs";

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const hashBytes = (b) => createHash("sha256").update(b).digest("hex");
const scopes = new Set(["design", "code", "gameplay", "visual"]);
const contextRoles = new Set(["intent", "acceptance", "diff", "artifact", "observation", "constraints", "reference"]);
const roles = new Set(["GDD", "Unity", "Input", "User"]);
const inside = (root, file) => { const rel = path.relative(root, file); return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel); };
function id(value, label = "review ID") { if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(value)) throw new Error(`Invalid ${label}`); return value; }
function actor(value) {
  if (!value || typeof value.id !== "string" || !value.id.trim() || typeof value.sessionId !== "string" || !value.sessionId.trim()) throw new Error("Review actors need ID and sessionId");
  return { id: value.id, sessionId: value.sessionId, ...(value.model ? { model: String(value.model) } : {}) };
}
async function physical(file) { try { return await realpath(file); } catch (e) { if (e.code !== "ENOENT") throw e; const parent = path.dirname(file); if (parent === file) throw e; return path.join(await physical(parent), path.basename(file)); } }
async function store(options, create = false) {
  const c = await semanticWorkspace(options), root = await realpath(c.workspaceRoot);
  const directory = await physical(path.join(c.workspaceRoot, "reviews/independent"));
  if (!inside(root, directory)) throw new Error("Independent review store escapes workspace");
  if (create) await mkdir(directory, { recursive: true });
  return { ...c, directory };
}
async function sourceVersion(c, options) { return (await createSourceSnapshot((await (options.indexBuilder || buildProjectIndex)(c)).index)).sourceVersion; }
async function sourceRef(c, item) {
  if (!item || typeof item.ref !== "string" || !contextRoles.has(item.role)) throw new Error("Review sources need a contained ref and an allowed context role");
  const match = /^(project|workspace):(.+)$/.exec(item.ref);
  if (!match || path.isAbsolute(match[2]) || match[2].split(/[\\/]/).some((p) => p === "..")) throw new Error("Review source must be contained project:/workspace: reference");
  const root = await realpath(match[1] === "project" ? c.projectRoot : c.workspaceRoot), file = await realpath(path.resolve(root, match[2]));
  if (!inside(root, file)) throw new Error("Review source symlink escapes root");
  const fileStat = await stat(file);
  if (!fileStat.isFile() || fileStat.size > 2 * 1024 * 1024) throw new Error("Review source must be a regular file <= 2 MiB; split larger subjects");
  const bytes = await readFile(file), text = /\.(md|txt|json|jsonl|cs|js|mjs|html|css|yaml|yml|shader|asmdef)$/i.test(file);
  return { ref: item.ref, role: item.role, sha256: hashBytes(bytes), bytes: bytes.length,
    ...(text ? { content: bytes.toString("utf8") } : { content: null, contentKind: "BinaryReferenceOnly" }) };
}
const save = (c, record) => writeArtifact(path.join(c.directory, `${record.reviewId}.json`), `${JSON.stringify(record, null, 2)}\n`);

export const prepareIndependentReview = (options) => withSemanticWorkspaceLock(options, async () => {
  const reviewStart = tick();
  const c = await store(options, true), author = actor(options.author);
  if (!scopes.has(options.profile)) throw new Error("Review profile must be design/code/gameplay/visual");
  if (!roles.has(options.acceptanceOwner?.role)) throw new Error("Acceptance owner must remain an existing GDD/Unity/Input/User authority");
  for (const [key, prefix] of [["requirementIds", "REQ"], ["acceptanceIds", "AC"]]) if (!Array.isArray(options[key]) || !options[key].length || options[key].some((v) => typeof v !== "string" || !new RegExp(`^${prefix}-[A-Za-z0-9-]+$`).test(v))) throw new Error(`Independent review requires ${key}`);
  if (!Array.isArray(options.subjectRefs) || !options.subjectRefs.length || options.subjectRefs.length > 100 || !Array.isArray(options.contextRefs) || options.contextRefs.length > 100) throw new Error("Supply 1–100 subject refs and at most 100 context refs");
  if (options.permissions && (!Array.isArray(options.permissions) || options.permissions.some((p) => !["Read", "SubmitFinding"].includes(p)))) throw new Error("Review permissions are read-only plus Finding submission");
  const maxChars = options.maxChars ?? 32000;
  if (!Number.isSafeInteger(maxChars) || maxChars < 1024 || maxChars > 100000) throw new Error("Review packet budget must be 1024–100000 characters");
  const source = await sourceVersion(c, options);
  if (options.sourceVersion && options.sourceVersion !== source) throw new Error("Review subject source version is stale");
  const subjects = await Promise.all(options.subjectRefs.map((entry) => sourceRef(c, entry)));
  const context = await Promise.all(options.contextRefs.map((entry) => sourceRef(c, entry)));
  if (![...subjects, ...context].some((entry) => entry.role === "intent" && entry.content?.trim()) || ![...subjects, ...context].some((entry) => entry.role === "acceptance" && entry.content?.trim())) throw new Error("Review packet must contain confirmed intent and acceptance source text, not IDs alone");
  const exclusions = options.excludedAuthorHistoryRefs || [];
  if (!Array.isArray(exclusions) || exclusions.some((r) => typeof r !== "string" || !r.trim())) throw new Error("Excluded history refs must be strings");
  const manifest = [...subjects, ...context].map(({ content, ...entry }) => entry);
  if (manifest.some((entry) => exclusions.includes(entry.ref))) throw new Error("Excluded author history is present in the review packet");
  const refs = new Map();
  for (const entry of manifest) { if (refs.has(entry.ref) && refs.get(entry.ref) !== entry.sha256) throw new Error("Source changed while preparing review context"); refs.set(entry.ref, entry.sha256); }
  const subjectSnapshot = { sourceVersion: source, subjects: subjects.map(({ content, ...entry }) => entry) };
  const contextManifest = { provided: manifest, excludedAuthorHistoryRefs: [...new Set(exclusions)], exclusionVerification: "DeclaredUntilHostAttested" };
  const reviewId = `IREVIEW-${randomUUID()}`;
  const packet = { schemaVersion: "1.0.0", reviewId, profile: options.profile, requirementIds: options.requirementIds, acceptanceIds: options.acceptanceIds,
    subjectSnapshot, subjectSnapshotHash: executionFingerprint(subjectSnapshot), contextManifest, contextManifestHash: executionFingerprint(contextManifest),
    subjects, context, permissions: ["Read", "SubmitFinding"],
    instructions: "Assess the confirmed intent and acceptance against actual subject/evidence. Report findings and unknowns with source references. Do not modify artifacts or repeat an author's expected verdict. Submit no product approval or unobserved runtime claims." };
  const packetHash = executionFingerprint(packet), contextChars = encoded("review-json", JSON.stringify(packet)).length;
  const record = { schemaVersion: "1.0.0", reviewId, projectRoot: c.projectRoot, projectId: c.projectId, workspaceInstanceId: c.workspaceInstanceId,
    author, acceptanceOwner: { role: options.acceptanceOwner.role, id: options.acceptanceOwner.id || null },
    requirementIds: options.requirementIds, acceptanceIds: options.acceptanceIds, profile: options.profile,
    sourceVersion: source, subjectSnapshot, contextManifest, packetHash, packet: contextChars <= maxChars ? packet : null,
    status: contextChars <= maxChars ? "AwaitingReview" : "NeedsContextSplit", contextChars, maxChars, revision: 1,
    reviewMode: "Unknown", contextSeparation: "Unknown", judgmentIndependence: "NotEstablished", permissions: ["Read", "SubmitFinding"],
    createdAt: new Date().toISOString(), findings: [], events: [{ type: "Prepared", at: new Date().toISOString() }],
    ...(options.supersedesReviewId ? { supersedesReviewId: id(options.supersedesReviewId) } : {}),
    limitations: ["A new session, different model or manifest alone does not establish independent judgment", "Only trusted host attestations can establish context separation; caller JSON claims remain declared", "Reviewer cannot approve product intent or mark runtime behavior verified"] };
  await save(c, record);
  note("review-request", () => ({ status: record.status }), reviewStart);
  return record;
}, "independent-review");

export async function readIndependentReview(options) {
  const c = await store(options), file = path.join(c.directory, `${id(options.reviewId)}.json`);
  if (!inside(c.directory, await realpath(file))) throw new Error("Review record escapes store");
  const record = JSON.parse(await readFile(file, "utf8"));
  if (record.schemaVersion !== "1.0.0" || record.projectRoot !== c.projectRoot || record.projectId !== c.projectId || record.workspaceInstanceId !== c.workspaceInstanceId || record.reviewId !== options.reviewId) throw new Error("Review record identity mismatch");
  if (record.packet && executionFingerprint(record.packet) !== record.packetHash) throw new Error("Review packet integrity mismatch");
  return record;
}

async function assertUnchanged(c, record, options) {
  if (await sourceVersion(c, options) !== record.sourceVersion) throw new Error("Review source changed; prepare a new version-bound review");
  for (const entry of record.contextManifest.provided) {
    const current = await sourceRef(c, entry);
    if (current.sha256 !== entry.sha256) throw new Error(`Review subject/context changed: ${entry.ref}`);
  }
}

export async function verifyIndependentReviewContext(options, sourceVersionHint) {
  const c = await store(options), record = await readIndependentReview(options);
  if (sourceVersionHint && sourceVersionHint !== record.sourceVersion) throw new Error("Review target source changed.");
  if (!sourceVersionHint) await assertUnchanged(c, record, options);
  else for (const entry of record.contextManifest.provided) {
    if ((await sourceRef(c, entry)).sha256 !== entry.sha256) throw new Error("Review context changed: " + entry.ref);
  }
  return record;
}

function checkSubmission(record, submission) {
  if (!submission || submission.packetHash !== record.packetHash || !["NoFindings", "Findings", "Inconclusive"].includes(submission.verdict)) throw new Error("Submission must match packet and declare a review verdict");
  const reviewer = actor(submission.reviewer);
  if (!Array.isArray(submission.findings) || submission.findings.length > 100 || typeof submission.summary !== "string" || !submission.summary.trim()) throw new Error("Review requires summary and findings array");
  if (submission.runtimeVerified === true || submission.productApproved === true || submission.sourceModified === true) throw new Error("Read-only review cannot approve product intent, modify source or certify runtime");
  const known = new Set(record.contextManifest.provided.map((entry) => entry.ref));
  const findings = submission.findings.map((finding) => {
    if (!finding || typeof finding.title !== "string" || !finding.title.trim() || !["Critical", "High", "Medium", "Low"].includes(finding.severity)
      || !Array.isArray(finding.evidenceRefs) || !finding.evidenceRefs.length || finding.evidenceRefs.some((ref) => !known.has(ref))
      || typeof finding.reproduction !== "string" || !finding.reproduction.trim() || typeof finding.proposedAction !== "string" || !finding.proposedAction.trim()) throw new Error("Finding needs severity, packet evidence, reproduction/inspection condition and proposed action");
    return { findingId: `IFINDING-${randomUUID()}`, title: finding.title.trim(), severity: finding.severity,
      evidenceRefs: [...new Set(finding.evidenceRefs)], reproduction: finding.reproduction.trim(), proposedAction: finding.proposedAction.trim(),
      status: "Open", taskId: null, acceptanceOwner: record.acceptanceOwner, sourceVersion: record.sourceVersion };
  });
  if (submission.verdict === "NoFindings" && findings.length || submission.verdict === "Findings" && !findings.length) throw new Error("Review verdict contradicts findings");
  return { reviewer, findings };
}

const trustedCompletions = new WeakSet();
export const submitIndependentReview = (options) => withSemanticWorkspaceLock(options, async () => {
  const submissionStart = tick();
  const c = await store(options), record = await readIndependentReview(options);
  if (!["AwaitingReview", "AwaitingHost", "Running"].includes(record.status) || !record.packet) throw new Error("Review is not awaiting a submission");
  if (options.expectedRevision !== undefined && options.expectedRevision !== record.revision) throw Object.assign(new Error("Independent review revision conflict"), { code: "RevisionConflict", currentRevision: record.revision });
  if (record.status === "Running" && !trustedCompletions.has(options)) throw new Error("Running host review cannot be replaced by a public submission");
  const { reviewer, findings } = checkSubmission(record, options.submission);
  await assertUnchanged(c, record, options);
  const self = reviewer.id === record.author.id || reviewer.sessionId === record.author.sessionId;
  let reviewMode = self ? "Self" : "Unknown", contextSeparation = "Unknown", attestation = null;
  // Private object identity is deliberately unrepresentable in a CLI/MCP JSON payload.
  if (trustedCompletions.has(options) && !self) {
    const a = options.hostAttestation;
    const valid = a && a.packetHash === record.packetHash && a.subjectSnapshotHash === record.packet.subjectSnapshotHash && a.contextManifestHash === record.packet.contextManifestHash
      && a.reviewer?.id === reviewer.id && a.reviewer?.sessionId === reviewer.sessionId && a.readOnly === true && a.permissionsEnforced === true
      && a.historyPolicy === "Excluded" && a.memoryPolicy === "Fresh" && ["ContextSeparated", "Human"].includes(a.mode)
      && Array.isArray(a.permissions) && a.permissions.every((p) => ["Read", "SubmitFinding"].includes(p)) && a.permissions.includes("Read");
    if (valid) { reviewMode = a.mode; contextSeparation = "HostAttested"; attestation = structuredClone(a); }
  }
  record.reviewer = reviewer; record.findings = findings; record.verdict = options.submission.verdict; record.summary = options.submission.summary.trim();
  record.declaredMode = options.submission.claimedMode || "Unknown";
  record.reviewMode = reviewMode; record.contextSeparation = contextSeparation; record.hostAttestation = attestation;
  record.status = findings.length ? "FindingsSubmitted" : "ReviewSubmitted";
  record.ownerDecision = "AwaitingOwner"; record.completedAt = new Date().toISOString(); record.revision++;
  record.events.push({ type: "Submitted", reviewMode, at: record.completedAt }); delete record.execution;
  await save(c, record);
  note("review-result", () => ({ status: record.verdict }), submissionStart);
  return record;
}, "independent-review");

export async function runIndependentReview(options, { hostAdapter } = {}) {
  if (!hostAdapter || typeof hostAdapter.executeReadOnly !== "function" || typeof hostAdapter.attestContext !== "function") {
    const record = await readIndependentReview(options);
    return { ...record, hostRequest: record.packet, nextAction: "Execute the packet in a read-only isolated host context; submit results or provide a trusted host adapter", hostAdapterAvailable: false };
  }
  const reservation = await withSemanticWorkspaceLock(options, async () => {
    const c = await store(options), record = await readIndependentReview(options);
    if (record.status === "Running" && options.recoverExpired === true && Date.parse(record.execution?.expiresAt) <= Date.now()) {
      record.status = "AwaitingHost";
      record.events.push({ type: "ExpiredReadOnlyHostRecovered", at: new Date().toISOString() });
    }
    if (!["AwaitingReview", "AwaitingHost"].includes(record.status) || !record.packet) throw new Error("Independent review is not ready for execution; expired crashed host runs require recoverExpired");
    if (options.expectedRevision !== undefined && options.expectedRevision !== record.revision) throw new Error("Independent review revision conflict");
    await assertUnchanged(c, record, options);
    const token = `HOST-${randomUUID()}`, timeoutMs = options.timeoutMs ?? 60000;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw new Error("Review timeout must be 1–120000 ms");
    record.status = "Running"; record.execution = { token, timeoutMs, startedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + timeoutMs).toISOString() }; record.revision++;
    record.events.push({ type: "HostStarted", at: record.execution.startedAt }); await save(c, record);
    return { c, record, token, timeoutMs };
  }, "independent-review");
  const controller = new AbortController(); let timer;
  try {
    const { execution, hostAttestation } = await Promise.race([
      (async () => {
        const execution = await hostAdapter.executeReadOnly(structuredClone(reservation.record.packet), { signal: controller.signal, permissions: ["Read", "SubmitFinding"] });
        // Separate host method: an attestation field in model output is ignored.
        const hostAttestation = await hostAdapter.attestContext({ packetHash: reservation.record.packetHash, packet: structuredClone(reservation.record.packet), execution, signal: controller.signal });
        return { execution, hostAttestation };
      })(),
      new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("Independent host review timed out")); }, reservation.timeoutMs); })
    ]);
    const trusted = { ...options, expectedRevision: reservation.record.revision, submission: execution.submission || execution, hostAttestation };
    trustedCompletions.add(trusted);
    return await submitIndependentReview(trusted);
  } catch (error) {
    return withSemanticWorkspaceLock({ ...options, expectedRevision: undefined }, async () => {
      const c = await store(options), record = await readIndependentReview(options);
      if (record.execution?.token !== reservation.token) throw error;
      record.status = "AwaitingHost"; record.revision++; record.events.push({ type: "HostFailed", at: new Date().toISOString(), error: error.message });
      record.execution = null; record.lastError = error.message; await save(c, record); return record;
    }, "independent-review");
  } finally { clearTimeout(timer); controller.abort(); }
}
