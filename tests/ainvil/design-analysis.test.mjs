import test from "node:test";
import assert from "node:assert/strict";
import { runDesignSimulation, runParameterSweep, analyzeLevelReachability, compareStrategyOutcomes } from "../../releases/2.9.1/plugins/ainvil/core/design-analysis.mjs";
const model = () => ({ schemaVersion: "1.0.0", modelId: "generic-stock", assumptions: ["A discrete authored model; no runtime inference"],
  parameters: { rate: { value: 2, unit: "items/step", min: 0, max: 10 } }, initialState: { stock: 1 },
  updates: { stock: { op: "add", args: [{ ref: "state.stock" }, { ref: "param.rate" }] } },
  metrics: { total: { ref: "state.stock" } }, constraints: [{ metric: "total", operator: "lte", value: 5 }] });
test("strategy comparison retains opposite risk tradeoffs and incomplete matched scenarios", () => {
  const strategies = [{ id: "steady", role: "survive" }, { id: "burst", role: "fast clear" }];
  const objectives = [{ id: "turns", direction: "min" }, { id: "health", direction: "max" }];
  const sample = (scenario, strategy, turns, health) => ({ scenario, strategy, status: "Reached", metrics: { turns, health } });
  const outcomes = [
    sample("A", "steady", 8, 5), sample("A", "burst", 5, 3),
    sample("B", "steady", 8, 5), { scenario: "B", strategy: "burst", status: "Unreachable" },
    sample("C", "steady", 8, 5)
  ];
  const result = compareStrategyOutcomes({ strategies, objectives, outcomes, scenarios: ["A", "B", "C"] });
  assert.equal(result.status, "Incomplete");
  assert.deepEqual(result.comparisons[0].tradeoffs, ["A"]);
  assert.deepEqual(result.comparisons[0].leftBetter, ["B"]);
  assert.deepEqual(result.comparisons[0].unknown, ["C"]);
  assert.equal(result.comparisons[0].dominatesWithinDeclaredScope, null);
});
test("simultaneous updates, authored constraints and seeded distributions stay reproducible", () => {
  const m = model(); m.initialState.previous = 0; m.updates.previous = { ref: "state.stock" };
  const r = runDesignSimulation({ model: m, steps: 3 });
  assert.equal(r.runs[0].state.stock, 7); assert.equal(r.runs[0].state.previous, 5);
  assert.equal(r.runs[0].violations.length, 1); assert.equal(r.runtimeVerified, false);
  m.parameters.rate = { distribution: { kind: "uniform", min: 1, max: 3 }, unit: "items/step" };
  assert.deepEqual(runDesignSimulation({ model: m, samples: 20, seed: 4 }), runDesignSimulation({ model: m, samples: 20, seed: 4 }));
  assert.notDeepEqual(runDesignSimulation({ model: m, samples: 20, seed: 5 }).runs, runDesignSimulation({ model: m, samples: 20, seed: 4 }).runs);
});
test("arbitrary code, cyclic metrics and invalid arithmetic never produce successful samples", () => {
  const m = model(); m.metrics.total = "process.exit()";
  assert.equal(runDesignSimulation({ model: m }).status, "CompletedWithModelErrors");
  m.metrics.total = { ref: "metric.total" };
  assert.match(runDesignSimulation({ model: m }).failures[0].reason, /Cyclic/);
  m.metrics.total = { op: "div", args: [1, 0] };
  assert.match(runDesignSimulation({ model: m }).failures[0].reason, /zero/);
  assert.throws(() => runDesignSimulation({ model: model(), parameterOverrides: { invented: 1 } }), /Unknown/);
});
test("operation budget returns partial work and no implicit zero measurements", () => {
  const r = runDesignSimulation({ model: model(), samples: 100, budget: { maxOperations: 1 } });
  assert.equal(r.status, "BudgetExceeded"); assert.equal(r.summary.total.mean, null); assert.ok(r.pendingSamples > 0);
  const m = model(); m.metrics.total = Number.MAX_VALUE;
  assert.ok(Number.isFinite(runDesignSimulation({ model: m, samples: 2 }).summary.total.mean));
});
test("sensitivity comparisons share seed and enforce aggregate bounds", () => {
  const r = runParameterSweep({ model: model(), parameters: { rate: [1, 2, 3] }, steps: 2 });
  assert.equal(r.completedScenarios, 3); assert.deepEqual(r.reports.map((x) => x.report.runs[0].metrics.total), [3, 5, 7]);
  assert.throws(() => runParameterSweep({ model: model(), parameters: { rate: [1, 2, 3] }, maxScenarios: 2 }), /budget/);
  assert.equal(runParameterSweep({ model: model(), parameters: { rate: [1, 2, 3] }, maxTotalOperations: 1 }).status, "BudgetExceeded");
});
const graph = () => ({ schemaVersion: "1.0.0", start: "a", nodes: ["a", "b", "c", "d"].map((id) => ({ id })), edges: [{ from: "a", to: "b", cost: 4 }, { from: "a", to: "c", cost: 1 }, { from: "c", to: "b", cost: 1 }, { from: "b", to: "d", requires: ["key"] }] });
test("static weighted reachability handles directed ability gates and unfinished searches", () => {
  const r = analyzeLevelReachability({ graph: graph() });
  assert.deepEqual(r.paths.b.route, ["a", "c", "b"]); assert.equal(r.paths.b.cost, 2); assert.deepEqual(r.unreachable, ["d"]);
  assert.equal(analyzeLevelReachability({ graph: graph(), abilities: ["key"] }).unreachable.length, 0);
  const partial = analyzeLevelReachability({ graph: graph(), budget: { maxOperations: 1 } });
  assert.equal(partial.status, "BudgetExceeded"); assert.deepEqual(partial.unreachable, []); assert.ok(partial.unexplored.length);
  const dynamic = graph(); dynamic.edges[0].consumes = "key";
  assert.throws(() => analyzeLevelReachability({ graph: dynamic }), /Unsupported/);
  const overflow = graph(); overflow.edges = [{ from: "a", to: "b", cost: Number.MAX_VALUE }, { from: "b", to: "c", cost: Number.MAX_VALUE }];
  assert.throws(() => analyzeLevelReachability({ graph: overflow }), /finite/);
});
