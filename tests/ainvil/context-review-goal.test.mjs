import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { planTaskContext } from "../../releases/2.9.1/plugins/ainvil/core/context-planner.mjs";
import { selectReviewModules, createReviewRun, updateReviewFinding, readReviewRun } from "../../releases/2.9.1/plugins/ainvil/core/review-modules.mjs";
import { runGoalPlaytest, validateGoalPlaytestSpec } from "../../releases/2.9.1/plugins/ainvil/core/goal-playtest.mjs";
import { initializeProjectWorkspace } from "../../releases/2.9.1/plugins/ainvil/core/workspace-isolation.mjs";

test("mandatory context is atomic under budget pressure; missing content and conflicting declarations remain explicit", async () => {
  const over = await planTaskContext({ requiredContext: [{ ref: "gdd", content: "x".repeat(500) }], budget: { maxChars: 128 } });
  assert.equal(over.status, "NeedsContextSplit"); assert.equal(over.context.required.length, 0); assert.equal(over.nextAction.type, "SplitTask");
  const missing = await planTaskContext({ requiredRefs: ["gdd"] }); assert.equal(missing.status, "MissingCriticalContext");
  await assert.rejects(planTaskContext({ requiredContext: [{ ref: "gdd", content: "a" }, { ref: "gdd", content: "b" }] }), /Conflicting/);
});

test("input context prioritizes relevant current sources and reports excluded/stale candidates", async () => {
  const result = await planTaskContext({ task: { requiresInput: true, requirementIds: ["REQ-input"] },
    candidates: [{ ref: "economy", content: "Prices" }, { ref: "input/focus", content: "Input and focus" }, { ref: "stale", content: "Old", stale: true }],
    budget: { maxChars: 1500, maxResults: 1 } });
  assert.equal(result.status, "Ready"); assert.ok(result.selectedRefs.includes("task:traceability")); assert.ok(result.selectedRefs.includes("input/focus"));
  assert.ok(result.omittedRefs.some((entry) => entry.ref === "stale" && /Stale/.test(entry.reason)));
  assert.ok(JSON.stringify(result.context).length <= 1500); assert.equal(result.measurementKind, "SerializedCharacters");
});

test("retrieval has an explicit preparation deadline while keeping mandatory intent", async () => {
  const result = await planTaskContext({ projectRoot: "fixture", storePath: "fixture", query: "test", requiredContext: [{ ref: "gdd", content: "Intent" }],
    retrieve: () => new Promise(() => {}), budget: { timeBudgetMs: 10 } });
  assert.equal(result.status, "Ready"); assert.ok(result.selectedRefs.includes("gdd")); assert.match(result.omittedRefs[0].reason, /budget/);
});

test("review selection applies strict mandatory floor without invoking every specialist", () => {
  const color = selectReviewModules({ system: "ui", changesColor: true }, { maxReviews: 3 });
  assert.deepEqual(color.selected.map((entry) => entry.moduleId), ["ux", "artDirection", "accessibility"]);
  assert.ok(!color.selected.some((entry) => entry.moduleId === "economy"));
  const strict = selectReviewModules({ system: "economy", risk: "high" }, { maxReviews: 1 });
  assert.equal(strict.status, "NeedsReviewSplit"); assert.deepEqual(strict.missingRequired, ["technical", "scope"]);
});

async function projectFixture(operation) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ainvil-review-")), projectRoot = path.join(root, "project"), workspaceRoot = path.join(projectRoot, ".ainvil");
  try {
    for (const dir of ["Assets", "Packages", "ProjectSettings"]) await mkdir(path.join(projectRoot, dir), { recursive: true });
    await writeFile(path.join(projectRoot, "ProjectSettings/ProjectVersion.txt"), "fixture");
    await writeFile(path.join(projectRoot, "Packages/manifest.json"), "{}");
    await writeFile(path.join(projectRoot, "Assets/Foo.cs"), "before");
    await initializeProjectWorkspace({ projectRoot, workspaceRoot });
    const options = { projectRoot, workspaceRoot, indexBuilder: async () => ({ index: { projectRoot, files: { "Assets/Foo.cs": { hash: createHash("sha256").update(await readFile(path.join(projectRoot, "Assets/Foo.cs"))).digest("hex") } }, nodes: [], edges: [] } }) };
    return await operation(options);
  } finally { if (path.dirname(root) === os.tmpdir() && path.basename(root).startsWith("ainvil-review-")) await rm(root, { recursive: true, force: true }); }
}

