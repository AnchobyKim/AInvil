import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { loadProjectIndex, assertInside, sourceHash, portable, writeJsonAtomic } from "./index-store.mjs";

const semanticPath = (storePath) => `${storePath}.semantic.json`;

async function currentSource(root, relative) {
  const file = assertInside(root, relative);
  const actual = await realpath(file);
  const rel = path.relative(root, actual);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("Source symlink escapes the project.");
  const bytes = await readFile(actual);
  return { hash: sourceHash(bytes), text: bytes.toString("utf8") };
}

export async function loadSemanticMetadata({ projectRoot, storePath }) {
  const index = await loadProjectIndex({ projectRoot, storePath });
  try {
    const data = JSON.parse(await readFile(semanticPath(storePath), "utf8"));
    if (data.schemaVersion !== "1.0.0" || data.projectRoot !== index.projectRoot || !Array.isArray(data.records)) throw new Error("Semantic metadata belongs to another project or an unsupported schema.");
    return data;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { schemaVersion: "1.0.0", projectRoot: index.projectRoot, records: [] };
  }
}

export async function recordSemanticMetadata({ projectRoot, storePath, record }) {
  const index = await loadProjectIndex({ projectRoot, storePath });
  if (!record || typeof record !== "object") throw new Error("A semantic record is required.");
  const node = index.nodes.find((n) => n.id === record.symbolId);
  const file = record.file || node?.file;
  if (!node || !file || !(node.file === file || node.locations?.some((l) => l.file === file))) throw new Error("Semantic record must reference an indexed symbol and its source file.");
  if (typeof record.purpose !== "string" || !record.purpose.trim() || record.purpose.length > 1200) throw new Error("purpose must contain 1–1200 characters.");
  if (!Array.isArray(record.searchTerms) || record.searchTerms.length > 32 || record.searchTerms.some((s) => typeof s !== "string" || !s.trim() || s.length > 120)) throw new Error("searchTerms must be an array of at most 32 short strings.");
  if (!Array.isArray(record.requirementIds) || !record.requirementIds.length || record.requirementIds.some((id) => typeof id !== "string" || !/^REQ-[A-Za-z0-9-]+$/.test(id))) throw new Error("At least one valid REQ-* requirement link is required.");
  for (const [field, prefix] of [["taskIds", "TASK"], ["acceptanceIds", "AC"]]) if (record[field] !== undefined && (!Array.isArray(record[field]) || record[field].length > 100 || record[field].some((id) => typeof id !== "string" || !new RegExp(`^${prefix}-[A-Za-z0-9-]+$`).test(id)))) throw new Error(`${field} must contain valid ${prefix}-* IDs.`);
  if (record.invariants !== undefined && (!Array.isArray(record.invariants) || record.invariants.length > 30 || record.invariants.some((v) => typeof v !== "string" || !v.trim() || v.length > 500))) throw new Error("invariants must contain at most 30 concise strings.");
  if (!["Inferred", "Declared", "Observed"].includes(record.sourceKind)) throw new Error("sourceKind must be Inferred, Declared or Observed.");
  const refs = record.evidenceRefs || [];
  if (!Array.isArray(refs) || refs.some((r) => typeof r !== "string" || !r.trim())) throw new Error("evidenceRefs must contain non-empty references.");
  if (record.sourceKind !== "Inferred" && !refs.length) throw new Error("Declared and Observed annotations require provenance references; annotations do not certify runtime behavior.");
  const source = await currentSource(index.projectRoot, file);
  if (record.sourceHash !== index.files[file]?.hash || record.sourceHash !== source.hash) throw new Error("Semantic source hash is stale. Reindex and reread the source before recording meaning.");
  const metadata = await loadSemanticMetadata({ projectRoot, storePath });
  const id = sourceHash(`${record.symbolId}|${file}`).slice(0, 24);
  const previous = metadata.records.find((r) => r.id === id);
  const saved = {
    id, symbolId: record.symbolId, file, sourceHash: source.hash,
    purpose: record.purpose.trim(), searchTerms: [...new Set(record.searchTerms)],
    requirementIds: [...new Set(record.requirementIds)], sourceKind: record.sourceKind,
    taskIds: [...new Set(record.taskIds ?? previous?.taskIds ?? [])], acceptanceIds: [...new Set(record.acceptanceIds ?? previous?.acceptanceIds ?? [])], invariants: [...new Set(record.invariants ?? previous?.invariants ?? [])],
    evidenceRefs: [...new Set(refs)], designNotes: typeof record.designNotes === "string" ? record.designNotes.slice(0, 2400) : "",
    producer: "Codex", createdAt: previous?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString(),
    limitations: ["Search annotation only; does not override confirmed design or certify runtime behavior."]
  };
  metadata.records = [...metadata.records.filter((r) => r.id !== id), saved];
  await writeJsonAtomic(semanticPath(storePath), metadata);
  return saved;
}

