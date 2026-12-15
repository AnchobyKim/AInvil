import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

export async function createSourceSnapshot(index) {
  const files = Object.fromEntries(Object.entries(index.files).map(([file, value]) => [file, value.hash]));
  for (const file of ["Packages/manifest.json", "Packages/packages-lock.json", "ProjectSettings/ProjectVersion.txt"]) {
    try { files[file] = createHash("sha256").update(await readFile(path.join(index.projectRoot, file))).digest("hex"); }
    catch (error) { if (error.code !== "ENOENT") throw error; files[file] = null; }
  }
  const ordered = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
  const sourceVersion = createHash("sha256").update(JSON.stringify({ projectRoot: index.projectRoot, files: ordered })).digest("hex");
  return { schemaVersion: "1.0.0", projectRoot: index.projectRoot, sourceVersion, files: ordered,
    limitations: ["Snapshot covers indexed project files and package/version manifests; excluded external package internals and runtime-generated state require separate verification."] };
}