test("required local source loads carry a content hash; traversal remains missing rather than leaking files", async () => projectFixture(async (o) => {
  const good = await planTaskContext({ ...o, requiredContext: [{ ref: "project:Assets/Foo.cs" }] });
  assert.equal(good.context.required[0].content, "before"); assert.equal(good.context.required[0].sourceKind, "LocalSourceRead"); assert.ok(good.context.required[0].sourceHash);
  const bad = await planTaskContext({ ...o, requiredContext: [{ ref: "project:../secret.txt" }] }); assert.equal(bad.status, "MissingCriticalContext");
}));

test("finding closure requires task, real artifacts and passing current-source stored proof; later drift blocks module completion", async () => projectFixture(async (o) => {
  const created = await createReviewRun({ ...o, task: { domains: ["ux"] }, requirementIds: ["REQ-ui"] }), reviewId = created.reviewId;
  let record = await updateReviewFinding({ ...o, reviewId, action: "add", finding: { id: "FINDING-ui", moduleId: "ux", title: "Focus missing" } });
  await assert.rejects(updateReviewFinding({ ...o, reviewId, action: "revalidate", finding: { id: "FINDING-ui" } }), /unimplemented/);
  record = await updateReviewFinding({ ...o, reviewId, action: "link-task", finding: { id: "FINDING-ui", taskId: "TASK-focus" } });
  await writeFile(path.join(o.projectRoot, "Assets/Foo.cs"), "implemented");
  record = await updateReviewFinding({ ...o, reviewId, action: "mark-implemented", finding: { id: "FINDING-ui" }, changedArtifacts: ["project:Assets/Foo.cs"] });
  const proofPath = path.join(o.workspaceRoot, "validation/evidence/review-proof.json");
  await writeFile(proofPath, JSON.stringify({ projectRoot: o.projectRoot, status: "Passed", sourceVersion: "stale", requirementIds: ["REQ-ui"] }));
  await assert.rejects(updateReviewFinding({ ...o, reviewId, action: "revalidate", finding: { id: "FINDING-ui" }, evidenceRef: "workspace:validation/evidence/review-proof.json" }), /current-source/);
  await writeFile(proofPath, JSON.stringify({ projectRoot: o.projectRoot, status: "Passed", sourceVersion: record.findings[0].implementationSourceVersion, requirementIds: ["REQ-ui"] }));
  record = await updateReviewFinding({ ...o, reviewId, action: "revalidate", finding: { id: "FINDING-ui" }, evidenceRef: "workspace:validation/evidence/review-proof.json" });
  assert.equal(record.findings[0].status, "Revalidated"); assert.equal(record.status, "AwaitingReview");
  await writeFile(path.join(o.projectRoot, "Assets/Foo.cs"), "drifted");
  await assert.rejects(updateReviewFinding({ ...o, reviewId, action: "complete-module", moduleId: "ux", summary: "Done", elapsedMs: 10, evidenceRefs: ["workspace:validation/evidence/review-proof.json"] }), /source changed|drifted/);
  const retained = await readReviewRun({ ...o, reviewId }); assert.equal(retained.findings[0].status, "Revalidated");
}));

test("competing finding updates use one revision and cannot overwrite each other", async () => projectFixture(async (o) => {
  const created = await createReviewRun({ ...o, task: { domains: ["ux"] }, requirementIds: ["REQ-ui"] });
  const results = await Promise.allSettled(["one", "two"].map((id) => updateReviewFinding({ ...o, reviewId: created.reviewId, expectedRevision: 1, action: "add", finding: { id, moduleId: "ux", title: id } })));
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.find((result) => result.status === "rejected").reason.code, "RevisionConflict");
}));

const goalSpec = () => ({ schemaVersion: "1.0.0", scenarioId: "goal-fixture", mode: "GoalDriven", requirementIds: ["REQ-goal"], acceptanceIds: ["AC-goal"],
  observations: [{ name: "position", role: "Gameplay" }], goal: [{ observation: "position", operator: "gte", value: 2 }], effectTimeoutMs: 1, pollMs: 0,
  options: [{ id: "blocked", priority: 10, actions: [{ type: "blocked" }], effects: [{ observation: "position", operator: "changed" }] },
    { id: "walk", priority: 1, actions: [{ type: "walk" }], effects: [{ observation: "position", operator: "deltaGte", value: 1 }] }] });

