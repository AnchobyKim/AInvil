import { readdir, readFile, realpath } from "node:fs/promises";
import { writeArtifact } from "./artifact-io.mjs";
import path from "node:path";
import { createHash } from "node:crypto";
import { analyzeCSharp } from "./index-roslyn.mjs";

const excluded = new Set(["Library", "Temp", "obj", "bin", "Logs", "UserSettings", ".git", ".ainvil", "Build", "Builds", "node_modules", "Packages"]);
const extensions = new Set([".cs", ".meta", ".unity", ".prefab", ".asset", ".inputactions", ".asmdef", ".json"]);
export const sourceHash = (value) => createHash("sha256").update(value).digest("hex");
export const portable = (value) => value.replaceAll("\\", "/");

export async function canonicalProject(projectRoot) {
  if (!projectRoot) throw new Error("projectRoot is required.");
  return portable(await realpath(path.resolve(projectRoot)));
}

async function physicalOutputPath(file) {
  try { return await realpath(file); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    const parent = path.dirname(file);
    if (parent === file) throw error;
    return path.join(await physicalOutputPath(parent), path.basename(file));
  }
}

export function assertInside(projectRoot, relativePath) {
  if (typeof relativePath !== "string" || path.isAbsolute(relativePath)) throw new Error("Expected a project-relative path.");
  const absolute = path.resolve(projectRoot, relativePath);
  const relative = path.relative(projectRoot, absolute);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Source path escapes the project.");
  return absolute;
}

export async function writeJsonAtomic(file, value) {
  await writeArtifact(file, `${JSON.stringify(value, null, 2)}\n`);
}

export async function loadProjectIndex({ projectRoot, storePath }) {
  if (!storePath) throw new Error("storePath is required; indices must be scoped to a workspace.");
  const root = await canonicalProject(projectRoot);
  const index = JSON.parse(await readFile(storePath, "utf8"));
  if (index.schemaVersion !== "1.0.0" || index.projectRoot !== root) throw new Error("Index belongs to another project or an unsupported schema.");
  return index;
}

async function scan(root, maxFileBytes, excludedOutputs, excludedRoots) {
  const files = {}, skipped = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const absolute = path.join(dir, entry.name);
      if (excludedRoots.some((folder) => absolute === folder || absolute.startsWith(`${folder}${path.sep}`))) continue;
      const rel = portable(path.relative(root, absolute));
      if (excludedOutputs.has(portable(absolute))) continue;
      if (entry.isSymbolicLink()) { skipped.push({ file: rel, reason: "SymbolicLink" }); continue; }
      if (entry.isDirectory()) { if (!excluded.has(entry.name) && !entry.name.startsWith(".")) await walk(absolute); continue; }
      if (!entry.isFile() || !extensions.has(path.extname(entry.name).toLowerCase())) continue;
      const { stat } = await import("node:fs/promises");
      if ((await stat(absolute)).size > maxFileBytes) { skipped.push({ file: rel, reason: "SizeLimit" }); continue; }
      const bytes = await readFile(absolute);
      if (bytes.includes(0)) { skipped.push({ file: rel, reason: "Binary" }); continue; }
      files[rel] = { hash: sourceHash(bytes), size: bytes.length, text: bytes.toString("utf8"), kind: path.extname(rel).slice(1) };
    }
  }
  await walk(root);
  return { files, skipped };
}

