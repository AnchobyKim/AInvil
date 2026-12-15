// REQ-AINVIL2-REVIEW-001: selective expertise and durable finding -> task -> evidence closure.
import path from "node:path";
import { readFile, realpath, mkdir } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { domainReviewChecklists } from "./workflow-policy.mjs";
import { semanticWorkspace, withSemanticWorkspaceLock } from "./semantic-lifecycle.mjs";
import { buildProjectIndex } from "./index-store.mjs";
import { createSourceSnapshot } from "./source-snapshot.mjs";
import { writeArtifact } from "./artifact-io.mjs";
import { normalizeProjectPath } from "./validation-coverage.mjs";

export const specialistReviewModules = Object.freeze({
  ...domainReviewChecklists,
  technical: ["Ownership and system invariants are explicit", "Dependencies and failure/recovery boundaries are identified"],
  scope: ["Changes preserve confirmed intent", "Product choices and deferred validation are disclosed"]
});

export function selectReviewModules(task = {}, budget = {}) {
  const maxReviews = budget.maxReviews ?? 4, timeBudgetMs = budget.timeBudgetMs ?? 30000;
  if (!Number.isSafeInteger(maxReviews) || maxReviews < 0 || maxReviews > 32 || !Number.isSafeInteger(timeBudgetMs) || timeBudgetMs < 1 || timeBudgetMs > 300000) throw new Error("Invalid review budget");
  const required = new Set(task.domains || []), candidates = new Map();
  if (!Array.isArray(task.domains || [])) throw new Error("Review domains must be an array");
  for (const moduleId of required) if (!Object.hasOwn(specialistReviewModules, moduleId)) throw new Error(`Unknown specialist review module: ${moduleId}`);
  const add = (id, reason, critical = false) => { candidates.set(id, reason); if (critical) required.add(id); };
  for (const id of required) add(id, "Explicitly requested domain", true);
  if (Object.hasOwn(specialistReviewModules, task.system)) add(task.system, "Changed system ownership", true);
  if (task.system === "ui" || task.visual) { add("ux", "UI information and interaction"); add("artDirection", "Visual surface or authored asset change"); }
  if (task.requiresInput) { add("gameFeel", "Input response and feedback change"); add("ux", "Input/navigation behavior"); add("accessibility", "Input alternatives and focus"); }
  if (task.changesTypography || task.changesColor || task.changesFocus) add("accessibility", "Readability, contrast or focus change");
  if (task.onboarding) add("onboarding", "First-use behavior change");
  if (["high", "very-high"].includes(task.risk) || ["save", "economy", "networking", "architecture"].includes(task.system)) { add("technical", "Strict risk floor", true); add("scope", "Strict scope floor", true); }
  const selected = [], omitted = [];
  for (const id of [...required, ...candidates.keys()]) {
    if (selected.some((entry) => entry.moduleId === id) || omitted.some((entry) => entry.moduleId === id)) continue;
    const entry = { moduleId: id, reason: candidates.get(id) || "Required domain", required: required.has(id), questions: [...specialistReviewModules[id]] };
    if (selected.length < maxReviews) selected.push(entry); else omitted.push({ moduleId: id, required: required.has(id), reason: "Review count budget; split review scope rather than silently waive mandatory review" });
  }
  const missingRequired = omitted.filter((entry) => entry.required).map((entry) => entry.moduleId);
  return { schemaVersion: "1.0.0", status: missingRequired.length ? "NeedsReviewSplit" : "Ready", selected, omitted, missingRequired, budget: { maxReviews, timeBudgetMs },
    limitations: ["Selection prepares existing roles; no reviewer/model is automatically invoked.", "Time budget bounds submissions and is not a claim of observed reviewer work."] };
}

async function store(options, create = false) {
  const c = await semanticWorkspace(options), root = await realpath(c.workspaceRoot), reviews = path.join(root, "reviews");
  if (create) await mkdir(reviews, { recursive: true });
  const reviewRoot = await realpath(reviews);
  const relative = path.relative(root, reviewRoot);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error("Review storage escapes its workspace");
  const directory = path.join(reviewRoot, "modules"); if (create) await mkdir(directory, { recursive: true });
  const physical = await realpath(directory).catch((error) => { if (error.code === "ENOENT" && !create) return directory; throw error; });
  const rel = path.relative(root, physical);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error("Review storage symlink escapes its workspace");
  return { ...c, directory: physical };
}

function identity(id) { if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new Error("Invalid review ID"); return id; }
async function currentVersion(options, c) { return (await createSourceSnapshot((await (options.indexBuilder || buildProjectIndex)(c)).index)).sourceVersion; }
const save = (c, record) => writeArtifact(path.join(c.directory, `${record.reviewId}.json`), `${JSON.stringify(record, null, 2)}\n`);