test("local goal controller replans around a failed option and records effects without certifying player input", async () => {
  let position = 0, cleaned = false;
  const adapter = { begin: async () => ({ sourceVersion: "fixture" }), observe: async () => ({ position }), act: async (action) => { if (action.type === "walk") position++; return { accepted: true, route: "Fixture" }; }, cleanup: async () => { cleaned = true; } };
  const report = await runGoalPlaytest(goalSpec(), adapter);
  assert.equal(report.outcome, "Succeeded"); assert.equal(report.replans, 1); assert.equal(report.goalReached, true); assert.equal(cleaned, true);
  assert.equal(report.playerInputVerified, false); assert.equal(report.runtimeVerified, false); assert.equal(report.regressionVerified, false); assert.equal(report.modelCalls, 0);
  assert.ok(report.trace.some((entry) => entry.type === "Replan"));
});

test("goal budgets and missing instrumentation classify harness limits separately from authored product failure", async () => {
  const adapter = { begin: async () => ({}), observe: async () => ({ position: 0 }), act: async () => ({ accepted: true }), cleanup: async () => {} };
  const limited = await runGoalPlaytest({ ...goalSpec(), maxActions: 1 }, adapter); assert.equal(limited.failureClass, "BudgetExceeded");
  const missing = await runGoalPlaytest(goalSpec(), { ...adapter, observe: async () => ({}) }); assert.equal(missing.failureClass, "HarnessFailure");
  const failed = await runGoalPlaytest({ ...goalSpec(), failurePredicates: [{ observation: "position", operator: "equals", value: 0 }] }, adapter);
  assert.equal(failed.failureClass, "ProductFailure"); assert.equal(failed.outcome, "Failed");
});

test("goal timeout still attempts bounded cleanup; cleanup failure cannot leave a successful verdict", async () => {
  let cleaned = false;
  const timeout = await runGoalPlaytest({ ...goalSpec(), actionTimeoutMs: 5 }, { begin: () => new Promise(() => {}), observe: async () => ({ position: 2 }), act: async () => ({}), cleanup: async () => { cleaned = true; } });
  assert.equal(timeout.failureClass, "HarnessTimeout"); assert.equal(cleaned, true);
  const cleanup = await runGoalPlaytest(goalSpec(), { begin: async () => ({}), observe: async () => ({ position: 2 }), act: async () => ({}), cleanup: async () => { throw new Error("cleanup failed"); } });
  assert.equal(cleanup.failureClass, "CleanupFailure"); assert.equal(cleanup.outcome, "Inconclusive");
  assert.ok(validateGoalPlaytestSpec({ ...goalSpec(), options: [{ id: "bad" }] }).length);
});

test("optional host chooser is off by default and obeys decision/model-call caps", async () => {
  let position = 0, calls = 0;
  const adapter = { begin: async () => ({}), observe: async () => ({ position }), act: async (action) => { if (action.type === "walk") position++; return { accepted: true }; }, cleanup: async () => {} };
  const choose = async () => { calls++; return "walk"; };
  let report = await runGoalPlaytest(goalSpec(), adapter, { choose, decisionUsesModel: true });
  assert.equal(calls, 0); assert.equal(report.modelCalls, 0);
  position = 0;
  report = await runGoalPlaytest({ ...goalSpec(), maxDecisionCalls: 1, maxModelCalls: 1 }, adapter, { choose, decisionUsesModel: true });
  assert.equal(calls, 1); assert.equal(report.decisionCalls, 1); assert.equal(report.modelCalls, 1); assert.equal(report.outcome, "Succeeded");
});

test("cancellation aborts a running operation and still cleans up; trace facts stay immutable", async () => {
  const controller = new AbortController(); let cleaned = false;
  const pending = runGoalPlaytest(goalSpec(), { begin: async () => ({}), observe: async () => { controller.abort(); return { position: 0 }; }, act: async () => ({}), cleanup: async () => { cleaned = true; } }, { signal: controller.signal });
  const cancelled = await pending; assert.equal(cancelled.failureClass, "Cancelled"); assert.equal(cleaned, true);
  const state = { position: 0 };
  const report = await runGoalPlaytest(goalSpec(), { begin: async () => ({}), observe: async () => state, act: async (action) => { if (action.type === "walk") state.position++; return {}; }, cleanup: async () => {} });
  assert.equal(report.outcome, "Succeeded");
  const first = report.trace.find((entry) => entry.type === "Decision"); assert.equal(first.state.position, 0);
});
