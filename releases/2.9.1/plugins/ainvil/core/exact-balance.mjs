import { finite, identifier, index, integer, object, requireThat, rows } from "./production-qa-shared.mjs";

const zero = [0n, 1n], one = [1n, 1n];
function fraction(n, d) {
  let a = n < 0n ? -n : n, b = d;
  while (b) [a, b] = [b, a % b];
  n /= a;
  d /= a;
  requireThat(d.toString(2).length <= 4096 && n.toString(2).length <= 4097, "Exact arithmetic budget exceeded");
  return [n, d];
}
const add = ([a, b], [c, d]) => fraction(a * d + c * b, b * d);
const multiply = ([a, b], [c, d]) => fraction(a * c, b * d);
const scalar = (n) => [BigInt(n), 1n];
const greater = ([a, b], [c, d]) => a * d > c * b;
const portable = ([n, d]) => ({ numerator: String(n), denominator: String(d) });
const accumulate = (map, key, value) => map.set(key, add(map.get(key) ?? zero, value));

function exactInteger(value, label) {
  if (typeof value === "string") {
    requireThat(value.length <= 513 && /^(?:0|-?[1-9]\d*)$/.test(value), `Invalid ${label}: expected canonical decimal integer`);
    return BigInt(value);
  }
  return BigInt(integer(value, label, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER));
}

function readStates(states, metrics) {
  const model = index(rows(states, "states", 1024, 1), "state");
  let edges = 0;
  for (const state of model.values()) {
    if (state.terminalScore !== undefined) {
      state.terminalScore = exactInteger(state.terminalScore, "terminal score");
      requireThat(state.actions === undefined, "Terminal states cannot have actions");
      continue;
    }
    const actions = index(rows(state.actions, "actions", 32, 1), "action");
    for (const action of actions.values()) {
      let total = 0;
      for (const edge of rows(action.outcomes, "outcomes", 256, 1)) {
        edges += 1;
        requireThat(edges <= 16000, "Transition table exceeded the edge budget");
        requireThat(model.has(edge?.to), "Transition points to an unknown state");
        total += integer(edge.weight, "outcome weight", 1, 1000000);
        for (const [name, value] of Object.entries(object(edge.rewards ?? {}, "edge rewards"))) {
          requireThat(metrics.has(name), `Undeclared reward metric: ${name}`);
          edge.rewards[name] = exactInteger(value, "integer reward");
        }
      }
      action.totalWeight = total;
    }
  }
  return model;
}

function terminal(score, objective) {
  return { mass: new Map([[score, one]]), metrics: new Map(), objective: scalar(objective(score)) };
}

function mix(action, previous, spend) {
  const mass = new Map(), metrics = new Map();
  let objective = zero;
  for (const edge of action.outcomes) {
    const result = previous.get(edge.to);
    spend(1 + result.mass.size + result.metrics.size);
    const probability = fraction(BigInt(edge.weight), BigInt(action.totalWeight));
    for (const [score, weight] of result.mass) accumulate(mass, score, multiply(probability, weight));
    for (const [name, amount] of result.metrics) accumulate(metrics, name, multiply(probability, amount));
    for (const [name, amount] of Object.entries(edge.rewards ?? {})) accumulate(metrics, name, multiply(probability, scalar(amount)));
    objective = add(objective, multiply(probability, result.objective));
  }
  return { mass, metrics, objective };
}

// The optional witness API never takes a callback or alters the public QA result.
export function exactBalance(input) {
  return computeBalance(input);
}

export function exactBalanceWithChoices(input) {
  const choices = [];
  return { ...computeBalance(input, choices), choices };
}

