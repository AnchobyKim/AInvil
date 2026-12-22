import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { writeArtifact } from "../../releases/2.9.1/plugins/ainvil/core/artifact-io.mjs";

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "ainvil-artifact-"));
  t.after(async () => { assert.equal(path.dirname(root), path.resolve(tmpdir())); assert.ok(path.basename(root).startsWith("ainvil-artifact-")); await rm(root, { recursive: true, force: true }); });
  return root;
}

test("report readers see complete old or new JSON while artifacts are replaced", async (t) => {
  const root = await fixture(t), file = path.join(root, "report.json");
  await writeArtifact(file, JSON.stringify({ version: 0, payload: "old" }));
  let done = false, reads = 0;
  const reader = (async () => {
    while (!done) { const value = JSON.parse(await readFile(file, "utf8")); assert.equal(typeof value.version, "number"); reads++; }
  })();
  try { for (let version = 1; version <= 8; version++) await writeArtifact(file, JSON.stringify({ version, payload: "new".repeat(2000) })); }
  finally { done = true; await reader; }
  assert.ok(reads > 0);
  assert.equal(JSON.parse(await readFile(file)).version, 8);
  assert.deepEqual((await readdir(root)).filter((name) => name.endsWith(".tmp")), []);
});

test("failed publication preserves an existing destination and removes scratch output", async (t) => {
  const root = await fixture(t), destination = path.join(root, "directory");
  await mkdir(destination);
  await assert.rejects(writeArtifact(destination, "cannot replace a directory"));
  assert.deepEqual((await readdir(root)).filter((name) => name.endsWith(".tmp")), []);
  assert.deepEqual(await readdir(destination), []);
});
