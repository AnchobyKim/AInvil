// REQ-AINVIL2-PLAY-001: bounded local goal controller; separate from deterministic regression proof.
import { createHash } from "node:crypto";
import { evaluatePlaytestPredicate } from "./playtest-harness.mjs";
import { createUnityPlaytestAdapter } from "./playtest-unity-adapter.mjs";

const operators = new Set(["equals", "notEquals", "gt", "gte", "lt", "lte", "changed", "deltaGte", "deltaEquals"]);
const number = (value, fallback, minimum, maximum, name) => {
  const result = value ?? fallback;
  if (!Number.isFinite(result) || result < minimum || result > maximum) throw new Error(`Invalid goal controller ${name}`);
  return result;
};
const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const all = (predicates, before, after) => predicates.every((predicate) => evaluatePlaytestPredicate(predicate, before, after));

export function validateGoalPlaytestSpec(spec) {
  const errors = [];
  if (spec?.schemaVersion !== "1.0.0" || typeof spec?.scenarioId !== "string" || !spec.scenarioId) errors.push("Goal spec needs version and scenario ID");
  if (!["GoalDriven", "Exploratory"].includes(spec?.mode)) errors.push("Goal mode must be GoalDriven or Exploratory");
  for (const [field, prefix] of [["requirementIds", "REQ"], ["acceptanceIds", "AC"]]) if (!Array.isArray(spec?.[field]) || !spec[field].length || spec[field].some((value) => typeof value !== "string" || !new RegExp(`^${prefix}-[A-Za-z0-9-]+$`).test(value))) errors.push(`Goal spec needs ${field}`);
  if (!Array.isArray(spec?.observations) || !spec.observations.length || spec.observations.length > 100) errors.push("Supply 1–100 observations");
  const names = new Set();
  for (const observation of Array.isArray(spec?.observations) ? spec.observations : []) {
    if (typeof observation?.name !== "string" || !observation.name || names.has(observation.name)) errors.push("Goal observation names must be unique");
    names.add(observation?.name);
  }
  const predicates = (values, label, required = true) => {
    if (!Array.isArray(values) || required && !values.length) { errors.push(`${label} requires predicate assertions`); return; }
    for (const predicate of values) if (!names.has(predicate?.observation) || !operators.has(predicate?.operator)
      || predicate.operator !== "changed" && predicate.value === undefined) errors.push(`Invalid ${label} predicate`);
  };
  predicates(spec?.goal, "goal");
  if (spec?.failurePredicates) predicates(spec.failurePredicates, "failure", false);
  if (!Array.isArray(spec?.options) || !spec.options.length || spec.options.length > 100) errors.push("Supply 1–100 legal option definitions");
  const ids = new Set();
  for (const option of Array.isArray(spec?.options) ? spec.options : []) {
    if (typeof option?.id !== "string" || !option.id || ids.has(option.id)) errors.push("Goal options need unique IDs"); ids.add(option?.id);
    if (!Array.isArray(option?.actions) || !option.actions.length || option.actions.length > 100 || option.actions.some((action) => !action || typeof action.type !== "string")) errors.push("Goal option needs 1–100 explicit actions");
    predicates(option?.when || [], `option ${option?.id} legality`, false); predicates(option?.effects, `option ${option?.id} effect`);
    if (option?.when?.some((predicate) => ["changed", "deltaGte", "deltaEquals"].includes(predicate.operator))) errors.push("Legality predicates must describe current state, not a future delta");
    if (option?.maxAttempts !== undefined && (!Number.isSafeInteger(option.maxAttempts) || option.maxAttempts < 1 || option.maxAttempts > 100)) errors.push("maxAttempts must be 1–100");
    if (option?.priority !== undefined && !Number.isFinite(option.priority)) errors.push("Option priority must be finite");
    if (option?.effectTimeoutMs !== undefined && (!Number.isFinite(option.effectTimeoutMs) || option.effectTimeoutMs < 1 || option.effectTimeoutMs > 30000)) errors.push("Option effectTimeoutMs must be 1–30000");
  }
  for (const [field, fallback, min, max] of [["timeoutMs", 30000, 1, 300000], ["actionTimeoutMs", 5000, 1, 60000], ["cleanupTimeoutMs", 3000, 1, 30000], ["stallMs", 5000, 1, 300000], ["pollMs", 25, 0, 1000], ["effectTimeoutMs", 1000, 1, 30000]]) {
    try { number(spec?.[field], fallback, min, max, field); } catch (error) { errors.push(error.message); }
  }
  for (const [field, fallback, max] of [["maxSteps", 100, 10000], ["maxActions", 300, 100000], ["maxReplans", 20, 1000], ["maxTraceEntries", 1000, 10000]]) {
    const value = spec?.[field] ?? fallback;
    if (!Number.isSafeInteger(value) || value < 1 || value > max) errors.push(`Invalid ${field}`);
  }
  for (const field of ["maxDecisionCalls", "maxModelCalls"]) if (spec?.[field] !== undefined && (!Number.isSafeInteger(spec[field]) || spec[field] < 0 || spec[field] > 1000)) errors.push(`Invalid ${field}`);
  return errors;
}

