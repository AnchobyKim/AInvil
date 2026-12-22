import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { initializeProjectWorkspace } from "../../releases/2.9.1/plugins/ainvil/core/workspace-isolation.mjs";
import { canonicalProject, sourceHash } from "../../releases/2.9.1/plugins/ainvil/core/index-store.mjs";
import { beginSemanticWork, finishSemanticWork, claimSemanticJobs, completeSemanticJob, refreshSemanticLifecycle, readSemanticLifecycle, watchSemanticLifecycle } from "../../releases/2.9.1/plugins/ainvil/core/semantic-lifecycle.mjs";
import { syncProductionGraph } from "../../releases/2.9.1/plugins/ainvil/core/production-sync.mjs";

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ainvil-semantic-test-"));
  t.after(async () => { assert.equal(path.dirname(root), os.tmpdir()); assert.ok(path.basename(root).startsWith("ainvil-semantic-test-")); await rm(root, { recursive: true, force: true }); });
  const projectRoot = path.join(root, "project"), workspaceRoot = path.join(root, "workspace");
  await mkdir(path.join(projectRoot, "Assets"), { recursive: true });
  await mkdir(path.join(projectRoot, "ProjectSettings"));
  await writeFile(path.join(projectRoot, "ProjectSettings/ProjectVersion.txt"), "fake-fixture-only");
  const source = path.join(projectRoot, "Assets/Recovery.cs"); await writeFile(source, "class Recovery { public void Run() {} }");
  await initializeProjectWorkspace({ projectRoot, workspaceRoot });
  const graphPath = path.join(workspaceRoot, "state/production_state_graph.json");
  const graph = JSON.parse(await readFile(graphPath));
  graph.nodes.push({ id: "REQ-1", type: "Requirement", title: "Recovery", status: "Confirmed", owner: "User" },
    { id: "AC-1", type: "AcceptanceCriterion", title: "Recovery works", status: "Planned", owner: "Input Agent" },
    { id: "TASK-1", type: "ImplementationTask", title: "Implement recovery", status: "Planned", owner: "Unity Agent" });
  graph.edges.push({ id: "EDGE-Task", type: "implements", from: "TASK-1", to: "REQ-1" });
  await writeFile(graphPath, JSON.stringify(graph));
  const options = { projectRoot, workspaceRoot, storePath: path.join(workspaceRoot, "index/project-index.json"), indexBuilder: fakeIndex };
  return { options, root, source, graphPath, edit: (text) => writeFile(source, text) };
}
async function fakeIndex({ projectRoot, storePath }) {
  const files = {}, nodes = []; let text;
  try { text = await readFile(path.join(projectRoot, "Assets/Recovery.cs"), "utf8"); } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (text !== undefined) {
    const file = "Assets/Recovery.cs", hash = sourceHash(text); files[file] = { hash, size: text.length, kind: "cs" };
    if (text.includes("Recovery")) for (const [id, kind, name] of [["symbol:T:Recovery", "NamedType", "Recovery"], ["symbol:M:Recovery.Run", "Method", "Run"]]) nodes.push({ id, kind, name, file, line: 1, sourceHash: hash, accessibility: "Public" });
  }
  const index = { schemaVersion: "1.0.0", projectRoot: await canonicalProject(projectRoot), files, nodes, edges: [], analysis: {} };
  await writeFile(storePath, JSON.stringify(index)); return { index, statistics: { fixture: true } };
}
const recordFor = (job) => ({ symbolId: job.symbolId, file: job.file, sourceHash: job.sourceHash, purpose: "Coordinates recovery", searchTerms: ["recover"], requirementIds: job.requirementIds.length ? job.requirementIds : ["REQ-1"], sourceKind: "Inferred" });
async function annotate(options, workId) {
  const { jobs } = await claimSemanticJobs({ ...options, workId, claimant: "Codex" });
  for (const job of jobs) await completeSemanticJob({ ...options, jobId: job.jobId, claimant: "Codex", record: recordFor(job) });
  return jobs;
}