function computeBalance({ states, scenarios, horizon, horizonScore, rewardMetrics = [],
  policyKind = "fixed", policy, threshold, objective = "expected-terminal-score", maxOperations = 250000 } = {}, choices) {
  integer(horizon, "horizon", 0, 128);
  horizonScore = exactInteger(horizonScore, "score for nonterminal states at the horizon");
  integer(maxOperations, "operation budget", 1, 1000000);
  if (threshold !== undefined) {
    if (typeof threshold === "number") threshold = Math.ceil(finite(threshold, "threshold"));
    threshold = exactInteger(threshold, "threshold");
  }
  requireThat(objective === "expected-terminal-score" || objective === "probability-at-least" && threshold !== undefined,
    "Unknown objective or missing required threshold");
  const objectiveValue = objective === "expected-terminal-score" ? (score) => score : (score) => Number(score >= threshold);
  const metrics = new Set(rows(rewardMetrics, "reward metrics", 16).map((name) => identifier(name, "reward metric")));
  requireThat(metrics.size === rewardMetrics.length, "Duplicate reward metric");
  requireThat(["fixed", "full-information-upper-bound"].includes(policyKind), "Unsupported policy kind");
  if (policyKind === "fixed") object(policy, "fixed policy");
  const model = readStates(structuredClone(states), metrics);
  const starts = index(rows(scenarios, "scenarios", 32, 1), "scenario");
  for (const { start } of starts.values()) requireThat(model.has(start), "Scenario has an unknown start state");
  let operations = 0, previous = new Map();
  const spend = (amount) => {
    operations += amount;
    requireThat(operations <= maxOperations, "Exact transition budget exceeded; reduce the state space or use simulation");
  };
  const reachable = [new Set([...starts.values()].map(({ start }) => start))];
  const available = (state) => {
    if (policyKind !== "fixed") return state.actions;
    const action = state.actions.find(({ id }) => id === (Object.hasOwn(policy, state.id) ? policy[state.id] : undefined));
    requireThat(action, `Missing or invalid fixed action in state ${state.id}`);
    return [action];
  };
  for (let elapsed = 0; elapsed < horizon; elapsed += 1) {
    const next = new Set();
    for (const id of reachable[elapsed]) {
      const state = model.get(id);
      spend(1);
      if (state.terminalScore !== undefined) continue;
      for (const { outcomes } of available(state)) {
        spend(outcomes.length);
        for (const { to } of outcomes) next.add(to);
      }
    }
    reachable.push(next);
  }
  for (let elapsed = horizon; elapsed >= 0; elapsed -= 1) {
    const current = new Map();
    for (const id of reachable[elapsed]) {
      spend(1);
      const state = model.get(id);
      if (state.terminalScore !== undefined || elapsed === horizon) {
        current.set(id, terminal(state.terminalScore ?? horizonScore, objectiveValue));
        continue;
      }
      let best, selected;
      for (const action of available(state)) {
        const result = mix(action, previous, spend);
        if (!best || greater(result.objective, best.objective)) {
          best = result;
          selected = action.id;
        }
      }
      if (choices) choices.push({ id, elapsed, action: selected, objective: portable(best.objective) });
      current.set(id, best);
    }
    previous = current;
  }
  const summarize = (id, result) => {
    let expectation = zero, secondMoment = zero, probabilityAtLeast = zero;
    for (const [score, probability] of result.mass) {
      secondMoment = add(secondMoment, multiply(scalar(score * score), probability));
      expectation = add(expectation, multiply(scalar(score), probability));
      if (threshold !== undefined && score >= threshold) probabilityAtLeast = add(probabilityAtLeast, probability);
    }
    return { id, expectation: portable(expectation), objectiveValue: portable(result.objective),
      variance: portable(add(secondMoment, multiply(scalar(-1), multiply(expectation, expectation)))),
      ...(threshold !== undefined && { probabilityAtLeast: portable(probabilityAtLeast) }),
      distribution: [...result.mass].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        .map(([score, probability]) => ({
          score: score >= BigInt(Number.MIN_SAFE_INTEGER) && score <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(score) : String(score),
          probability: portable(probability)
        })),
      expectedRewards: Object.fromEntries([...metrics].map((key) => [key, portable(result.metrics.get(key) ?? zero)])) };
  };
  const results = [...starts.values()].map(({ id, start }) => summarize(id, previous.get(start)));
  const subtract = (left, right) => portable(add(left.map(BigInt), multiply(scalar(-1), right.map(BigInt))));
  const parts = ({ numerator, denominator }) => [numerator, denominator];
  const [baseline, ...others] = results;
  const expectationDifferences = others.map((result) => ({ id: result.id,
    difference: subtract(parts(result.expectation), parts(baseline.expectation)),
    ...(threshold !== undefined && { probabilityAtLeast: subtract(parts(result.probabilityAtLeast), parts(baseline.probabilityAtLeast)) }),
    expectedRewards: Object.fromEntries([...metrics].map((key) => [key,
      subtract(parts(result.expectedRewards[key]), parts(baseline.expectedRewards[key]))])) }));
  return { method: "exact-finite-horizon", policyKind, objective, operations,
    scenarios: results, baselineId: results[0].id, expectationDifferences,
    limitation: "Exact for the supplied transition table. Full information bounds the selected objective; other metrics describe the chosen policy." };
}