export async function buildProjectIndex({ projectRoot, storePath, maxFileBytes = 2 * 1024 * 1024, excludedRoots = [] }) {
  const started = performance.now();
  const root = await canonicalProject(projectRoot);
  if (!storePath) throw new Error("storePath is required.");
  // Never place generated indexing artifacts into Unity's imported Assets tree.
  const outputPath = await physicalOutputPath(path.resolve(storePath));
  const relativeStore = portable(path.relative(root, outputPath));
  if (/^Assets(?:\/|$)/i.test(relativeStore)) throw new Error("Store index outside Unity Assets.");
  let previous = null;
  try { previous = await loadProjectIndex({ projectRoot: root, storePath }); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const excludedFolders = await Promise.all(excludedRoots.map((folder) => physicalOutputPath(path.resolve(folder))));
  if (excludedFolders.some((folder) => portable(folder) === root)) throw new Error("The project source root cannot also be its operational workspace.");
  const { files, skipped } = await scan(root, maxFileBytes, new Set([portable(outputPath), portable(`${outputPath}.semantic.json`)]), excludedFolders);
  const changed = Object.keys(files).filter((p) => files[p].hash !== previous?.files?.[p]?.hash);
  const deleted = Object.keys(previous?.files || {}).filter((p) => !files[p]);
  if (!changed.length && !deleted.length && previous) return { index: previous, statistics: { changed: 0, deleted: 0, reused: Object.keys(files).length, analyzerRan: false, elapsedMs: performance.now() - started } };
  const csChanged = [...changed, ...deleted].some((p) => p.endsWith(".cs"));
  const analysis = !previous || csChanged
    ? await analyzeCSharp(Object.keys(files).filter((p) => p.endsWith(".cs")).map((p) => path.join(root, p)))
    : previous.analysis;
  for (const file of Object.keys(files).filter((p) => p.endsWith(".cs"))) {
    if (sourceHash(await readFile(path.join(root, file))) !== files[file].hash) throw new Error(`Source changed during analysis: ${file}. Retry indexing.`);
  }
  const nodes = new Map(), edges = [], addEdge = (edge) => edges.push(edge);
  for (const [file, data] of Object.entries(files)) nodes.set(`file:${file}`, { id: `file:${file}`, kind: "File", name: path.basename(file), file, line: 1, sourceHash: data.hash });
  for (const symbol of analysis.symbols) {
    const file = portable(path.relative(root, symbol.file));
    const id = `symbol:${symbol.id}`;
    const entry = { ...symbol, id, file, sourceHash: files[file]?.hash, resolution: "Declared", locations: [{ file, line: symbol.line, endLine: symbol.endLine }] };
    const existing = nodes.get(id);
    if (existing) existing.locations.push(...entry.locations); else nodes.set(id, entry);
    addEdge({ from: `file:${file}`, to: id, type: "defines", resolution: "Resolved", file, line: symbol.line });
  }
  const byName = new Map();
  for (const n of nodes.values()) if (n.kind !== "File") byName.set(n.name, [...(byName.get(n.name) || []), n.id]);
  for (const edge of analysis.edges) {
    const file = portable(path.relative(root, edge.file));
    const from = `symbol:${edge.from}`;
    if (!nodes.has(from)) continue;
    if (edge.resolution === "Resolved" && nodes.has(`symbol:${edge.to}`)) addEdge({ ...edge, from, to: `symbol:${edge.to}`, file });
    else if (edge.resolution === "Unresolved") {
      const name = edge.to.replace(/^unresolved:/, "");
      for (const to of (byName.get(name) || []).slice(0, 8)) addEdge({ ...edge, from, to, file, resolution: "Candidate", reason: "Compiler could not resolve call; name match only." });
    }
  }
  const guids = new Map();
  for (const [file, data] of Object.entries(files)) if (file.endsWith(".meta")) {
    const guid = /^guid:\s*([a-f0-9]{32})\s*$/im.exec(data.text)?.[1]?.toLowerCase();
    const target = file.slice(0, -5);
    if (guid && files[target]) guids.set(guid, [...(guids.get(guid) || []), target]);
  }
  const objectsByFile = new Map();
  for (const [file, data] of Object.entries(files)) if (["unity", "prefab", "asset"].includes(data.kind)) {
    const headers = [...data.text.matchAll(/^--- !u!(\d+) &(-?\d+)/gm)];
    const blocks = []; let cursor = 0, line = 1;
    for (let i = 0; i < headers.length; i++) {
      const header = headers[i];
      line += data.text.slice(cursor, header.index).split("\n").length - 1; cursor = header.index;
      const text = data.text.slice(header.index, headers[i + 1]?.index ?? data.text.length);
      const id = `assetobj:${file}#${header[2]}`;
      const unityType = ({ 1: "GameObject", 4: "Transform", 114: "MonoBehaviourOrScriptableObject", 224: "RectTransform" })[header[1]] || `ClassID${header[1]}`;
      nodes.set(id, { id, kind: "UnityObject", name: /^\s*m_Name:\s*(.*)$/m.exec(text)?.[1]?.trim() || `${unityType}#${header[2]}`,
        file, line, sourceHash: data.hash, fileId: header[2], unityClassId: Number(header[1]), unityType, resolution: "SavedSerialization" });
      blocks.push({ id, fileId: header[2], classId: Number(header[1]), start: header.index, text, line });
      addEdge({ from: `file:${file}`, to: id, type: "contains", resolution: "Resolved", file, line });
    }
    objectsByFile.set(file, blocks);
  }
  for (const [file, data] of Object.entries(files)) if (["unity", "prefab", "asset"].includes(data.kind)) {
    const blocks = objectsByFile.get(file) || [];
    const objectIds = new Set(blocks.map((b) => b.fileId));
    for (const block of blocks) {
      for (const [key, type] of [["m_GameObject", "attachedTo"], ["m_Father", "parent"]]) {
        const target = new RegExp(`${key}:\\s*\\{fileID:\\s*(-?\\d+)`).exec(block.text)?.[1];
        if (target && target !== "0" && objectIds.has(target)) addEdge({ from: block.id, to: `assetobj:${file}#${target}`, type, resolution: "Resolved", file, line: block.line });
      }
      if (block.classId === 1) for (const match of block.text.matchAll(/component:\s*\{fileID:\s*(-?\d+)/g)) {
        if (objectIds.has(match[1])) addEdge({ from: block.id, to: `assetobj:${file}#${match[1]}`, type: "hasComponent", resolution: "Resolved", file, line: block.line });
      }
    }
    let position = 0, currentLine = 1;
    let blockIndex = 0;
    for (const match of data.text.matchAll(/\{fileID:\s*(-?\d+)(?:,\s*guid:\s*([a-f0-9]{32}))?[^}]*\}/gi)) {
      const [, fileId, guid] = match;
      if (fileId === "0") continue;
      currentLine += data.text.slice(position, match.index).split("\n").length - 1;
      position = match.index;
      const line = currentLine;
      while (blockIndex + 1 < blocks.length && blocks[blockIndex + 1].start <= match.index) blockIndex++;
      const owner = blocks[blockIndex]?.start <= match.index ? blocks[blockIndex].id : `file:${file}`;
      const targets = guid ? guids.get(guid.toLowerCase()) || [] : objectIds.has(fileId) ? [file] : [];
      if (!targets.length) addEdge({ from: `file:${file}`, to: `unresolved:${guid || file}:${fileId}`, type: "assetReference", resolution: "Unresolved", file, line, fileId, guid: guid || null });
      for (const target of targets) {
        addEdge({ from: `file:${file}`, to: `file:${target}`, type: "assetReference", resolution: targets.length === 1 ? "Resolved" : "Candidate", file, line, fileId, guid: guid || null });
        const exactObject = `assetobj:${target}#${fileId}`;
        addEdge({ from: owner, to: nodes.has(exactObject) ? exactObject : `file:${target}`, type: "serializedReference", resolution: targets.length === 1 ? "Resolved" : "Candidate", file, line, fileId, guid: guid || null });
      }
    }
  }
  const uniqueEdges = [...new Map(edges.map((e) => [`${e.from}|${e.to}|${e.type}|${e.file}|${e.line}`, e])).values()];
  const index = {
    schemaVersion: "1.0.0", projectRoot: root, generatedAt: new Date().toISOString(),
    files: Object.fromEntries(Object.entries(files).map(([p, f]) => [p, { hash: f.hash, size: f.size, kind: f.kind }])),
    nodes: [...nodes.values()], edges: uniqueEdges, analysis,
    limitations: ["Not a Unity compile check or runtime observation.", "Unity/package assemblies are not loaded; unresolved calls are candidates, not exact dependencies.", "Reflection, runtime events, package internals and asset loading by string may be absent.", "Serialized references are observed in saved files, not confirmed as effective runtime wiring."],
    skipped
  };
  await writeJsonAtomic(storePath, index);
  return { index, statistics: { changed: changed.length, deleted: deleted.length, reused: Object.keys(files).length - changed.length, analyzerRan: !previous || csChanged, elapsedMs: performance.now() - started } };
}