test("work completion is gated on fresh source meanings with durable exclusive claims", async (t) => {
  const { options, edit } = await fixture(t);
  await beginSemanticWork({ ...options, workId: "WORK-1", requirementIds: ["REQ-1"] });
  assert.equal((await finishSemanticWork({ ...options, workId: "WORK-1" })).complete, true);
  await beginSemanticWork({ ...options, workId: "WORK-2", requirementIds: ["REQ-1"] });
  await edit("class Recovery { public void Run() { /* changed */ } }");
  const result = await finishSemanticWork({ ...options, workId: "WORK-2" });
  assert.equal(result.complete, false); assert.equal(result.missingJobs.length, 2);
  const claims = await Promise.all(["one", "two"].map((claimant) => claimSemanticJobs({ ...options, claimant, limit: 1 })));
  assert.notEqual(claims[0].jobs[0].jobId, claims[1].jobs[0].jobId);
  const job = claims[0].jobs[0];
  await assert.rejects(completeSemanticJob({ ...options, claimant: "wrong", jobId: job.jobId, record: recordFor(job) }), /Claim does not/);
  await assert.rejects(completeSemanticJob({ ...options, claimant: "one", jobId: job.jobId, record: { ...recordFor(job), sourceHash: "bad" } }), /source version/);
  for (const claimed of claims) { const next = claimed.jobs[0]; await completeSemanticJob({ ...options, claimant: next.claimant, jobId: next.jobId, record: recordFor(next) }); }
  assert.equal((await finishSemanticWork({ ...options, workId: "WORK-2" })).complete, true);
  assert.equal((await readSemanticLifecycle(options)).jobs.filter((item) => item.status === "Complete").length, 2);
});

test("stale notes carry known requirements outside sessions and deleted symbols retire jobs", async (t) => {
  const { options, edit, source } = await fixture(t);
  await refreshSemanticLifecycle({ ...options, requirementIds: ["REQ-1"] }); await annotate(options);
  await edit("class Recovery { public void Run() { /* revised */ } }");
  const changed = await watchSemanticLifecycle({ ...options, once: true });
  assert.equal(changed.staleMetadata.length, 2); assert.equal(changed.jobs.length, 2);
  assert.ok(changed.jobs.every((job) => job.status === "Pending" && job.requirementIds.includes("REQ-1")));
  await unlink(source);
  const removed = await refreshSemanticLifecycle(options);
  assert.equal(removed.jobs.length, 0); assert.ok(removed.removedOrSuperseded.length >= 2);
  assert.ok(removed.staleMetadata.every((item) => item.status === "Removed"));
});
test("rechecking a completed work session after edits reopens its semantic gate", async (t) => {
  const { options, edit } = await fixture(t);
  await beginSemanticWork({ ...options, workId: "WORK-Reopened", requirementIds: ["REQ-1"] });
  assert.equal((await finishSemanticWork({ ...options, workId: "WORK-Reopened" })).complete, true);
  await edit("class Recovery { public void Run() { /* edited after complete */ } }");
  const result = await finishSemanticWork({ ...options, workId: "WORK-Reopened" });
  assert.equal(result.complete, false); assert.equal(result.missingJobs.length, 2);
  await annotate(options, "WORK-Reopened");
  assert.equal((await finishSemanticWork({ ...options, workId: "WORK-Reopened" })).complete, true);
});

test("unknown requirement scope cannot silently complete a changed work session", async (t) => {
  const { options, edit } = await fixture(t);
  await beginSemanticWork({ ...options, workId: "WORK-Unknown" });
  await edit("class Recovery { public void Run() { /* changed */ } }");
  const result = await finishSemanticWork({ ...options, workId: "WORK-Unknown" });
  assert.equal(result.complete, false); assert.ok(result.missingJobs.every((job) => job.status === "NeedsRequirements"));
  assert.equal((await claimSemanticJobs({ ...options, claimant: "Codex" })).jobs.length, 0);
  await refreshSemanticLifecycle({ ...options, requirementIds: ["REQ-1"] }); await annotate(options);
  assert.equal((await finishSemanticWork({ ...options, workId: "WORK-Unknown" })).complete, true);
});

test("expired claims recover and a source edit after claiming rejects stale completion", async (t) => {
  const { options, edit } = await fixture(t);
  await refreshSemanticLifecycle({ ...options, requirementIds: ["REQ-1"] });
  const first = (await claimSemanticJobs({ ...options, claimant: "old", limit: 1 })).jobs[0];
  const statePath = path.join(options.workspaceRoot, "memory/semantic-lifecycle.json");
  const state = JSON.parse(await readFile(statePath)); state.jobs.find((job) => job.jobId === first.jobId).leaseUntil = "2000-01-01T00:00:00.000Z"; await writeFile(statePath, JSON.stringify(state));
  const second = (await claimSemanticJobs({ ...options, claimant: "new", limit: 1 })).jobs[0];
  assert.equal(second.jobId, first.jobId); assert.equal(second.claimant, "new");
  await edit("class Recovery { public void Run() { /* too late */ } }");
  await assert.rejects(completeSemanticJob({ ...options, claimant: "new", jobId: second.jobId, record: recordFor(second) }), /hash is stale/);
});