const tokens = (value) => [...new Set(String(value).toLocaleLowerCase().match(/[\p{L}\p{N}_-]+/gu) || [])];
function scoreText(queryTokens, text) {
  const lower = text.toLocaleLowerCase();
  return queryTokens.reduce((score, token) => score + (lower.includes(token) ? 1 : 0), 0);
}

export async function queryProjectIndex({ projectRoot, storePath, query, maxChars = 12000, maxResults = 8, hops = 1 }) {
  if (typeof query !== "string" || !query.trim() || query.length > 400) throw new Error("query must contain 1–400 characters.");
  if (!Number.isInteger(maxChars) || maxChars < 512 || maxChars > 100000) throw new Error("maxChars must be between 512 and 100000.");
  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 30 || !Number.isInteger(hops) || hops < 0 || hops > 2) throw new Error("maxResults must be 1–30 and hops 0–2.");
  const index = await loadProjectIndex({ projectRoot, storePath });
  const semantic = await loadSemanticMetadata({ projectRoot, storePath });
  const cache = new Map();
  const read = (file) => {
    if (!cache.has(file)) cache.set(file, currentSource(index.projectRoot, file).catch(() => null));
    return cache.get(file);
  };
  const currentMetadata = new Map(); let staleMetadataCount = 0;
  for (const record of semantic.records) {
    const source = await read(record.file);
    if (!source || source.hash !== record.sourceHash || index.files[record.file]?.hash !== record.sourceHash) { staleMetadataCount++; continue; }
    currentMetadata.set(record.symbolId, record);
  }
  const queryTokens = tokens(query);
  const ranked = index.nodes.map((node) => {
    const meaning = currentMetadata.get(node.id);
    const nameScore = scoreText(queryTokens, `${node.id} ${node.name} ${node.file}`);
    const semanticScore = meaning ? scoreText(queryTokens, `${meaning.purpose} ${meaning.searchTerms.join(" ")} ${meaning.requirementIds.join(" ")} ${(meaning.taskIds || []).join(" ")} ${(meaning.acceptanceIds || []).join(" ")} ${(meaning.invariants || []).join(" ")} ${meaning.designNotes}`) : 0;
    return { node, meaning, score: nameScore * 3 + semanticScore * 2 };
  }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score || a.node.id.localeCompare(b.node.id));
  // Text fallback supports symbols whose names are unknown without calling an embedding model.
  if (!ranked.length) {
    for (const [file] of Object.entries(index.files)) {
      if (!/\.(cs|inputactions|asmdef|json)$/.test(file)) continue;
      const source = await read(file); if (!source) continue;
      const score = scoreText(queryTokens, source.text);
      if (score) ranked.push({ node: index.nodes.find((n) => n.id === `file:${file}`), score, meaning: null });
    }
    ranked.sort((a, b) => b.score - a.score);
  }
  const result = { schemaVersion: "1.0.0", query, results: [], neighbors: [], truncated: false, staleMetadataCount,
    limitations: ["Lexical/semantic-annotation retrieval, not vector similarity.", "Candidate edges may be incorrect; dynamic dependencies may be absent.", "Source excerpts are verified at read time; reread before editing."] };
  const fits = () => JSON.stringify(result).length <= maxChars;
  if (!fits()) throw new Error("maxChars is too small for the query and result envelope.");
  const seen = new Set();
  for (const hit of ranked) {
    if (result.results.length >= maxResults) { result.truncated = true; break; }
    if (!hit.node) continue;
    const source = await read(hit.node.file);
    if (!source) continue;
    const from = Math.max(1, (hit.node.line || 1) - 2);
    const lines = source.text.split(/\r?\n/);
    const excerpt = lines.slice(from - 1, Math.min(lines.length, Math.max(from + 8, hit.node.endLine || from + 8))).join("\n").slice(0, 1800);
    const entry = { symbolId: hit.node.id, file: hit.node.file, line: from, sourceHash: source.hash,
      staleIndex: source.hash !== hit.node.sourceHash, score: hit.score, excerpt,
      meaning: hit.meaning ? { purpose: hit.meaning.purpose, sourceKind: hit.meaning.sourceKind, requirementIds: hit.meaning.requirementIds,
        taskIds: hit.meaning.taskIds || [], acceptanceIds: hit.meaning.acceptanceIds || [], invariants: hit.meaning.invariants || [] } : null };
    const key = `${entry.file}:${entry.line}`; if (seen.has(key)) continue;
    result.results.push(entry);
    if (!fits()) { result.results.pop(); result.truncated = true; continue; }
    seen.add(key);
  }
  let frontier = new Set(result.results.filter((r) => !r.staleIndex).map((r) => r.symbolId));
  const visited = new Set(frontier), edgeSeen = new Set();
  const byId = new Map(index.nodes.map((node) => [node.id, node]));
  outer: for (let h = 0; h < hops; h++) {
    const next = new Set();
    for (const edge of index.edges) if (frontier.has(edge.from) || frontier.has(edge.to)) {
      const key = `${edge.from}|${edge.to}|${edge.type}|${edge.file}|${edge.line}`; if (edgeSeen.has(key)) continue;
      const source = await read(edge.file); if (!source || source.hash !== index.files[edge.file]?.hash) continue;
      let currentEndpoints = true;
      for (const endpoint of [edge.from, edge.to]) {
        const endpointNode = byId.get(endpoint); if (!endpointNode) continue;
        const endpointSource = await read(endpointNode.file);
        if (!endpointSource || endpointSource.hash !== index.files[endpointNode.file]?.hash) { currentEndpoints = false; break; }
      }
      if (!currentEndpoints) continue;
      result.neighbors.push(edge);
      if (!fits()) { result.neighbors.pop(); result.truncated = true; break outer; }
      edgeSeen.add(key);
      for (const id of [edge.from, edge.to]) if (!visited.has(id)) { next.add(id); visited.add(id); }
    }
    frontier = next;
  }
  // The boolean may grow by one character when changed from true to false; enforce the final serialization.
  while (!fits() && result.neighbors.length) result.neighbors.pop();
  while (!fits() && result.results.length) result.results.pop();
  return result;
}

