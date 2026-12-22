import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { initializeProjectWorkspace } from "../../releases/2.9.1/plugins/ainvil/core/workspace-isolation.mjs";
import { createProductionPipeline, advanceProductionPipeline, submitProductionStage, controlProductionPipeline, reconcileProductionStage, readProductionPipeline } from "../../releases/2.9.1/plugins/ainvil/core/production-pipeline.mjs";

const hash = (text) => createHash("sha256").update(text).digest("hex");
async function ready(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ainvil-recovery-"));
  t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith("ainvil-recovery-")); await rm(root, { recursive: true, force: true }); });
  const projectRoot = path.join(root, "project"), workspaceRoot = path.join(projectRoot, ".ainvil");
  for (const dir of ["Assets", "ProjectSettings", "Packages"]) await mkdir(path.join(projectRoot, dir), { recursive: true });
  await writeFile(path.join(projectRoot, "ProjectSettings/ProjectVersion.txt"), "fixture"); await writeFile(path.join(projectRoot, "Packages/manifest.json"), "{}");
  await writeFile(path.join(projectRoot, "Assets/source.asset"), "initial");
  await initializeProjectWorkspace({ projectRoot, workspaceRoot });
  const graphPath = path.join(workspaceRoot, "state/production_state_graph.json"), graph = JSON.parse(await readFile(graphPath, "utf8"));
  graph.nodes.push({ id: "REQ-recovery", type: "Requirement", title: "Recovery", status: "Planned" }); await writeFile(graphPath, JSON.stringify(graph));
  const indexBuilder = async (settings) => {
    const index = { schemaVersion: "1.0.0", projectRoot: settings.projectRoot, files: { "Assets/source.asset": { hash: hash(await readFile(path.join(projectRoot, "Assets/source.asset"))) } }, nodes: [], edges: [] };
    await mkdir(path.join(workspaceRoot, "index"), { recursive: true }); await writeFile(path.join(workspaceRoot, "index/project-index.json"), JSON.stringify(index)); return { index, statistics: {} };
  };
  const plan = { objective: "Recovery fixture", task: { runtime: false }, policy: { mode: "lightweight" }, requirementIds: ["REQ-recovery"], stages: [
    { id: "design", type: "Design", dependsOn: [], outputs: [{ root: "workspace", path: "project-docs/design.md" }] },
    { id: "implement", type: "Implement", dependsOn: ["design"], outputs: [{ root: "project", path: "Assets/source.asset" }] },
    { id: "semantic", type: "Semantic", dependsOn: ["implement"] }, { id: "graph", type: "Graph", dependsOn: ["semantic"] },
    { id: "compile", type: "Compile", dependsOn: ["graph"] },
    { id: "review", type: "Review", dependsOn: ["compile"], outputs: [{ root: "workspace", path: "reviews/recovery.md" }] }
  ] };
  const options = { projectRoot, workspaceRoot, indexBuilder };
  const created = await createProductionPipeline({ ...options, plan }); options.runId = created.runId;
  for (const [stageId, text] of [["design", "recovery requirements"], ["implement", "implemented"]]) {
    const run = await advanceProductionPipeline(options), stage = run.stages.find((s) => s.id === stageId), output = stage.outputs[0];
    const file = path.join(output.root === "workspace" ? workspaceRoot : projectRoot, output.path); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, text);
    await submitProductionStage({ ...options, stageId, expectedRevision: run.revision, submission: { requestId: run.agentRequest.requestId, summary: text, requirementIds: plan.requirementIds, outputs: [{ ...output, sha256: hash(text) }] } });
  }
  await advanceProductionPipeline(options);
  return { ...options, recordPath: path.join(workspaceRoot, "workflow/pipelines", `${options.runId}.json`) };
}
const proof = ({ attempt, sourceSnapshot }, applicationStatus, extra = {}) => ({ attemptId: attempt.attemptId, inputFingerprint: attempt.inputFingerprint,
  sourceVersion: sourceSnapshot.sourceVersion, observedAt: new Date().toISOString(), evidenceRefs: ["fixture:attributable-readback"], applicationStatus, executionQuiescent: true, ...extra });