test("production sync adds typed traceability and scoped revalidation without rewriting evidence or design", async (t) => {
  const { options, edit, graphPath } = await fixture(t);
  await refreshSemanticLifecycle({ ...options, requirementIds: ["REQ-1"] }); const jobs = await annotate(options);
  const evidencePath = path.join(options.workspaceRoot, "validation/evidence/recovery-latest.json");
  const evidence = JSON.stringify({ unityProjectPath: options.projectRoot, scenarioId: "Recovery", status: "Passed", requirementIds: ["REQ-1"], acceptanceIds: ["AC-1"], validationLevel: "Play Mode Verified", sourceSnapshot: { files: { "Assets/Recovery.cs": jobs[0].sourceHash } } });
  await writeFile(evidencePath, evidence);
  const first = await syncProductionGraph(options); assert.equal(first.revalidation.length, 0); assert.equal(first.links.length, 2);
  const graph1 = JSON.parse(await readFile(graphPath));
  assert.ok(graph1.edges.some((edge) => edge.type === "maps_to" && edge.from === "TASK-1"));
  assert.ok(graph1.edges.some((edge) => edge.type === "validates" && edge.to === "AC-1"));
  await syncProductionGraph(options); const graph2 = JSON.parse(await readFile(graphPath));
  assert.equal(graph2.nodes.length, graph1.nodes.length); assert.equal(graph2.edges.length, graph1.edges.length);
  await edit("class Recovery { public void Run() { /* updated */ } }");
  const changed = await syncProductionGraph(options); assert.equal(changed.revalidation.length, 1); assert.deepEqual(changed.revalidation[0].changedFiles, ["Assets/Recovery.cs"]);
  assert.equal(await readFile(evidencePath, "utf8"), evidence);
  const final = JSON.parse(await readFile(graphPath));
  assert.equal(final.nodes.find((node) => node.id === "REQ-1").status, "Confirmed");
  assert.equal(final.nodes.find((node) => node.id === "TASK-1").status, "Planned");
  assert.equal(final.nodes.find((node) => node.id === "AC-1").status, "Planned");
  assert.ok(final.nodes.some((node) => node.type === "UnityTarget" && node.status === "Stale"));
  assert.ok(final.nodes.some((node) => node.type === "NextAction" && node.metadata.snapshotComparable));
});

test("unversioned and foreign evidence remain explicit and workspace identity is enforced", async (t) => {
  const { options, edit } = await fixture(t);
  await refreshSemanticLifecycle({ ...options, requirementIds: ["REQ-1"] }); await annotate(options);
  for (const [name, project] of [["known", options.projectRoot], ["foreign", path.join(options.projectRoot, "other")]]) await writeFile(path.join(options.workspaceRoot, `validation/evidence/${name}-latest.json`), JSON.stringify({ unityProjectPath: project, requirementIds: ["REQ-1"] }));
  await syncProductionGraph(options);
  await edit("class Recovery { public void Run() { /* new */ } }");
  const result = await syncProductionGraph(options);
  assert.equal(result.revalidation.length, 1); assert.ok(result.revalidation[0].evidencePath.includes("known"));
  assert.ok(result.warnings.some((warning) => warning.code === "EvidenceProjectUnknownOrDifferent"));
  const manifestPath = path.join(options.workspaceRoot, "state/workspace_manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath)); manifest.unityProjectPath = "C:/another-project"; await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(refreshSemanticLifecycle(options), /another project/);
});

test("a resolved dependency outside a partial snapshot creates an explicitly incomplete revalidation candidate", async (t) => {
  const { options } = await fixture(t);
  let dependencyHash = sourceHash("initial");
  options.indexBuilder = async (settings) => {
    const result = await fakeIndex(settings);
    result.index.files["Assets/Dependency.cs"] = { hash: dependencyHash, size: 1, kind: "cs" };
    result.index.nodes.push({ id: "symbol:T:Dependency", kind: "NamedType", name: "Dependency", file: "Assets/Dependency.cs", sourceHash: dependencyHash });
    result.index.edges.push({ from: "symbol:T:Recovery", to: "symbol:T:Dependency", type: "Uses", resolution: "Resolved" });
    await writeFile(settings.storePath, JSON.stringify(result.index)); return result;
  };
  const { index } = await options.indexBuilder(options);
  await writeFile(path.join(options.workspaceRoot, "validation/evidence/partial-latest.json"), JSON.stringify({ unityProjectPath: options.projectRoot, sourceSnapshot: { files: { "Assets/Recovery.cs": index.files["Assets/Recovery.cs"].hash } } }));
  assert.equal((await syncProductionGraph(options)).revalidation.length, 0);
  dependencyHash = sourceHash("changed");
  const changed = await syncProductionGraph(options);
  assert.equal(changed.revalidation.length, 1); assert.deepEqual(changed.revalidation[0].changedFiles, ["Assets/Dependency.cs"]);
  assert.match(changed.revalidation[0].reason, /outside the recorded snapshot scope/);
});
