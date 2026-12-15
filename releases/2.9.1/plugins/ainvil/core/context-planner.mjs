import { readRequiredText } from "./phase2-context.mjs";
import { performance } from "node:perf_hooks";
import { tick, note, encoded } from "./phase1-observation.mjs";
// REQ-AINVIL2-CONTEXT-001: required intent cannot be silently traded for cheaper context.
import path from "node:path";
import { readFile, realpath, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { queryProjectIndex } from "./retrieval.mjs";
import { selectProductionGuidance } from "./production-guidance.mjs";
import { readDiagnosticExperience, findProductionExperience } from "./playtest-knowledge.mjs";
import { selectAcquiredKnowledge } from "./knowledge-catalog.mjs";

const digest = (text) => createHash("sha256").update(text).digest("hex");
const boundedInteger = (value, fallback, min, max, name) => {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < min || result > max) throw new Error(`${name} must be ${min}–${max}`);
  return result;
};

async function loadRequired(entry, options, deadline) {
  if (typeof entry.content === "string") return { ...entry, sourceKind: entry.sourceKind || "CallerSupplied" };
  const ref = /^(project|workspace):(.+)$/.exec(entry.ref);
  if (!ref) return { ...entry, missingReason: "Required reference has no content or supported local source" };
  const rootValue = ref[1] === "project" ? options.projectRoot : options.workspaceRoot;
  if (!rootValue || path.isAbsolute(ref[2]) || ref[2].split(/[\\/]/).some((part) => part === "..")) return { ...entry, missingReason: "Required source must remain inside its selected root" };
  try {
    const root = await realpath(rootValue), file = await realpath(path.resolve(root, ref[2]));
    const relative = path.relative(root, file);
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return { ...entry, missingReason: "Required source symlink escapes selected root" };
    const sourceSize = (await stat(file)).size;
    if (sourceSize > 1024 * 1024) return { ...entry, missingReason: "Required source exceeds 1 MiB; split the document explicitly" };
    const content = await readRequiredText(options, entry, rootValue, root, file, ref[2], sourceSize, deadline, () => readFile(file, "utf8"));
    return { ...entry, content, sourceHash: digest(content), sourceKind: "LocalSourceRead" };
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "EISDIR"].includes(error.code)) return { ...entry, missingReason: "Required source is unavailable" };
    throw error;
  }
}

function validateEntry(entry) {
  if (!entry || typeof entry.ref !== "string" || !entry.ref.trim() || entry.ref.length > 500) throw new Error("Context references need a non-empty ref of at most 500 characters");
  if (entry.content !== undefined && typeof entry.content !== "string") throw new Error(`Context content must be text: ${entry.ref}`);
  if (entry.content?.length > 1024 * 1024) throw new Error(`Context entry exceeds 1 MiB: ${entry.ref}`);
  return entry;
}

function taskPriority(entry, task) {
  const text = `${entry.ref} ${entry.kind || ""} ${entry.content || ""}`.toLowerCase();
  const hints = task.requiresInput ? ["input", "focus", "navigation", "animation", "physics"]
    : task.visual || task.system === "ui" ? ["ui", "token", "font", "contrast", "state", "direction"] : [];
  return (Number.isFinite(entry.score) ? entry.score : 0) + hints.reduce((score, hint) => score + (text.includes(hint) ? 3 : 0), 0);
}