export function createUnityGoalAdapter(options = {}) {
  return createUnityPlaytestAdapter(options);
}

export async function runGoalPlaytest(spec, adapter, options = {}) {
  const errors = validateGoalPlaytestSpec(spec); if (errors.length) throw new Error(errors.join("; "));
  spec = structuredClone(spec);
  for (const method of ["begin", "observe", "act", "cleanup"]) if (typeof adapter?.[method] !== "function") throw new Error(`Goal adapter requires ${method}`);
  const now = options.now || Date.now, sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const start = now(), deadline = start + (spec.timeoutMs ?? 30000), attempts = new Map(), failures = new Map();
  const report = { schemaVersion: "1.0.0", scenarioId: spec.scenarioId, mode: spec.mode, specHash: hash(spec),
    requirementIds: spec.requirementIds, acceptanceIds: spec.acceptanceIds, startedAt: new Date(start).toISOString(),
    outcome: "Inconclusive", failureClass: null, goalReached: false, runtimeVerified: false, playerInputVerified: false,
    regressionVerified: false, modelCalls: 0, decisionCalls: 0, steps: 0, actions: 0, replans: 0, trace: [], droppedTraceEntries: 0,
    setupMutations: [], measuredMutations: [], inputRoutes: [], cleanup: { attempted: false, status: "NotRun" }, provenance: null,
    limitations: ["Authored goal observation is not deterministic regression, player-input or game-quality certification.", "Observation roles and macro actions are game-authored; privileged facts must be disclosed.", "Default controller uses local legal options and priorities; no model/API is called."] };
  const record = (entry) => {
    if (report.trace.length >= (spec.maxTraceEntries ?? 1000)) { report.trace.shift(); report.droppedTraceEntries++; }
    report.trace.push({ atMs: now() - start, ...structuredClone(entry) });
  };
  const bounded = async (operation, label, cleanup = false) => {
    const duration = cleanup ? (spec.cleanupTimeoutMs ?? 3000) : Math.min(spec.actionTimeoutMs ?? 5000, deadline - now());
    if (duration <= 0) throw Object.assign(new Error(`Goal budget exhausted before ${label}`), { failureClass: "BudgetExceeded" });
    const controller = new AbortController(); let timer, abort;
    try {
      if (!cleanup && options.signal?.aborted) throw Object.assign(new Error("Goal controller cancelled"), { failureClass: "Cancelled" });
      return await Promise.race([
        Promise.resolve().then(() => operation({ signal: controller.signal, deadline, goalSpec: spec })),
        new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(Object.assign(new Error(`Goal operation timed out: ${label}`), { failureClass: "HarnessTimeout" })); }, duration); }),
        ...(!cleanup && options.signal ? [new Promise((_, reject) => { abort = () => { controller.abort(); reject(Object.assign(new Error("Goal controller cancelled"), { failureClass: "Cancelled" })); }; options.signal.addEventListener("abort", abort, { once: true }); })] : [])
      ]);
    } finally { clearTimeout(timer); if (abort) options.signal.removeEventListener("abort", abort); }
  };
  const observe = async () => {
    const state = await bounded((context) => adapter.observe(spec.observations, context), "observe");
    if (!state || typeof state !== "object" || Array.isArray(state) || spec.observations.some((entry) => !Object.hasOwn(state, entry.name) || state[entry.name] === undefined)) throw Object.assign(new Error("Goal observations are incomplete"), { failureClass: "HarnessFailure" });
    return structuredClone(state);
  };
  let lastStateHash, lastProgress = start;
  const terminal = (outcome, failureClass, reason) => { report.outcome = outcome; report.failureClass = failureClass; report.failureReason = reason; };
  try {
    report.provenance = await bounded((context) => adapter.begin({ ...spec, track: "RuntimeState" }, context), "begin");
    let state = await observe(); const initialState = state;
    while (true) {
      if (now() >= deadline) { terminal("Inconclusive", "BudgetExceeded", "Wall-clock goal budget exhausted"); break; }
      if (spec.failurePredicates?.length && all(spec.failurePredicates, state, state)) { terminal("Failed", "ProductFailure", "Authored product-failure predicates observed"); record({ type: "ProductFailure", state }); break; }
      if (all(spec.goal, initialState, state)) { report.goalReached = true; report.outcome = "Succeeded"; record({ type: "GoalReached", state }); break; }
      if (report.steps === options.plannedSteps) {
        report.outcome = "SequenceCompleted";
        record({ type: "SequenceCompleted", steps: report.steps });
        break;
      }
      const stateHash = hash(state);
      if (stateHash !== lastStateHash) { lastStateHash = stateHash; lastProgress = now(); }
      if (report.steps >= (spec.maxSteps ?? 100) || report.actions >= (spec.maxActions ?? 300) || report.replans >= (spec.maxReplans ?? 20)) { terminal("Inconclusive", "BudgetExceeded", "Step/action/replan budget exhausted"); break; }
      if (now() - lastProgress >= (spec.stallMs ?? 5000)) { terminal("Inconclusive", "Stalled", "No observable progress before stall budget"); break; }
      const legal = spec.options.filter((option) => all(option.when || [], state, state) && (attempts.get(option.id) || 0) < (option.maxAttempts ?? 3));
      // Optional adapter legality may narrow authored options, never invent executable actions.
      const actual = typeof adapter.legalOptions === "function" ? await bounded((context) => adapter.legalOptions(state, legal.map((entry) => ({ ...entry })), context), "legalOptions") : legal;
      if (!Array.isArray(actual) || actual.some((option) => !legal.some((candidate) => candidate.id === (typeof option === "string" ? option : option?.id)))) throw Object.assign(new Error("Adapter supplied an undeclared/illegal option"), { failureClass: "HarnessFailure" });
      const allowedIds = new Set(actual.map((option) => typeof option === "string" ? option : option.id));
      const available = legal.filter((option) => allowedIds.has(option.id)).sort((a, b) => (b.priority ?? 0) - (failures.get(b.id) || 0) * 100 - ((a.priority ?? 0) - (failures.get(a.id) || 0) * 100) || a.id.localeCompare(b.id));
      if (!available.length) { terminal("Inconclusive", "NoLegalOptions", "No authored executable option remains; not proof of a product defect"); record({ type: "NoLegalOptions", state }); break; }
      let chosen = available[0], chooser = "LocalPriority";
      if (typeof options.choose === "function" && (available.length > 1 || options.chooseSingleOption === true) && report.decisionCalls < (spec.maxDecisionCalls ?? 0)
        && (!options.decisionUsesModel || report.modelCalls < (spec.maxModelCalls ?? 0))) {
        report.decisionCalls++; if (options.decisionUsesModel) report.modelCalls++;
        const pick = await bounded((context) => options.choose({ state: structuredClone(state), options: available.map(({ id, label, effects }) => ({ id, label: label || id, effects })), recentTrace: report.trace.slice(-10) }, context), "choose");
        const id = typeof pick === "string" ? pick : pick?.id; chosen = available.find((option) => option.id === id);
        if (!chosen) throw Object.assign(new Error("Chooser returned an illegal option"), { failureClass: "HarnessFailure" });
        chooser = options.decisionUsesModel ? "HostModel" : "HostPolicy";
      }
      attempts.set(chosen.id, (attempts.get(chosen.id) || 0) + 1); report.steps++;
      record({ type: "Decision", optionId: chosen.id, chooser, legalOptions: available.map((option) => option.id), state });
      const before = state;
      for (const action of options.resolveActions?.(chosen) ?? chosen.actions) {
        if (report.actions >= (spec.maxActions ?? 300)) throw Object.assign(new Error("Action budget exhausted"), { failureClass: "BudgetExceeded" });
        report.actions++;
        const result = await bounded((context) => adapter.act(action, context), `act:${chosen.id}`);
        if (result?.accepted === false) throw Object.assign(new Error(`Action rejected: ${chosen.id}`), { failureClass: options.inputFailureClass ?? "HarnessFailure" });
        if (result?.route && !report.inputRoutes.includes(result.route)) report.inputRoutes.push(result.route);
        if (result?.mutatedState) report.measuredMutations.push({ optionId: chosen.id, action });
        record({ type: "Action", optionId: chosen.id, action, route: result?.route || "Unknown", accepted: result?.accepted === true, applicationStatus: "Unknown" });
      }
      const effectDeadline = Math.min(deadline, now() + (chosen.effectTimeoutMs ?? spec.effectTimeoutMs ?? 1000));
      let effect = false, polls = 0, input;
      do {
        state = await observe(); effect = all(chosen.effects, before, state); polls++;
        input = options.observeInput?.(chosen, before, state);
        if ((effect && (!input || input.applied)) || now() >= effectDeadline || polls >= 1000) break;
        await bounded(() => sleep(spec.pollMs ?? 25), "effectPoll");
      } while (true);
      record({ type: "Effect", optionId: chosen.id, observed: effect, before, after: state, ...(input && { input }) });
      if (!effect) { failures.set(chosen.id, (failures.get(chosen.id) || 0) + 1); report.replans++; record({ type: "Replan", failedOption: chosen.id, reason: "Expected effect not observed" }); }
    }
  } catch (error) {
    const failureClass = error.failureClass || "HarnessFailure";
    terminal(failureClass === "EnvironmentBlocked" ? "Blocked" : "Inconclusive", failureClass, error.message);
    record({ type: "Error", failureClass, message: error.message });
  } finally {
    report.cleanup.attempted = true;
    try { await bounded((context) => adapter.cleanup(context), "cleanup", true); report.cleanup.status = "Passed"; }
    catch (error) { report.cleanup.status = "Failed"; report.cleanup.error = error.message; terminal("Inconclusive", "CleanupFailure", error.message); }
    report.finishedAt = new Date(now()).toISOString(); report.elapsedMs = now() - start;
    report.attempts = Object.fromEntries(attempts); report.failedOptions = Object.fromEntries(failures);
  }
  return report;
}