export const createReviewRun = (options) => withSemanticWorkspaceLock(options, async () => {
  const c = await store(options, true), selection = selectReviewModules(options.task, options.budget);
  const requirementIds = options.requirementIds || options.task?.requirementIds;
  if (!Array.isArray(requirementIds) || !requirementIds.length || requirementIds.some((id) => typeof id !== "string" || !/^REQ-[A-Za-z0-9-]+$/.test(id))) throw new Error("Review requires requirement IDs");
  const sourceVersion = await currentVersion(options, c);
  if (options.sourceVersion && options.sourceVersion !== sourceVersion) throw new Error("Review source version is stale");
  const record = { schemaVersion: "1.0.0", reviewId: `REVIEW-${randomUUID()}`, projectRoot: c.projectRoot,
    requirementIds: [...new Set(requirementIds)], sourceVersion, revision: 1, createdAt: new Date().toISOString(),
    status: selection.status === "Ready" ? "AwaitingReview" : "NeedsReviewSplit", selection,
    modules: selection.selected.map((entry) => ({ ...entry, status: "Pending", elapsedMs: 0 })), findings: [], events: [],
    limitations: ["Review records do not independently certify runtime behavior or aesthetic quality.", "Closing a finding requires version-matched, scoped stored evidence; evidence producers remain accountable for their observations."] };
  await save(c, record); return record;
}, "specialist-reviews");

export async function readReviewRun(options) {
  const c = await store(options), record = JSON.parse(await readFile(path.join(c.directory, `${identity(options.reviewId)}.json`), "utf8"));
  if (record.schemaVersion !== "1.0.0" || record.projectRoot !== c.projectRoot || record.reviewId !== options.reviewId || !Array.isArray(record.findings)) throw new Error("Foreign or corrupt review record");
  return record;
}

async function localRef(ref, c, json = false) {
  const match = /^(project|workspace):(.+)$/.exec(ref || "");
  if (!match || path.isAbsolute(match[2]) || match[2].split(/[\\/]/).includes("..")) throw new Error("Review references must be contained project:/workspace: sources");
  const root = await realpath(match[1] === "project" ? c.projectRoot : c.workspaceRoot), file = await realpath(path.resolve(root, match[2]));
  const rel = path.relative(root, file);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error("Review reference escapes its selected root");
  const bytes = await readFile(file);
  if (!bytes.length) throw new Error("Review proof/artifact must not be empty");
  return { ref, sha256: createHash("sha256").update(bytes).digest("hex"), ...(json ? { data: JSON.parse(bytes.toString("utf8")) } : {}) };
}