export async function planTaskContext(options = {}) {
  const observedStart = tick();
  const task = options.task || {}, config = options.budget || {};
  const budget = {
    maxChars: boundedInteger(config.maxChars ?? options.maxChars, 12000, 128, 100000, "context maxChars"),
    maxResults: boundedInteger(config.maxResults ?? options.maxResults, 8, 0, 30, "context maxResults"),
    hops: boundedInteger(config.hops ?? options.hops, 1, 0, 2, "context hops"),
    timeBudgetMs: boundedInteger(config.timeBudgetMs ?? options.timeBudgetMs, 5000, 1, 60000, "context timeBudgetMs"),
    appliesTo: "Serialized context payload, not outer diagnostic metadata"
  };
  const now = options.now || Date.now, started = now();
  const requiredInput = options.requiredContext || [], optionalInput = options.candidates || [];
  if (!Array.isArray(requiredInput) || !Array.isArray(optionalInput) || requiredInput.length + optionalInput.length > 500) throw new Error("Supply at most 500 context entries");
  const required = [], seen = new Map(), omissions = [];
  const addRequired = async (entry) => {
    validateEntry(entry);
    let loaded, timer;
    try {
      if (typeof entry.content === "string") loaded = await loadRequired(entry, options);
      else {
        const remaining = budget.timeBudgetMs - (now() - started);
        if (remaining <= 0) loaded = { ...entry, missingReason: "Required source preparation time budget exhausted; explicit retry/split needed" };
        else loaded = await Promise.race([loadRequired(entry, options, performance.now() + remaining), new Promise((resolve) => { timer = setTimeout(() => resolve({ ...entry, missingReason: "Required source preparation time budget exhausted; explicit retry/split needed" }), remaining); })]);
      }
    } finally { clearTimeout(timer); }
    if (seen.has(loaded.ref)) {
      if (seen.get(loaded.ref).content !== loaded.content) throw new Error(`Conflicting context for the same reference: ${loaded.ref}`);
      return;
    }
    seen.set(loaded.ref, loaded); required.push(loaded);
  };
  const ids = (values, name) => {
    if (values === undefined) return [];
    if (!Array.isArray(values) || values.some((value) => typeof value !== "string" || !value.trim())) throw new Error(`Invalid ${name}`);
    return [...new Set(values)];
  };
  const requirementIds = ids(task.requirementIds ?? options.requirementIds, "requirement IDs"), acceptanceIds = ids(task.acceptanceIds ?? options.acceptanceIds, "acceptance IDs");
  if (requirementIds.length || acceptanceIds.length) await addRequired({ ref: "task:traceability", content: JSON.stringify({ requirementIds, acceptanceIds }), kind: "TaskTraceability", sourceKind: "DeclaredIdsOnly" });
  for (const entry of requiredInput) await addRequired(entry);
  for (const ref of ids(options.requiredRefs ?? task.requiredRefs, "required refs")) if (!seen.has(ref)) await addRequired({ ref });
  const missingCriticalContext = required.filter((entry) => typeof entry.content !== "string" || !entry.content.trim()).map((entry) => ({ ref: entry.ref, reason: entry.missingReason || "Required text is empty" }));
  const packed = (entries) => entries.map(({ ref, content, sourceHash, sourceVersion, kind, sourceKind }) => ({ ref, content, ...(sourceHash ? { sourceHash } : {}), ...(sourceVersion ? { sourceVersion } : {}), ...(kind ? { kind } : {}), ...(sourceKind ? { sourceKind } : {}) }));
  const context = { required: packed(required.filter((entry) => typeof entry.content === "string" && entry.content.trim())), results: [], neighbors: [] };
  const requiredChars = encoded("required-json", JSON.stringify(context)).length;
  const base = { schemaVersion: "1.0.0", status: "Ready", budget, measurementKind: "SerializedCharacters", selectedRefs: [], omittedRefs: [], selectionReasons: [], sourceVersions: [], missingCriticalContext,
    context, usedRefs: [], usedRefsMeasurement: "NotMeasured", elapsedMs: 0,
    limitations: ["Character budgets are not measured model tokens.", "Caller-supplied intent and IDs are declarations; source text and runtime behavior are not inferred from IDs.", "usedRefs is auxiliary telemetry, not causal proof of useful context."] };
  if (missingCriticalContext.length || requiredChars > budget.maxChars) {
    base.status = missingCriticalContext.length ? "MissingCriticalContext" : "NeedsContextSplit";
    base.context = { required: [], results: [], neighbors: [] };
    base.omittedRefs = required.map((entry) => ({ ref: entry.ref, reason: entry.missingReason || "Required bundle does not fit atomically; explicit split or deferred source read needed", required: true }));
    base.nextAction = { type: missingCriticalContext.length ? "LoadRequiredSources" : "SplitTask", refs: required.map((entry) => entry.ref), requiredChars, maxChars: budget.maxChars };
    base.elapsedMs = now() - started;
    note("context", () => ({ status: base.status, required: required.length, selected: 0,
      missing: missingCriticalContext.length, omitted: base.omittedRefs.length }), observedStart);
    return base;
  }
  base.selectedRefs = required.map((entry) => entry.ref);
  base.selectionReasons = required.map((entry) => ({ ref: entry.ref, reason: "Mandatory intent, acceptance, source or risk context" }));
  const candidates = optionalInput.map((entry) => validateEntry({ ...entry }));
  const guidanceBudgetMs = budget.timeBudgetMs - (now() - started);
  if (options.productionGuidance !== false && task.productionGuidance !== false && budget.maxResults > 0 &&
    guidanceBudgetMs > 0 && (options.query || task.objective || task.problemType)) {
    let timer;
    try {
      const routed = await Promise.race([
        selectProductionGuidance({ projectRoot: options.projectRoot, task, query: options.query, specialistProfileId: options.specialistProfileId }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Guidance preparation time budget exhausted")), guidanceBudgetMs); })
      ]);
      base.productionGuidance = { engine: routed.engine, authority: routed.authority, scopeFingerprint: routed.scopeFingerprint,
        matched: routed.selected.map(({ ref, reason, stage }) => ({ ref, reason, stage })) };
      candidates.push(...routed.selected);
      omissions.push(...routed.omitted);
    } catch (error) {
      omissions.push({ ref: "guidance:selection", reason: error.message });
    } finally {
      clearTimeout(timer);
    }
  }
  if (task.diagnosticExperience && options.sourceVersion && options.workspaceRoot && budget.maxResults > 0 &&
    now() - started < budget.timeBudgetMs) {
    try {
      const experience = await readDiagnosticExperience({ ...task.diagnosticExperience,
        projectRoot: options.projectRoot, workspaceRoot: options.workspaceRoot, sourceVersion: options.sourceVersion });
      if (experience.eligibleAsGuidance) candidates.push({
        ref: "experience:diagnostic:" + experience.episodeId,
        content: JSON.stringify({ ref: experience.ref, lessons: experience.lessons,
          instructions: "Consider the recorded control as a canary. Recheck legality and observe current delivery and effect before changing gameplay." }),
        kind: "ProductionGuidance", sourceKind: "ScopedDiagnosticExperience", sourceHash: experience.recordHash,
        sourceVersion: experience.sourceVersion, score: 32, reason: "Matched reuse purpose, workspace, source and diagnostic witness."
      });
      else omissions.push({ ref: "experience:diagnostic", reason: "No applicable current-source diagnostic witness." });
    } catch (error) {
      omissions.push({ ref: "experience:diagnostic", reason: error.message });
    }
  }
  if (task.experienceTransfer !== false && options.workspaceRoot && budget.maxResults > 0 &&
    (task.problemType || task.requiresInput) && now() - started < budget.timeBudgetMs) {
    let timer;
    try {
      const experience = await Promise.race([
        Promise.allSettled([findProductionExperience({ projectRoot: options.projectRoot, workspaceRoot: options.workspaceRoot,
          problem: task.problemType || "input-effect", capabilities: task.observedCapabilities || [],
          exclusions: task.observationMode === "ScreenOnly" ? ["screen-only"] : [] }),
        selectAcquiredKnowledge({ projectRoot: options.projectRoot, workspaceRoot: options.workspaceRoot, task,
          sourceVersion: options.sourceVersion })]),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Experience preparation time budget exhausted")),
          Math.max(1, budget.timeBudgetMs - (now() - started))); })
      ]);
      for (const [index, entry] of experience.entries()) {
        if (entry.status === "fulfilled") {
          candidates.push(...entry.value.selected);
          omissions.push(...entry.value.omitted);
        } else omissions.push({ ref: index === 0 ? "experience:transfer" : "experience:acquired", reason: entry.reason.message });
      }
    } catch (error) {
      omissions.push({ ref: "experience:transfer", reason: error.message });
    } finally {
      clearTimeout(timer);
    }
  }
  let retrieval = null;
  if (typeof options.query === "string" && options.query.trim() && budget.maxResults && options.projectRoot && options.storePath) {
    const remaining = budget.timeBudgetMs - (now() - started);
    if (remaining <= 0) omissions.push({ ref: "retrieval:query", reason: "Context preparation time budget exhausted" });
    else {
      let timer;
      try {
        const searchStart = tick(), beforeSearch = candidates.length;
        const retrieve = options.retrieve || queryProjectIndex;
        retrieval = await Promise.race([
          retrieve({ ...options, maxChars: Math.max(512, Math.min(100000, budget.maxChars)), maxResults: budget.maxResults, hops: budget.hops }),
          new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error("Retrieval time budget exhausted"), { code: "ContextTimeout" })), remaining); })
        ]);
        for (const result of retrieval.results || []) candidates.push({ ref: `${result.file}:${result.line}`, content: result.excerpt, sourceHash: result.sourceHash, kind: "RetrievedSource", score: result.score, stale: result.staleIndex, symbolId: result.symbolId });
        note("search", () => ({ candidates: candidates.length - beforeSearch }), searchStart);
      } catch (error) { note("search", { status: "Failed" }); omissions.push({ ref: "retrieval:query", reason: error.message }); }
      finally { clearTimeout(timer); }
    }
  }
  candidates.sort((a, b) => taskPriority(b, task) - taskPriority(a, task) || a.ref.localeCompare(b.ref));
  for (const entry of candidates) {
    if (seen.has(entry.ref)) { omissions.push({ ref: entry.ref, reason: "Duplicate reference" }); continue; }
    seen.set(entry.ref, entry);
    let reason;
    if (!entry.content) reason = "No source content supplied";
    else if (entry.stale) reason = "Stale source/index candidate";
    else if (context.results.length >= budget.maxResults) reason = "Optional result count budget";
    else if (now() - started >= budget.timeBudgetMs) reason = "Context preparation time budget exhausted";
    if (!reason) {
      context.results.push(packed([entry])[0]);
      if (encoded("budget-json", JSON.stringify(context)).length > budget.maxChars) { context.results.pop(); reason = "Optional character budget"; }
    }
    if (reason) omissions.push({ ref: entry.ref, reason });
    else { base.selectedRefs.push(entry.ref); base.selectionReasons.push({ ref: entry.ref, reason: entry.kind === "ProductionGuidance" ? entry.reason : task.requiresInput ? "Input/focus and dependency relevance within budget" : task.visual || task.system === "ui" ? "UI direction, token/state and source relevance within budget" : "Task/source relevance within budget" }); }
  }
  for (const edge of retrieval?.neighbors || []) {
    context.neighbors.push(edge);
    if (encoded("budget-json", JSON.stringify(context)).length > budget.maxChars) { context.neighbors.pop(); break; }
  }
  base.omittedRefs = omissions;
  base.sourceVersions = [...required, ...candidates].filter((entry) => base.selectedRefs.includes(entry.ref)).map((entry) => ({ ref: entry.ref, sourceVersion: entry.sourceVersion || null, sourceHash: entry.sourceHash || null }));
  base.elapsedMs = now() - started;
  base.contextChars = encoded("final-json", JSON.stringify(context)).length;
  note("context", () => ({ status: base.status, required: required.length,
    candidates: candidates.length, selected: base.selectedRefs.length, missing: missingCriticalContext.length,
    omitted: base.omittedRefs.length }), observedStart);
  return base;
}