test("before-effect checkpoint survives lost responses and unknown state cannot be blindly replayed", async (t) => {
  const options = await ready(t); let calls = 0;
  const run = await advanceProductionPipeline({ ...options, executeValidation: true, handlers: { Compile: async ({ attempt }) => {
    calls++; const stored = JSON.parse(await readFile(options.recordPath, "utf8"));
    assert.equal(stored.status, "Executing"); assert.equal(stored.stages.find((s) => s.id === "compile").attempts.at(-1).attemptId, attempt.attemptId);
    throw new Error("Response lost after effect");
  } } });
  assert.equal(run.status, "NeedsReconciliation");
  const same = await advanceProductionPipeline({ ...options, executeValidation: true, handlers: { Compile: async () => { calls++; } } });
  assert.equal(same.status, "NeedsReconciliation"); assert.equal(calls, 1);
  await assert.rejects(controlProductionPipeline({ ...options, control: "retry" }), /Invalid/);
  await assert.rejects(reconcileProductionStage({ ...options, stageId: "compile", readback: { applicationStatus: "NotApplied" } }), /trusted/);
  const unknown = await reconcileProductionStage({ ...options, stageId: "compile", recoveryHandlers: { Compile: async (args) => proof(args, "Unknown") } });
  assert.equal(unknown.status, "NeedsReconciliation");
  const stillRunning = await reconcileProductionStage({ ...options, stageId: "compile", recoveryHandlers: { Compile: async (args) => proof(args, "NotApplied", { executionQuiescent: false }) } });
  assert.equal(stillRunning.status, "NeedsReconciliation");
  const replay = await reconcileProductionStage({ ...options, stageId: "compile", recoveryHandlers: { Compile: async (args) => proof(args, "NotApplied") } });
  assert.equal(replay.status, "Ready");
  const finished = await advanceProductionPipeline({ ...options, executeValidation: true, handlers: { Compile: async () => ({ status: "Passed", canEnterPlayMode: true }) } });
  assert.equal(finished.agentRequest.role, "Review");
});

test("external handler does not hold workspace lock; pause is applied after its result settles", async (t) => {
  const options = await ready(t); let release, entered;
  const waiting = new Promise((resolve) => { release = resolve; }), started = new Promise((resolve) => { entered = resolve; });
  const advancing = advanceProductionPipeline({ ...options, executeValidation: true, handlers: { Compile: async () => { entered(); await waiting; return { status: "Passed", canEnterPlayMode: true }; } } });
  await started;
  const before = await readProductionPipeline(options); assert.equal(before.status, "Executing");
  const paused = await controlProductionPipeline({ ...options, expectedRevision: before.revision, control: "pause" });
  assert.equal(paused.pauseRequested, true); release();
  const settled = await advancing; assert.equal(settled.status, "Paused"); assert.equal(settled.stages.find((s) => s.id === "compile").status, "Succeeded");
});

test("applied readback cannot promote validation without a measured result and matching provenance", async (t) => {
  const options = await ready(t);
  await advanceProductionPipeline({ ...options, executeValidation: true, handlers: { Compile: async () => { throw new Error("lost"); } } });
  let run = await reconcileProductionStage({ ...options, stageId: "compile", recoveryHandlers: { Compile: async (args) => proof(args, "Applied") } });
  assert.equal(run.status, "NeedsReconciliation");
  run = await reconcileProductionStage({ ...options, stageId: "compile", recoveryHandlers: { Compile: async (args) => proof(args, "Applied", { inputFingerprint: "foreign", result: { status: "Passed", canEnterPlayMode: true } }) } });
  assert.equal(run.status, "NeedsReconciliation");
  run = await reconcileProductionStage({ ...options, stageId: "compile", recoveryHandlers: { Compile: async (args) => proof(args, "Applied", { result: { status: "Passed", canEnterPlayMode: true } }) } });
  assert.equal(run.status, "Ready"); assert.equal(run.stages.find((s) => s.id === "compile").status, "Succeeded");
});
