import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createSourceSnapshot } from "../../releases/2.9.1/plugins/ainvil/core/source-snapshot.mjs";
import { canonicalProject, writeJsonAtomic } from "../../releases/2.9.1/plugins/ainvil/core/index-store.mjs";
import { createProductionIndexLinks } from "../../releases/2.9.1/plugins/ainvil/core/production-index-links.mjs";

test("source snapshots are deterministic and include package/version changes", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "ainvil-snapshot-"));
  t.after(async () => { assert.equal(path.dirname(root), path.resolve(tmpdir())); assert.ok(path.basename(root).startsWith("ainvil-snapshot-")); await rm(root, { recursive: true, force: true }); });
  await mkdir(path.join(root, "Packages"));
  const index = { projectRoot: root, files: { "Assets/B.cs": { hash: "b" }, "Assets/A.cs": { hash: "a" } } };
  const first = await createSourceSnapshot(index);
  assert.equal(first.files["Packages/manifest.json"], null);
  const reordered = await createSourceSnapshot({ ...index, files: { "Assets/A.cs": { hash: "a" }, "Assets/B.cs": { hash: "b" } } });
  assert.equal(first.sourceVersion, reordered.sourceVersion);
  await writeFile(path.join(root, "Packages/manifest.json"), '{"dependencies":{"input":"1"}}');
  const changed = await createSourceSnapshot(index);
  assert.notEqual(changed.sourceVersion, first.sourceVersion);
  index.files["Assets/A.cs"].hash = "new";
  assert.notEqual((await createSourceSnapshot(index)).sourceVersion, changed.sourceVersion);
});

test("production-index view exposes missing requirements and stale associations without promoting state", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "ainvil-snapshot-"));
  t.after(async () => { assert.equal(path.dirname(root), path.resolve(tmpdir())); assert.ok(path.basename(root).startsWith("ainvil-snapshot-")); await rm(root, { recursive: true, force: true }); });
  const projectRoot = await canonicalProject(root), storePath = path.join(root, "index.json");
  await writeJsonAtomic(storePath, { schemaVersion: "1.0.0", projectRoot, files: { "Assets/A.cs": { hash: "current" } }, nodes: [] });
  await writeJsonAtomic(`${storePath}.semantic.json`, { schemaVersion: "1.0.0", projectRoot, records: [
    { symbolId: "symbol:A", file: "Assets/A.cs", sourceHash: "old", sourceKind: "Inferred", requirementIds: ["REQ-KNOWN", "REQ-MISSING"] }
  ] });
  const graph = { graphId: "test", nodes: [{ id: "REQ-KNOWN", type: "Requirement", status: "Confirmed" }] };
  const original = JSON.stringify(graph);
  const result = await createProductionIndexLinks({ projectRoot, storePath, graph });
  assert.equal(result.rows.find((item) => item.requirementId === "REQ-KNOWN").status, "Needs refresh");
  assert.equal(result.rows.find((item) => item.requirementId === "REQ-MISSING").status, "Missing requirement");
  assert.equal(JSON.stringify(graph), original);
});
