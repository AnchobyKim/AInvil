// REQ-AINVIL21-ANALYSIS-001: deterministic, bounded models; never a universal game-quality verdict.
import { executionFingerprint } from "./execution-contract.mjs";
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const finite = (v, label) => { if (!Number.isFinite(v)) throw new Error(`${label} must be finite`); return v; };
const id = (v) => typeof v === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(v);
function integer(v, fallback, min, max, label) { v ??= fallback; if (!Number.isSafeInteger(v) || v < min || v > max) throw new Error(`${label} must be ${min}–${max}`); return v; }
function budgetOf(options = {}) {
  const maxOperations = integer(options.maxOperations, 500000, 1, 5000000, "maxOperations"), timeBudgetMs = integer(options.timeBudgetMs, 5000, 1, 60000, "timeBudgetMs");
  const now = options.now || Date.now, started = now(); let operations = 0;
  return { maxOperations, timeBudgetMs, get operations() { return operations; }, get elapsedMs() { return now() - started; }, tick(count = 1) {
    operations += count;
    if (operations > maxOperations || now() - started > timeBudgetMs) throw Object.assign(new Error("Analysis operation/time budget exhausted"), { code: "AnalysisBudgetExceeded" });
  } };
}
function random(seed) { let state = seed >>> 0; return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; }; }
const ops = {
  add: (a) => a.reduce((s, v) => s + v, 0), mul: (a) => a.reduce((s, v) => s * v, 1),
  sub: (a) => a[0] - a[1], div: (a) => { if (a[1] === 0) throw new Error("Division by zero"); return a[0] / a[1]; },
  pow: (a) => Math.pow(a[0], a[1]), min: (a) => Math.min(...a), max: (a) => Math.max(...a),
  clamp: (a) => { if (a[1] > a[2]) throw new Error("Inverted clamp range"); return Math.max(a[1], Math.min(a[2], a[0])); }, abs: (a) => Math.abs(a[0])
};
function evaluate(expr, context, budget, depth = 0) {
  budget.tick(); if (depth > 40) throw new Error("Analysis expression is too deep");
  if (typeof expr === "number") return finite(expr, "Expression number");
  if (!object(expr)) throw new Error("Use numeric literals or explicit expression AST; code strings are unsupported");
  if (own(expr, "ref")) {
    if (Object.keys(expr).length !== 1 || !/^(param|state|metric)\.[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(expr.ref)) throw new Error("Invalid model reference");
    const [kind, name] = expr.ref.split(".");
    if (kind === "metric") return context.metric(name, depth + 1);
    if (!own(context[kind], name)) throw new Error(`Unknown ${kind}: ${name}`);
    return finite(context[kind][name], expr.ref);
  }
  if (Object.keys(expr).some((key) => !["op", "args"].includes(key)) || !own(ops, expr.op) || !Array.isArray(expr.args) || expr.args.length < 1 || expr.args.length > 100) throw new Error("Unsupported analysis AST operator/arguments");
  const count = ["sub", "div", "pow"].includes(expr.op) ? 2 : expr.op === "clamp" ? 3 : expr.op === "abs" ? 1 : null;
  if (count !== null && expr.args.length !== count) throw new Error(`Wrong arity for ${expr.op}`);
  return finite(ops[expr.op](expr.args.map((arg) => evaluate(arg, context, budget, depth + 1))), expr.op);
}
function validateModel(model) {
  if (model?.schemaVersion !== "1.0.0" || !id(model.modelId) || !Array.isArray(model.assumptions) || !model.assumptions.length || model.assumptions.some((a) => typeof a !== "string" || !a.trim())) throw new Error("Model requires ID, version and explicit assumptions");
  if (!object(model.parameters) || Object.keys(model.parameters).length > 200 || !object(model.metrics) || !Object.keys(model.metrics).length || Object.keys(model.metrics).length > 200) throw new Error("Model parameters/metrics must be bounded maps");
  for (const [name, parameter] of Object.entries(model.parameters)) {
    if (!id(name) || !object(parameter) || typeof parameter.unit !== "string" || !parameter.unit) throw new Error("Parameters require stable IDs and explicit units");
    if (own(parameter, "value") === own(parameter, "distribution")) throw new Error("Specify either parameter value or distribution");
    if (own(parameter, "value")) finite(parameter.value, name);
    else {
      const d = parameter.distribution;
      if (!object(d) || !["uniform", "choice"].includes(d.kind)) throw new Error("Supported distributions: uniform, choice");
      if (d.kind === "uniform" && (!Number.isFinite(d.min) || !Number.isFinite(d.max) || d.min > d.max)) throw new Error("Invalid uniform bounds");
      if (d.kind === "choice" && (!Array.isArray(d.values) || !d.values.length || d.values.length > 1000 || d.values.some((v) => !Number.isFinite(v)))) throw new Error("Invalid numeric choices");
    }
    if (parameter.min !== undefined) finite(parameter.min, `${name}.min`);
    if (parameter.max !== undefined) finite(parameter.max, `${name}.max`);
    if ((parameter.min ?? -Infinity) > (parameter.max ?? Infinity)) throw new Error("Inverted parameter bounds");
  }
  for (const [name, value] of Object.entries(model.initialState || {})) { if (!id(name)) throw new Error("Invalid state ID"); finite(value, name); }
  if (!object(model.initialState || {}) || !object(model.updates || {}) || Object.keys(model.initialState || {}).length > 200) throw new Error("Invalid state/update maps");
  for (const name of Object.keys(model.updates || {})) if (!own(model.initialState || {}, name)) throw new Error(`Update target has no initial state: ${name}`);
  for (const name of Object.keys(model.metrics)) if (!id(name)) throw new Error("Invalid metric ID");
  if (!Array.isArray(model.constraints || []) || (model.constraints || []).length > 200) throw new Error("Invalid constraint list");
  for (const c of model.constraints || []) if (!own(model.metrics, c.metric) || !["gte", "lte", "equals", "between"].includes(c.operator) || !Number.isFinite(c.value) || c.operator === "between" && (!Number.isFinite(c.max) || c.max < c.value)) throw new Error("Invalid authored metric constraint");
}
function metricsAt(model, param, state, budget) {
  const values = Object.create(null), active = new Set();
  const context = { param, state, metric(name, depth) {
    if (!own(model.metrics, name)) throw new Error(`Unknown metric: ${name}`);
    if (own(values, name)) return values[name];
    if (active.has(name)) throw new Error(`Cyclic metric: ${name}`);
    active.add(name); const value = evaluate(model.metrics[name], context, budget, depth); active.delete(name); values[name] = value; return value;
  } };
  return { context, all: () => { for (const name of Object.keys(model.metrics)) context.metric(name, 0); return values; } };
}
export function reviewProductionDesign({ design = {}, sourceVersion = null } = {}) {
  const errors = [];
  const text = (value) => typeof value === "string" && value.trim().length > 0;
  if (!design || typeof design !== "object") throw new Error("Supply a production design");
  for (const key of ["experience", "genre", "contentStructure", "difficulty", "replayMotivation"])
    if (!text(design[key])) errors.push(`Missing design field: ${key}`);
  const nodes = Array.isArray(design.loop) ? design.loop : [];
  const nodesById = new Map();
  for (const step of nodes) {
    if (!text(step?.id) || nodesById.has(step.id)) {
      errors.push("Loop steps require unique IDs");
      continue;
    }
    nodesById.set(step.id, step);
    for (const key of ["playerAction", "decision", "systemEffect", "progression", "feedback", "next"])
      if (!text(step[key])) errors.push(`${step.id} is missing ${key}`);
    if (!/^REQ-[A-Za-z0-9-]+$/.test(step.requirementId) || !/^AC-[A-Za-z0-9-]+$/.test(step.acceptanceId))
      errors.push(`${step.id} needs a requirement and observable acceptance ID`);
  }
  if (!nodesById.has(design.entry)) errors.push("Entry must reference a loop step");
  const reached = new Set();
  let cursor = design.entry;
  while (nodesById.has(cursor) && !reached.has(cursor)) {
    reached.add(cursor);
    cursor = nodesById.get(cursor).next;
  }
  if (reached.size !== nodesById.size || cursor !== design.entry)
    errors.push("Follow the declared core loop from its entry through every step and back to the entry");

  const probes = [
    ["input", "Measure action-to-feedback time and the observed gameplay effect in representative encounters."],
    ["choices", "Observe which alternatives players notice, choose and repeat. Separate a valid route from an enjoyable route."],
    ["readability", "Review UI, sound, camera and animation feedback during play with a concealed rubric."]
  ];
  if (/rogue|로그라이/i.test(design.genre || "")) {
    if (!text(design.runReset) || !text(design.metaProgression)) errors.push("Roguelikes need explicit run reset and meta progression rules");
    probes.push(["run-variation", "Compare fixed seeds, loss/restart cost and reward choices that change the next run."]);
  }
  if (/\brpg\b|역할수행/i.test(design.genre || "")) {
    if (!text(design.buildTradeoffs)) errors.push("RPGs need explicit build tradeoffs");
    probes.push(["viable-builds", "Compare distinct builds on the same encounter set and track progression and save continuity."]);
  }
  return { status: errors.length ? "NeedsRevision" : "ReadyForPlaytestDesign", sourceVersion,
    errors, probes: Object.fromEntries(probes), gameplayQualityVerified: false };
}

// Relational analysis over matched outcomes supplied by a game-specific model or measured traces.
export function compareStrategyOutcomes({ strategies, scenarios, objectives, outcomes, sourceVersion = null } = {}) {
  if (!Array.isArray(strategies) || strategies.length < 2 || strategies.length > 16 ||
    strategies.some(item => !id(item?.id) || typeof item.role !== "string" || !item.role.trim() || item.role.length > 500) ||
    !Array.isArray(scenarios) || !scenarios.length || scenarios.length > 250 || scenarios.some(value => !id(value)) ||
    !Array.isArray(objectives) || !objectives.length || objectives.length > 12 ||
    objectives.some(item => !id(item?.id) || !["min", "max"].includes(item.direction)))
    throw new Error("Declare bounded strategies, matched scenarios and directional objectives.");
  const strategyIds = strategies.map(item => item.id), metrics = objectives.map(item => item.id);
  if ([strategyIds, scenarios, metrics].some(values => new Set(values).size !== values.length)
    || !Array.isArray(outcomes) || outcomes.length > strategies.length * scenarios.length)
    throw new Error("Strategy analysis requires unique IDs and at most one outcome per scenario/strategy.");
  const samples = new Map();
  for (const row of outcomes) {
    const key = row?.scenario + "/" + row?.strategy;
    if (!strategyIds.includes(row?.strategy) || !scenarios.includes(row.scenario) || samples.has(key)
      || !["Reached", "Unreachable", "Unknown"].includes(row.status)
      || row.status === "Reached" && (!object(row.metrics) || metrics.some(metric => !own(row.metrics, metric) || !Number.isFinite(row.metrics[metric]))))
      throw new Error("Each outcome needs a unique pair, status and finite declared metrics for a reached objective.");
    samples.set(key, row);
  }
  const comparisons = [];
  for (const [index, left] of strategyIds.entries()) for (const right of strategyIds.slice(index + 1)) {
    const result = { left, right, leftBetter: [], rightBetter: [], tradeoffs: [], ties: [], neitherReached: [], unknown: [] };
    for (const scenario of scenarios) {
      const a = samples.get(scenario + "/" + left), b = samples.get(scenario + "/" + right);
      if (!a || !b || a.status === "Unknown" || b.status === "Unknown") result.unknown.push(scenario);
      else if (a.status !== b.status) result[a.status === "Reached" ? "leftBetter" : "rightBetter"].push(scenario);
      else if (a.status === "Unreachable") result.neitherReached.push(scenario);
      else {
        const directions = objectives.map(({ id, direction }) =>
          Math.sign(a.metrics[id] - b.metrics[id]) * (direction === "max" ? 1 : -1));
        const better = directions.includes(1), worse = directions.includes(-1);
        result[better && worse ? "tradeoffs" : better ? "leftBetter" : worse ? "rightBetter" : "ties"].push(scenario);
      }
    }
    const comparable = !result.unknown.length && !result.tradeoffs.length;
    result.dominatesWithinDeclaredScope = comparable && result.leftBetter.length && !result.rightBetter.length ? left
      : comparable && result.rightBetter.length && !result.leftBetter.length ? right : null;
    comparisons.push(result);
  }
  return { sourceVersion, status: comparisons.some(result => result.unknown.length) ? "Incomplete" : "Compared",
    strategies, scenarios, objectives, comparisons, inputHash: executionFingerprint({ strategies, scenarios, objectives, outcomes }),
    runtimeVerified: false, qualityVerdict: "NotAssessed",
    limitations: ["A reached objective ranks above an unreachable one. Other preferences belong in the supplied scenarios and objectives.",
      "Dominance is relative to the supplied outcomes and metrics. A sampled or incomplete search cannot establish impossibility."] };
}

export function analyzeStrategyFrontiers({ strategies, scenarios, objectives, trials, model, sourceVersion = null } = {}) {
  compareStrategyOutcomes({ strategies, scenarios, objectives, outcomes: [] });
  if (!["FiniteTransitions", "SeededRuntimeRules", "StochasticModel"].includes(model?.kind)
    || typeof model.witness !== "string" || !model.witness.trim() || model.witness.length > 500
    || !Array.isArray(trials) || trials.length > 10000)
    throw new Error("Supply a declared model witness and at most 10,000 trials.");
  const strategyIds = new Set(strategies.map(strategy => strategy.id));
  const scenarioIds = new Set(scenarios);
  const groups = new Map();
  for (const row of trials) {
    if (!strategyIds.has(row?.strategy) || !scenarioIds.has(row?.scenario) || !id(row.id)
      || !["Reached", "Failed", "Capped"].includes(row.status)
      || objectives.some(({ id }) => !own(row.metrics || {}, id) || !Number.isFinite(row.metrics[id])))
      throw new Error("Each trial needs a known group, ID, outcome and finite metrics.");
    const key = row.scenario + "/" + row.strategy;
    if (!groups.has(key)) groups.set(key, new Map());
    const group = groups.get(key);
    if (group.has(row.id) || group.size >= 100) throw new Error("Trial IDs must be unique within groups of at most 100.");
    group.set(row.id, row);
  }
  const dominates = (a, b) => {
    const deltas = objectives.map(({ id, direction }) => Math.sign(a.metrics[id] - b.metrics[id]) * (direction === "max" ? 1 : -1));
    return deltas.includes(1) && !deltas.includes(-1);
  };
  const summaries = scenarios.flatMap(scenario => strategies.map(({ id: strategy }) => {
    const rows = [...(groups.get(scenario + "/" + strategy)?.values() || [])];
    const reached = rows.filter(row => row.status === "Reached");
    const counts = { reached: reached.length, failed: rows.filter(row => row.status === "Failed").length,
      capped: rows.filter(row => row.status === "Capped").length };
    return { scenario, strategy, counts, observedFrontier: reached.filter(row => !reached.some(other => dominates(other, row))),
      observedRanges: Object.fromEntries(objectives.map(({ id }) => {
        const values = rows.map(row => row.metrics[id]);
        return [id, values.length ? [Math.min(...values), Math.max(...values)] : null];
      })) };
  }));
  const acrossStrategies = scenarios.map(scenario => {
    const samples = summaries.filter(summary => summary.scenario === scenario);
    const winners = samples.flatMap(summary => summary.observedFrontier.map(row => ({ ...row, strategy: summary.strategy })));
    const frontier = winners.filter(row => !winners.some(other => other.strategy !== row.strategy && dominates(other, row)));
    const present = new Set(frontier.map(row => row.strategy));
    const covered = samples.every(item => item.counts.reached + item.counts.failed + item.counts.capped > 0);
    const relation = !covered ? "IncompleteCoverage" : !present.size ? "NoReachedTrial"
      : present.size > 1 ? "ObservedTradeoff" : "SingleStrategyOnSampledFrontier";
    return { scenario, frontier: frontier.map(({ id, strategy, metrics }) => ({ id, strategy, metrics })), covered, relation,
      strategies: samples.map(summary => ({ id: summary.strategy, counts: summary.counts,
        observedFrontier: present.has(summary.strategy), observedTradeoff: covered && present.size > 1 && present.has(summary.strategy) })) };
  });
  const preferredAnalysis = { FiniteTransitions: "BoundedReachability", SeededRuntimeRules: "MatchedSeedSweep", StochasticModel: "RepeatedSimulation" }[model.kind];
  return { sourceVersion, model: { kind: model.kind, witness: model.witness }, preferredAnalysis, summaries, acrossStrategies,
    sampleInterpretation: model.kind === "FiniteTransitions" ? "ObservedRoutes" : "SeededSamplesWithoutPopulationInference",
    inputHash: executionFingerprint({ strategies, scenarios, objectives, trials, model }),
    limitations: ["Frontiers summarize supplied trials. Failed or capped routes do not establish that a winning route is impossible.",
      "The declared adapter and trial source require independent state-transition parity checks."], runtimeVerified: false };
}

// Freeze a bounded lattice for either the declarative simulator or a game-owned adapter.
export function planDesignCandidateSearch(options = {}) {
  const { ranges, baseline, intent, developmentSeeds, evaluationSeeds } = options;
  if (!object(ranges) || !object(baseline) || !Object.keys(ranges).length || Object.keys(ranges).length > 8
    || Object.keys(ranges).length !== Object.keys(baseline).length || typeof intent !== "string" || !intent.trim() || intent.length > 500)
    throw new Error("Declare adjustable ranges, matching baseline and design intent.");
  if (![developmentSeeds, evaluationSeeds].every(set => Array.isArray(set) && set.length && set.length <= 64
    && set.every(seed => Number.isSafeInteger(seed) && seed >= 0 && seed <= 0xffffffff) && new Set(set).size === set.length)
    || developmentSeeds.some(seed => evaluationSeeds.includes(seed))) throw new Error("Supply disjoint bounded development and evaluation seeds.");
  const maxCandidates = integer(options.maxCandidates, 24, 1, 125, "maxCandidates");
  const axes = Object.fromEntries(Object.entries(ranges).map(([name, range]) => {
    if (!id(name) || !own(baseline, name) || !Number.isFinite(baseline[name]) || !object(range) ||
      ![range.min, range.max, range.step].every(Number.isFinite) || range.min > range.max || range.step <= 0
      || baseline[name] < range.min || baseline[name] > range.max) throw new Error("Invalid candidate range: " + name);
    const steps = Math.floor((range.max - range.min) / range.step + 1e-10);
    if (!Number.isSafeInteger(steps) || steps > maxCandidates) throw new Error("Range exceeds candidate budget.");
    const ordered = Array.from({ length: steps + 1 }, (_, i) => Math.min(range.max, Number((range.min + i * range.step).toPrecision(14))));
    const axis = [...new Set([baseline[name], ...ordered])];
    return [name, axis];
  }));
  if (Object.values(axes).reduce((count, values) => count * values.length, 1) > maxCandidates)
    throw new Error("Candidate lattice exceeds budget. Coarsen the ranges or split axes.");
  const candidateParameters = Object.entries(axes).reduce((sets, [name, values]) =>
    sets.flatMap(current => values.map(value => ({ ...current, [name]: value }))), [{}]);
  const plan = { sourceVersion: options.sourceVersion ?? null, intent, baseline, axes, candidateParameters, developmentSeeds, evaluationSeeds };
  return { ...plan, planFingerprint: executionFingerprint(plan), qualityVerdict: "NotAssessed" };
}

export function searchDesignCandidates(options = {}) {
  const plan = planDesignCandidateSearch(options);
  if (!options.model) return { ...plan, status: "ReadyForOwnedAdapter", runtimeVerified: false };
  const targets = options.targets;
  if (!Array.isArray(targets) || !targets.length || targets.length > 8 || targets.some(target =>
    !own(options.model.metrics || {}, target?.metric) || !["min", "max"].includes(target.direction) || !Number.isFinite(target.bound)))
    throw new Error("Declare measurable model targets and directional bounds.");
  const samples = integer(options.samples, 1, 1, 50, "search samples");
  const phases = [];
  const totalBudget = budgetOf(options.budget);
  for (const [phase, seeds] of [["Development", plan.developmentSeeds], ["Evaluation", plan.evaluationSeeds]]) {
    for (const seed of seeds) {
      try { totalBudget.tick(); }
      catch (error) {
        if (error.code !== "AnalysisBudgetExceeded") throw error;
        return { ...plan, phases, status: "BudgetExceeded", runtimeVerified: false };
      }
      const sweep = runParameterSweep({ ...options, parameters: plan.axes, samples, seed, maxScenarios: plan.candidateParameters.length,
        maxTotalOperations: Math.max(1, totalBudget.maxOperations - totalBudget.operations), maxTotalTimeMs: Math.max(1, totalBudget.timeBudgetMs - totalBudget.elapsedMs) });
      try { totalBudget.tick(sweep.operations); }
      catch (error) { if (error.code !== "AnalysisBudgetExceeded") throw error; }
      const variants = sweep.reports.map(({ parameterOverrides, report }) => ({
        parameterOverrides, status: report.status, rejected: report.constraintViolationSamples,
        metrics: Object.fromEntries(targets.map(({ metric }) => [metric, report.summary[metric]?.mean ?? null])),
        targetsMet: report.status === "Completed" && report.constraintViolationSamples === 0 &&
          targets.every(({ metric, direction, bound }) => {
            const mean = report.summary[metric].mean;
            return Number.isFinite(mean) && (direction === "max" ? mean >= bound : mean <= bound);
          })
      }));
      phases.push({ phase, seed, status: sweep.status, variants });
    }
  }
  const eligible = plan.candidateParameters.filter(candidate => phases.every(result => result.variants.find(variant =>
    executionFingerprint(variant.parameterOverrides) === executionFingerprint(candidate))?.targetsMet));
  return { ...plan, phases, eligible, status: phases.every(result => result.status === "Completed") ? "Completed" : "Incomplete",
    runtimeVerified: false };
}

// Binary terminal outcomes are paired within the same scenario, never pooled as independent samples.
function compareFactorEvidence({ factors, rows } = {}, scenarios) {
  if (!Array.isArray(factors) || factors.length < 2 || factors.length > 4 ||
    factors.some(factor => !id(factor)) || new Set(factors).size !== factors.length ||
    !Array.isArray(rows) || !rows.length || rows.length > 1600)
    throw new Error("Supply 2–4 distinct factors and a bounded matrix of terminal outcomes.");
  const paired = new Map(scenarios.map(scenario => [scenario, new Map()]));
  for (const row of rows) {
    if (!paired.has(row?.scenario) || !object(row.levels) || Object.keys(row.levels).length !== factors.length ||
      factors.some(factor => !own(row.levels, factor) || ![0, 1].includes(row.levels[factor])) ||
      !["Reached", "Failed", "Capped"].includes(row.outcome))
      throw new Error("Factor rows require a scenario, binary levels and a terminal outcome or Capped.");
    const levels = factors.map(factor => row.levels[factor]).join("");
    const scenario = paired.get(row.scenario);
    if (scenario.has(levels)) throw new Error("A scenario must have at most one outcome per factor condition.");
    scenario.set(levels, row.outcome);
  }
  const assembly = Array.from({ length: 2 ** factors.length }, (_, index) =>
    index.toString(2).padStart(factors.length, "0"));
  const comparisons = factors.map((factor, index) => {
    const strata = assembly.filter(levels => levels[index] === "0").map(control => {
      const intervention = control.slice(0, index) + "1" + control.slice(index + 1);
      const pairs = { rescued: [], regressed: [], unchanged: [], inconclusive: [] };
      for (const [scenarioId, outcomes] of paired) {
        const before = outcomes.get(control), after = outcomes.get(intervention);
        const group = !before || !after || before === "Capped" || after === "Capped" ? "inconclusive"
          : before === after ? "unchanged" : after === "Reached" ? "rescued" : "regressed";
        pairs[group].push(scenarioId);
      }
      const heldLevels = Object.fromEntries(factors.flatMap((name, pos) => pos === index ? [] : [[name, Number(control[pos])]]));
      return { heldLevels, ...pairs };
    });
    const netChanges = strata.map(stratum => stratum.rescued.length - stratum.regressed.length);
    const incomplete = strata.some(stratum => stratum.inconclusive.length > 0);
    const heterogeneous = new Set(netChanges).size > 1;
    return { factor, strata, netChanges, conclusion: incomplete ? "IncompletePairs"
      : heterogeneous ? "ConditionalContrast" : netChanges[0] > 0 ? "ConsistentGain"
        : netChanges[0] < 0 ? "ConsistentLoss" : strata.some(stratum => stratum.rescued.length) ? "OffsettingOutcomes" : "NoNetChange" };
  });
  return { scenarioCount: paired.size, comparisons, evidenceKind: "CallerSuppliedMatchedTerminalOutcomes",
    nextTask: { problemType: "mechanism-bottleneck", productionStage: "design", observedCapabilities: ["matched-outcomes"] },
    limitations: ["A net contrast can hide offsetting outcomes. A difference across strata is a lead for interaction analysis.",
      "Scenario identity and intervention isolation must be checked against the source rules. Reachability is not a player success rate."] };
}

export function compareMechanismAlternatives({ intent, mechanisms, variants, factorEvidence, ...trialContract } = {}) {
  const text = value => typeof value === "string" && value.trim() && value.length <= 500;
  if (!text(intent) || !Array.isArray(mechanisms) || !mechanisms.length || mechanisms.length > 12
    || new Set(mechanisms.map(entry => entry?.id)).size !== mechanisms.length
    || mechanisms.some(entry => !id(entry?.id) || !["choice", "purpose", "cost", "reward"].every(key => text(entry[key]))
      || !Array.isArray(entry.interactsWith) || entry.interactsWith.length > 12
      || entry.interactsWith.some(other => other === entry.id || !mechanisms.some(item => item.id === other))))
    throw new Error("Define choices, their costs and rewards, and links between known mechanisms.");
  if (!Array.isArray(variants) || variants.length < 2 || variants.length > 8 || variants[0]?.kind !== "Baseline"
    || new Set(variants.map(entry => entry?.id)).size !== variants.length || variants.some(entry => !id(entry?.id)
      || !["Baseline", "Parameter", "ActionCondition", "RewardCondition", "ResourceUse", "Interaction", "NewChoice", "RemovedRule"].includes(entry.kind)
      || !["scope", "expectedEffect", "sideEffect", "verification", "applicationCost"].every(key => text(entry[key]))
      || !Array.isArray(entry.affects) || !entry.affects.length || entry.affects.some(name => !mechanisms.some(item => item.id === name))))
    throw new Error("Declare a baseline and bounded, testable mechanism alternatives.");
  const comparisons = variants.map(entry => {
    const { trials, ...proposal } = entry;
    const analysis = analyzeStrategyFrontiers({ ...trialContract, trials });
    return { ...proposal, analysis };
  });
  return { intent, mechanisms, comparisons, ...(factorEvidence === undefined ? {}
    : { factorDiagnosis: compareFactorEvidence(factorEvidence, trialContract.scenarios) }),
    evidenceTrack: trialContract.model?.kind, runtimeVerified: false,
    qualityVerdict: "NotAssessed", adoptionDecision: "RequiresSeparateReview" };
}

export function runDesignSimulation(options = {}) {
  const { model } = options; validateModel(model);
  const samples = integer(options.samples, 1, 1, 10000, "samples"), steps = integer(options.steps, 1, 0, 10000, "steps"), seed = integer(options.seed, 1, 0, 0xffffffff, "seed");
  const budget = budgetOf(options.budget), rng = random(seed), runs = [], failures = [], overrides = options.parameterOverrides || {};
  if (!object(overrides) || Object.keys(overrides).some((name) => !own(model.parameters, name))) throw new Error("Unknown parameter override");
  for (const value of Object.values(overrides)) finite(value, "Parameter override");
  let status = "Completed";
  for (let sample = 0; sample < samples; sample++) {
    try {
      budget.tick(); const param = Object.create(null);
      for (const [name, p] of Object.entries(model.parameters)) {
        const d = p.distribution;
        const mix = d?.kind === "uniform" && !own(overrides, name) ? rng() : 0;
        const value = finite(own(overrides, name) ? overrides[name] : own(p, "value") ? p.value : d.kind === "uniform" ? (1 - mix) * d.min + mix * d.max : d.values[Math.floor(rng() * d.values.length)], name);
        if (value < (p.min ?? -Infinity) || value > (p.max ?? Infinity)) throw new Error(`Parameter outside authored bounds: ${name}`);
        param[name] = value;
      }
      let state = { ...(model.initialState || {}) };
      for (let step = 0; step < steps; step++) {
        budget.tick(); const { context } = metricsAt(model, param, state, budget), next = { ...state };
        for (const [name, expression] of Object.entries(model.updates || {})) next[name] = evaluate(expression, context, budget);
        state = next; // simultaneous updates read the previous step only.
      }
      const metrics = metricsAt(model, param, state, budget).all();
      const violations = (model.constraints || []).filter((c) => c.operator === "gte" ? metrics[c.metric] < c.value : c.operator === "lte" ? metrics[c.metric] > c.value : c.operator === "equals" ? metrics[c.metric] !== c.value : metrics[c.metric] < c.value || metrics[c.metric] > c.max);
      runs.push({ sample, parameters: param, state, metrics, violations });
    } catch (e) {
      if (e.code === "AnalysisBudgetExceeded") { status = "BudgetExceeded"; break; }
      failures.push({ sample, reason: e.message });
    }
  }
  const summary = Object.fromEntries(Object.keys(model.metrics).map((name) => {
    const values = runs.map((r) => r.metrics[name]).sort((a, b) => a - b);
    return [name, { count: values.length, min: values[0] ?? null, max: values.at(-1) ?? null,
      mean: values.length ? values.reduce((mean, v, i) => mean * (i / (i + 1)) + v / (i + 1), 0) : null,
      median: values.length ? values[Math.floor((values.length - 1) / 2)] : null,
      p95: values.length ? values[Math.ceil(values.length * .95) - 1] : null }];
  }));
  return { schemaVersion: "1.0.0", modelId: model.modelId, modelHash: executionFingerprint(model), sourceVersion: options.sourceVersion ?? null,
    status: status === "Completed" && failures.length ? "CompletedWithModelErrors" : status, seed, randomAlgorithm: "LCG32", plannedSamples: samples, completedSamples: runs.length, failedSamples: failures.length,
    pendingSamples: samples - runs.length - failures.length, steps, runs, failures, summary,
    constraintViolationSamples: runs.filter((r) => r.violations.length).length,
    assumptions: [...model.assumptions], budget: { maxOperations: budget.maxOperations, operations: budget.operations, timeBudgetMs: budget.timeBudgetMs },
    runtimeVerified: false, qualityVerdict: "NotAssessed", limitations: ["Results follow authored assumptions, not observed gameplay", "Units are declared metadata; no dimensional inference or universal balance target", "Seeded sampling is reproducible when a run completes within its budgets; partial samples are disclosed"] };
}
export function runParameterSweep(options = {}) {
  validateModel(options.model);
  const sweep = options.parameters;
  if (!object(sweep) || !Object.keys(sweep).length || Object.keys(sweep).length > 10) throw new Error("Supply 1–10 sweep parameter axes");
  const maxScenarios = integer(options.maxScenarios, 100, 1, 1000, "maxScenarios");
  let combinations = [{}];
  for (const [name, values] of Object.entries(sweep)) {
    if (!own(options.model.parameters, name) || !Array.isArray(values) || !values.length || values.some((v) => !Number.isFinite(v))) throw new Error("Invalid sweep axis");
    if (combinations.length * values.length > maxScenarios) throw new Error("Parameter sweep exceeds scenario budget; split axes");
    combinations = combinations.flatMap((entry) => values.map((value) => ({ ...entry, [name]: value })));
  }
  const maxTotalOperations = integer(options.maxTotalOperations, 1000000, 1, 5000000, "maxTotalOperations");
  const maxTotalTimeMs = integer(options.maxTotalTimeMs, 5000, 1, 60000, "maxTotalTimeMs"), started = Date.now();
  const reports = []; let operations = 0;
  for (const parameterOverrides of combinations) {
    if (operations >= maxTotalOperations || Date.now() - started >= maxTotalTimeMs) break;
    const report = runDesignSimulation({ ...options, parameterOverrides, budget: { ...options.budget, timeBudgetMs: Math.min(options.budget?.timeBudgetMs ?? 5000, Math.max(1, maxTotalTimeMs - (Date.now() - started))), maxOperations: Math.min(options.budget?.maxOperations ?? 500000, maxTotalOperations - operations) } });
    operations += report.budget.operations; reports.push({ parameterOverrides, report });
    if (report.status === "BudgetExceeded") break;
  }
  return { schemaVersion: "1.0.0", status: reports.length === combinations.length && reports.every((r) => r.report.status !== "BudgetExceeded") ? reports.some((r) => r.report.failedSamples) ? "CompletedWithModelErrors" : "Completed" : "BudgetExceeded",
    modelHash: executionFingerprint(options.model), plannedScenarios: combinations.length, completedScenarios: reports.length, operations, reports,
    qualityVerdict: "NotAssessed", limitations: ["Sensitivity table only; no automatic choice of a correct or most fun parameter set", "Every variant uses the same seed/steps and explicit parameter overrides"] };
}
export function analyzeLevelReachability({ graph, abilities = [], sourceVersion = null, budget: limits = {} } = {}) {
  if (graph?.schemaVersion !== "1.0.0" || !Array.isArray(graph.nodes) || !graph.nodes.length || graph.nodes.length > 5000 || !Array.isArray(graph.edges) || graph.edges.length > 50000) throw new Error("A bounded explicit level graph is required");
  if (!Array.isArray(abilities) || abilities.some((a) => typeof a !== "string" || !a)) throw new Error("Abilities must be explicit string IDs");
  const nodes = new Map(); for (const node of graph.nodes) { if (!id(node?.id) || nodes.has(node.id)) throw new Error("Duplicate/invalid level node ID"); nodes.set(node.id, node); }
  if (!nodes.has(graph.start)) throw new Error("Level start is missing");
  const budget = budgetOf(limits), inventory = new Set(abilities), blockedEdges = [], outgoing = new Map();
  for (const edge of graph.edges) {
    if (!nodes.has(edge?.from) || !nodes.has(edge?.to) || !Number.isFinite(edge.cost ?? 1) || (edge.cost ?? 1) < 0) throw new Error("Invalid level edge or negative cost");
    if (Object.keys(edge).some((key) => !["id", "from", "to", "cost", "requires"].includes(key))) throw new Error("Unsupported dynamic/consumable edge model; use a declared adapter");
    if (!Array.isArray(edge.requires || []) || (edge.requires || []).some((a) => typeof a !== "string" || !a)) throw new Error("Invalid ability gate");
    if ((edge.requires || []).some((ability) => !inventory.has(ability))) { blockedEdges.push(edge); continue; }
    if (!outgoing.has(edge.from)) outgoing.set(edge.from, []); outgoing.get(edge.from).push(edge);
  }
  const distances = new Map([[graph.start, 0]]), previous = new Map(), visited = new Set(); let status = "Completed";
  try {
    while (true) {
      let next = null, cost = Infinity;
      for (const [node, value] of distances) { budget.tick(); if (!visited.has(node) && value < cost) { next = node; cost = value; } }
      if (next === null) break;
      visited.add(next);
      for (const edge of outgoing.get(next) || []) {
        budget.tick(); const candidate = finite(cost + (edge.cost ?? 1), "Path cost");
        if (candidate < (distances.get(edge.to) ?? Infinity)) { distances.set(edge.to, candidate); previous.set(edge.to, next); }
      }
    }
  } catch (e) { if (e.code !== "AnalysisBudgetExceeded") throw e; status = "BudgetExceeded"; }
  const paths = Object.fromEntries([...visited].map((target) => {
    const route = [target]; let node = target; while (previous.has(node)) { node = previous.get(node); route.unshift(node); }
    return [target, { cost: distances.get(target), route }];
  }));
  return { schemaVersion: "1.0.0", graphHash: executionFingerprint(graph), sourceVersion, status, abilities: [...inventory], reachable: [...visited],
    unreachable: status === "Completed" ? [...nodes.keys()].filter((node) => !visited.has(node)) : [], unexplored: status === "Completed" ? [] : [...nodes.keys()].filter((node) => !visited.has(node)),
    paths, blockedEdges, operations: budget.operations, runtimeVerified: false,
    limitations: ["Static authored graph only; no collision/physics, consumed keys, dynamic unlocks, timing or multiplayer simulation", "Unreachable is a model result, not a gameplay defect without design intent"] };
}