export async function inspectIndexImpact({ projectRoot, storePath, symbolId, maxNodes = 200 }) {
  const index = await loadProjectIndex({ projectRoot, storePath });
  if (!index.nodes.some((n) => n.id === symbolId)) throw new Error("Unknown symbolId.");
  if (!Number.isInteger(maxNodes) || maxNodes < 1 || maxNodes > 2000) throw new Error("maxNodes must be 1–2000.");
  const affected = new Set([symbolId]); const edges = []; let frontier = [symbolId];
  while (frontier.length && affected.size < maxNodes) {
    const next = [];
    for (const edge of index.edges) if (frontier.includes(edge.to) && !affected.has(edge.from)) {
      affected.add(edge.from); next.push(edge.from); edges.push(edge); if (affected.size >= maxNodes) break;
    }
    frontier = next;
  }
  const semantic = await loadSemanticMetadata({ projectRoot, storePath });
  const annotations = semantic.records.filter((r) => affected.has(r.symbolId));
  const staleFiles = [];
  for (const file of new Set(index.nodes.filter((n) => affected.has(n.id)).map((n) => n.file))) {
    const source = await currentSource(index.projectRoot, file).catch(() => null);
    if (!source || source.hash !== index.files[file]?.hash) staleFiles.push(file);
  }
  return { symbolId, affectedIds: [...affected], edges, requirementCandidates: [...new Set(annotations.flatMap((r) => r.requirementIds))],
    staleFiles, truncated: affected.size >= maxNodes,
    limitations: ["Impact candidates only; no automatic evidence invalidation or validation promotion.", "Missing/dynamic dependencies and stale annotations require review."] };
}