export const updateReviewFinding = (options) => withSemanticWorkspaceLock(options, async () => {
  const c = await store(options), record = await readReviewRun(options);
  if (options.expectedRevision !== undefined && options.expectedRevision !== record.revision) throw Object.assign(new Error("Review revision conflict"), { code: "RevisionConflict", currentRevision: record.revision });
  const action = options.action, input = options.finding || {}, event = { action, at: new Date().toISOString() };
  if (record.selection.status !== "Ready") throw new Error("Split required reviews before submitting findings");
  const module = record.modules.find((entry) => entry.moduleId === (input.moduleId || options.moduleId));
  if (action === "complete-module") {
    if (!module || typeof options.summary !== "string" || !options.summary.trim()) throw new Error("Module completion needs a selected module and review summary");
    const elapsedMs = options.elapsedMs;
    if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0 || record.modules.reduce((sum, entry) => sum + entry.elapsedMs, 0) - module.elapsedMs + elapsedMs > record.selection.budget.timeBudgetMs) throw new Error("Review elapsed time exceeds declared submission budget");
    if (record.findings.some((finding) => finding.moduleId === module.moduleId && finding.status !== "Revalidated")) throw new Error("Unresolved findings cannot complete a review module");
    if (!Array.isArray(options.evidenceRefs) || !options.evidenceRefs.length) throw new Error("Module completion needs stored review evidence");
    const evidence = await Promise.all(options.evidenceRefs.map((ref) => localRef(ref, c)));
    const current = await currentVersion(options, c), moduleFindings = record.findings.filter((finding) => finding.moduleId === module.moduleId);
    if (current !== record.sourceVersion && (!moduleFindings.length || moduleFindings.some((finding) => finding.revalidation?.sourceVersion !== current))) throw new Error("Review source changed; create a new review or revalidate its findings");
    for (const finding of moduleFindings) for (const artifact of finding.changedArtifacts || []) if ((await localRef(artifact.ref, c)).sha256 !== artifact.sha256) throw new Error("Review artifact drifted after revalidation");
    Object.assign(module, { status: "Completed", summary: options.summary.trim(), elapsedMs, evidence });
  } else if (action === "add") {
    if (!module || typeof input.title !== "string" || !input.title.trim()) throw new Error("Finding requires a selected module and title");
    const findingId = input.id ? identity(input.id) : `FINDING-${randomUUID()}`;
    if (record.findings.some((finding) => finding.id === findingId)) throw new Error("Finding ID already exists");
    record.findings.push({ id: findingId, moduleId: module.moduleId, title: input.title.trim(), status: "Open", taskId: null,
      requirementIds: record.requirementIds, sourceVersion: record.sourceVersion, createdAt: event.at });
    if (input.visualRequestId) {
      const { inspectVisualReview } = await import("./visual-review.mjs");
      const visual = await inspectVisualReview({ ...c, requestId: input.visualRequestId });
      if (visual.verdict !== "Denied" || visual.sourceVersion !== record.sourceVersion || !visual.renderEvidence) throw new Error("Visual finding needs original source-bound denied native review");
      record.findings.at(-1).visualBefore = { requestId: input.visualRequestId, sourceVersion: visual.sourceVersion, observationHash: visual.observationHash };
    }
    module.status = "NeedsChanges"; event.findingId = findingId;
  } else {
    const finding = record.findings.find((entry) => entry.id === input.id);
    if (!finding) throw new Error("Finding does not exist"); event.findingId = finding.id;
    const owner = record.modules.find((entry) => entry.moduleId === finding.moduleId);
    if (action === "link-task") {
      if (typeof input.taskId !== "string" || !/^TASK-[A-Za-z0-9-]+$/.test(input.taskId) || finding.status === "Revalidated") throw new Error("Open finding needs a valid implementation Task ID");
      finding.taskId = input.taskId; finding.status = "TaskLinked";
    } else if (action === "mark-implemented") {
      if (!finding.taskId || !["TaskLinked", "Implemented"].includes(finding.status) || !Array.isArray(options.changedArtifacts) || !options.changedArtifacts.length) throw new Error("Link a task and actual changed artifacts before implementation completion");
      finding.changedArtifacts = await Promise.all(options.changedArtifacts.map((ref) => localRef(ref, c)));
      finding.implementationSourceVersion = await currentVersion(options, c); finding.status = "Implemented";
    } else if (action === "revalidate") {
      if (finding.status !== "Implemented") throw new Error("An unresolved/unimplemented finding cannot be marked done");
      const proof = await localRef(options.evidenceRef, c, true), current = await currentVersion(options, c), evidence = proof.data;
      const mismatch = [];
      if (!(evidence.status === "Passed" || evidence.outcome === "Passed")) mismatch.push("passing status");
      if (evidence.sourceVersion !== current) mismatch.push("current-source evidence");
      if (current !== finding.implementationSourceVersion) mismatch.push("unchanged implementation source");
      const evidenceProject = typeof evidence.projectRoot === "string" ? await realpath(path.resolve(evidence.projectRoot)).catch(() => null) : null;
      if (normalizeProjectPath(evidenceProject) !== normalizeProjectPath(c.projectRoot)) mismatch.push("current-project identity");
      if (!finding.requirementIds.every((id) => evidence.requirementIds?.includes(id))) mismatch.push("requirement scope");
      if (mismatch.length) throw new Error(`Finding needs current-project, current-source, passing requirement-scoped evidence: ${mismatch.join(", ")}`);
      if (finding.visualBefore && (evidence.visualFindingId !== finding.id || evidence.reviewId !== record.reviewId
        || evidence.before?.requestId !== finding.visualBefore.requestId || evidence.before?.observationHash !== finding.visualBefore.observationHash
        || evidence.before?.sourceVersion !== finding.visualBefore.sourceVersion || evidence.after?.sourceVersion !== current || !evidence.after?.observationHash))
        throw new Error("Data-only closure cannot replace linked before/after visual revalidation");
      for (const artifact of finding.changedArtifacts) if ((await localRef(artifact.ref, c)).sha256 !== artifact.sha256) throw new Error("Changed artifact drifted after implementation");
      if (await currentVersion(options, c) !== current) throw new Error("Source changed during finding revalidation");
      finding.status = "Revalidated"; finding.revalidation = { ref: proof.ref, sha256: proof.sha256, sourceVersion: current, at: event.at };
      owner.status = "Pending"; // A module still needs its own completed review summary.
    } else if (action === "reopen") {
      finding.status = finding.taskId ? "TaskLinked" : "Open"; owner.status = "NeedsChanges"; delete finding.revalidation;
    } else throw new Error("Unsupported finding action");
  }
  record.events.push(event); record.revision++;
  record.status = record.findings.some((finding) => finding.status !== "Revalidated") ? "NeedsChanges"
    : record.modules.every((entry) => entry.status === "Completed") ? "Reviewed" : "AwaitingReview";
  await save(c, record); return record;
}, "specialist-reviews");
