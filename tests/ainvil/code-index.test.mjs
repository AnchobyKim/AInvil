import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm, unlink } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { buildProjectIndex, loadProjectIndex } from "../../releases/2.9.1/plugins/ainvil/core/index-store.mjs";
import { recordSemanticMetadata, queryProjectIndex, inspectIndexImpact } from "../../releases/2.9.1/plugins/ainvil/core/retrieval.mjs";

async function fixture(t) {
  const folder = await mkdtemp(path.join(os.tmpdir(), "ainvil-index-test-"));
  t.after(async () => {
    if (path.dirname(folder) !== os.tmpdir() || !path.basename(folder).startsWith("ainvil-index-test-")) throw new Error("Unsafe test cleanup target.");
    await rm(folder, { recursive: true, force: true });
  });
  const projectRoot = path.join(folder, "Game");
  await mkdir(path.join(projectRoot, "Assets"), { recursive: true });
  await mkdir(path.join(projectRoot, "Library"));
  await writeFile(path.join(projectRoot, "Assets", "Recovery.cs"), `namespace Game {
public interface IJob { void Complete(); }
public class Recovery : IJob {
 public int Count;
 public void Complete() { Count++; }
 public void Complete(int amount) { Count += amount; }
 public void Run() { Complete(); Complete(3); }
 // void FakeMethod() { }
 public string Hint = "void AlsoFake() {}";
}}
`);
  await writeFile(path.join(projectRoot, "Assets", "Recovery.cs.meta"), "fileFormatVersion: 2\nguid: 0123456789abcdef0123456789abcdef\n");
  await writeFile(path.join(projectRoot, "Assets", "Level.unity"), "%YAML 1.1\n--- !u!1 &10\nGameObject:\n  m_Name: Player\n  m_Component:\n  - component: {fileID: 15}\n--- !u!114 &15\nMonoBehaviour:\n  m_GameObject: {fileID: 10}\n  m_Script: {fileID: 11500000, guid: 0123456789abcdef0123456789abcdef, type: 3}\n  m_Target: {fileID: 15}\n");
  await writeFile(path.join(projectRoot, "Library", "Ignored.cs"), "class DoNotIndex {}");
  return { projectRoot, storePath: path.join(folder, "state", "index.json") };
}

test("Roslyn finds real declarations and resolves overloaded calls and interface implementation", async (t) => {
  const options = await fixture(t);
  const operationalRoot = path.join(options.projectRoot, "LocalState");
  await mkdir(operationalRoot);
  await writeFile(path.join(operationalRoot, "OperationalOnly.cs"), "class OperationalOnly {}");
  options.excludedRoots = [operationalRoot];
  const { index } = await buildProjectIndex(options);
  assert.equal(index.analysis.analyzer, "Roslyn");
  assert.equal(index.analysis.diagnostics.errorCount, 0);
  assert.ok(index.nodes.some((n) => n.id === "symbol:M:Game.Recovery.Complete(System.Int32)"));
  assert.ok(!index.nodes.some((n) => /Fake|DoNotIndex|OperationalOnly/.test(n.name)));
  const calls = index.edges.filter((e) => e.from === "symbol:M:Game.Recovery.Run" && e.type === "calls");
  assert.equal(calls.length, 2);
  assert.ok(calls.every((e) => e.resolution === "Resolved"));
  assert.ok(index.edges.some((e) => e.type === "implements" && e.to === "symbol:T:Game.IJob"));
  assert.ok(index.edges.some((e) => e.type === "assetReference" && e.to === "file:Assets/Recovery.cs" && e.guid));
  assert.ok(index.nodes.some((n) => n.kind === "UnityObject" && n.name === "Player"));
  assert.ok(index.edges.some((e) => e.type === "hasComponent" && e.to === "assetobj:Assets/Level.unity#15"));
  assert.ok(index.edges.some((e) => e.type === "attachedTo" && e.to === "assetobj:Assets/Level.unity#10"));
});

test("unchanged files reuse the index; edits and deletion replace stale graph nodes", async (t) => {
  const options = await fixture(t);
  const first = await buildProjectIndex(options);
  const warm = await buildProjectIndex(options);
  assert.equal(warm.statistics.changed, 0);
  assert.equal(warm.statistics.analyzerRan, false);
  assert.equal(warm.index.generatedAt, first.index.generatedAt);
  await writeFile(path.join(options.projectRoot, "Assets", "Recovery.cs"), "class NewJob { public void Finish() {} }");
  const changed = await buildProjectIndex(options);
  assert.equal(changed.statistics.changed, 1);
  assert.ok(!changed.index.nodes.some((n) => n.id === "symbol:T:Game.Recovery"));
  await unlink(path.join(options.projectRoot, "Assets", "Recovery.cs"));
  const deleted = await buildProjectIndex(options);
  assert.equal(deleted.statistics.deleted, 1);
  assert.ok(!deleted.index.nodes.some((n) => n.id.startsWith("symbol:")));
  assert.ok(deleted.index.edges.some((e) => e.type === "assetReference" && e.resolution === "Unresolved"));
});

test("metadata requires current source, requirement links and provenance", async (t) => {
  const options = await fixture(t); const { index } = await buildProjectIndex(options);
  const node = index.nodes.find((n) => n.id === "symbol:M:Game.Recovery.Complete");
  const record = { symbolId: node.id, file: node.file, sourceHash: node.sourceHash, purpose: "회수 작업의 완료 상태를 갱신한다", searchTerms: ["회수 완료", "작업 종료"], requirementIds: ["REQ-RECOVERY-003"], sourceKind: "Inferred" };
  const saved = await recordSemanticMetadata({ ...options, record });
  assert.equal(saved.producer, "Codex");
  const linked = await recordSemanticMetadata({ ...options, record: { ...record, taskIds: ["TASK-RECOVERY"], acceptanceIds: ["AC-RECOVERY"], invariants: ["Progress is monotonic"] } });
  assert.deepEqual(linked.taskIds, ["TASK-RECOVERY"]);
  assert.deepEqual(linked.acceptanceIds, ["AC-RECOVERY"]);
  assert.deepEqual(linked.invariants, ["Progress is monotonic"]);
  await assert.rejects(recordSemanticMetadata({ ...options, record: { ...record, taskIds: ["unknown"] } }), /taskIds/);
  const found = await queryProjectIndex({ ...options, query: "회수 완료" });
  assert.equal(found.results[0].symbolId, node.id);
  assert.equal(found.results[0].meaning.sourceKind, "Inferred");
  await assert.rejects(recordSemanticMetadata({ ...options, record: { ...record, sourceKind: "Observed" } }), /provenance/);
  await assert.rejects(recordSemanticMetadata({ ...options, record: { ...record, requirementIds: [] } }), /requirement/);
  await writeFile(path.join(options.projectRoot, node.file), "class Changed {}");
  await assert.rejects(recordSemanticMetadata({ ...options, record }), /stale/);
  const stale = await queryProjectIndex({ ...options, query: "회수 완료" });
  assert.equal(stale.staleMetadataCount, 1);
  assert.equal(stale.results.length, 0);
});

test("query honors output budget, preserves edge resolution, and detects stale source", async (t) => {
  const options = await fixture(t); await buildProjectIndex(options);
  const found = await queryProjectIndex({ ...options, query: "Recovery", maxChars: 900, maxResults: 3, hops: 2 });
  assert.ok(JSON.stringify(found).length <= 900);
  const richer = await queryProjectIndex({ ...options, query: "Run", maxChars: 10000 });
  assert.ok(richer.neighbors.some((e) => e.type === "calls" && e.resolution === "Resolved"));
  await writeFile(path.join(options.projectRoot, "Assets", "Recovery.cs"), "class Changed {}");
  const stale = await queryProjectIndex({ ...options, query: "Recovery", maxChars: 10000 });
  assert.ok(stale.results.some((r) => r.staleIndex));
  assert.equal(stale.neighbors.length, 0);
});

test("project identities cannot share index or semantic storage accidentally", async (t) => {
  const options = await fixture(t); await buildProjectIndex(options);
  const other = path.join(path.dirname(options.projectRoot), "OtherGame"); await mkdir(other);
  await assert.rejects(loadProjectIndex({ ...options, projectRoot: other }), /another project/);
  await assert.rejects(buildProjectIndex({ ...options, projectRoot: other }), /another project/);
  await assert.rejects(buildProjectIndex({ ...options, storePath: path.join(options.projectRoot, "Assets", "index.json") }), /outside Unity Assets/);
});

test("impact traversal returns callers and marks source changes without promoting validation", async (t) => {
  const options = await fixture(t); await buildProjectIndex(options);
  const impact = await inspectIndexImpact({ ...options, symbolId: "symbol:M:Game.Recovery.Complete" });
  assert.ok(impact.affectedIds.includes("symbol:M:Game.Recovery.Run"));
  await writeFile(path.join(options.projectRoot, "Assets", "Recovery.cs"), "class Changed {}");
  const changed = await inspectIndexImpact({ ...options, symbolId: "symbol:M:Game.Recovery.Complete" });
  assert.deepEqual(changed.staleFiles, ["Assets/Recovery.cs"]);
  assert.ok(changed.limitations.some((s) => s.includes("no automatic")));
});

test("missing compiler references produce explicit candidates, not invented exact calls", async (t) => {
  const options = await fixture(t);
  await writeFile(path.join(options.projectRoot, "Assets", "Recovery.cs"), "class Job { public void Complete() {} public void Run() { unknown.Complete(); } }");
  const { index } = await buildProjectIndex(options);
  assert.ok(index.analysis.diagnostics.errorCount > 0);
  const candidate = index.edges.find((e) => e.type === "calls");
  assert.equal(candidate.resolution, "Candidate");
});
