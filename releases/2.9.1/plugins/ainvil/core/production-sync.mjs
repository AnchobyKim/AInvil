import { readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { buildProjectIndex, canonicalProject, sourceHash } from "./index-store.mjs";
import { loadSemanticMetadata } from "./retrieval.mjs";
import { semanticWorkspace, withSemanticWorkspaceLock } from "./semantic-lifecycle.mjs";
import { createSourceSnapshot } from "./source-snapshot.mjs";
import { normalizeProjectPath } from "./validation-coverage.mjs";
import { writeArtifact } from "./artifact-io.mjs";

const tag = "ProductionIndexSync";
const key = (prefix, value) => `${prefix}-${sourceHash(value).slice(0, 24)}`;
const graphLevels = new Set(["Not Checked", "Document Review", "Static Analysis", "Unity Inspection", "Compile Verified", "Play Mode Verified", "Visual Verified", "Runtime Tested", "User Confirmed"]);

export const syncProductionGraph = (options) => withSemanticWorkspaceLock(options, () => syncProductionGraphUnlocked(options), "production-sync");

async function syncProductionGraphUnlocked(options) {
  const settings = await semanticWorkspace(options);
  const graphPath = path.join(settings.workspaceRoot, "state/production_state_graph.json");
  const graph = JSON.parse(await readFile(graphPath, "utf8"));
  if (graph.schemaVersion !== "1.0.0" || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) throw new Error("Invalid production graph.");
  const previous = await optionalJson(path.join(settings.workspaceRoot, "memory/production-sync.json"));
  if (previous && previous.projectRoot !== settings.projectRoot) throw new Error("Production sync journal belongs to another project.");
  const { index } = await (options.indexBuilder || buildProjectIndex)(settings);
  const snapshot = await createSourceSnapshot(index), metadata = await loadSemanticMetadata(settings);
  const changedFiles = diffFiles(previous?.snapshot?.files || snapshot.files, snapshot.files);
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const targets = new Map(), warnings = [], links = [], evidenceRecords = await readEvidence(settings.workspaceRoot);
  const nodes = [...graph.nodes], edges = [...graph.edges];
  const upsertNode = (node) => { const at = nodes.findIndex((item) => item.id === node.id); if (at < 0) nodes.push(node); else if (nodes[at].metadata?.producer === tag) nodes[at] = { ...nodes[at], ...node }; else throw new Error(`Generated node ID collision: ${node.id}`); byId.set(node.id, node); };
  const upsertEdge = (edge) => { const at = edges.findIndex((item) => item.id === edge.id); if (at < 0) edges.push(edge); else if (edges[at].id.startsWith("EDGE-IndexSync-")) edges[at] = edge; else throw new Error(`Generated edge ID collision: ${edge.id}`); };
  const edge = (type, from, to, summary) => upsertEdge({ id: key("EDGE-IndexSync", `${type}|${from}|${to}`), type, from, to, status: "Implemented", summary });
  const targetFor = (node) => {
    if (targets.has(node.id)) return targets.get(node.id);
    const id = key("TARGET-INDEX", node.id);
    upsertNode({ id, type: "UnityTarget", title: node.display || node.name || node.id,
      summary: "Indexed source artifact; existence does not establish that a requirement or player behavior is implemented.", status: "Implemented", owner: "Unity Agent",
      refs: [{ kind: node.kind === "UnityObject" || node.kind === "File" ? "Indexed asset/source" : "Indexed symbol", path: node.file }],
      metadata: { producer: tag, indexNodeId: node.id, file: node.file, sourceHash: node.sourceHash, kind: node.kind, sourceState: "Present", projectRoot: settings.projectRoot } });
    targets.set(node.id, id); return id;
  };
  const requiredMetadata = metadata.records.filter((record) => record.requirementIds?.length);
  for (const record of requiredMetadata) {
    const indexed = index.nodes.find((node) => node.id === record.symbolId);
    if (!indexed || indexed.sourceHash !== record.sourceHash) { warnings.push({ code: "StaleSemanticLink", symbolId: record.symbolId, file: record.file }); continue; }
    const targetId = targetFor(indexed);
    for (const [field, expectedType] of [["taskIds", "ImplementationTask"], ["acceptanceIds", "AcceptanceCriterion"]]) {
      for (const id of record[field] || []) {
        if (byId.get(id)?.type === expectedType) edge("maps_to", id, targetId, "Explicit Codex semantic association; does not promote implementation or acceptance status.");
        else warnings.push({ code: "MissingSemanticAssociation", field, id, symbolId: record.symbolId });
      }
    }
    for (const requirementId of record.requirementIds) {
      const requirement = byId.get(requirementId);
      if (requirement?.type !== "Requirement") { warnings.push({ code: "MissingRequirement", requirementId, symbolId: record.symbolId }); continue; }
      edge("maps_to", requirementId, targetId, "Semantic requirement association; does not change requirement status.");
      for (const taskEdge of graph.edges.filter((item) => item.type === "implements" && item.to === requirementId && byId.get(item.from)?.type === "ImplementationTask")) {
        edge("maps_to", taskEdge.from, targetId, "Existing implementation task mapped to indexed source.");
      }
      links.push({ requirementId, targetId, symbolId: record.symbolId });
    }
  }
  // Add the connected saved dependency neighborhood without treating candidate edges as facts.
  const seeds = new Set(targets.keys());
  for (const relationship of index.edges.filter((item) => item.resolution === "Resolved" && (seeds.has(item.from) || seeds.has(item.to)))) {
    const from = index.nodes.find((node) => node.id === relationship.from), to = index.nodes.find((node) => node.id === relationship.to);
    if (from && to) edge("depends_on", targetFor(from), targetFor(to), `Saved/static ${relationship.type}; dynamic dependencies may be absent.`);
  }
  for (const node of nodes.filter((item) => item.metadata?.producer === tag && item.type === "UnityTarget")) {
    const current = index.nodes.find((item) => item.id === node.metadata.indexNodeId);
    if (!current) { node.status = "Stale"; node.metadata = { ...node.metadata, sourceState: "Removed" }; }
    else if (node.metadata.sourceHash !== current.sourceHash) { node.status = "Stale"; node.metadata = { ...node.metadata, sourceState: "Changed", currentSourceHash: current.sourceHash }; }
  }
  const impactedFiles = impactFiles(index, changedFiles), revalidation = [], now = new Date().toISOString();
  for (const item of evidenceRecords) {
    const record = item.data, project = record.unityProjectPath || record.provenance?.projectPath;
    let evidenceProject;
    try { if (project) evidenceProject = await canonicalProject(project.replace(/[\\/]Assets[\\/]?$/i, "")); } catch { /* Foreign/missing retained project cannot be identified. */ }
    if (normalizeProjectPath(evidenceProject) !== normalizeProjectPath(settings.projectRoot)) { warnings.push({ code: "EvidenceProjectUnknownOrDifferent", path: item.relative }); continue; }
    const evidenceId = key("EVID-INDEXSYNC", `${item.relative}|${sourceHash(item.raw)}`);
    const level = graphLevels.has(record.validationLevel) ? record.validationLevel : record.track === "PlayerInput" || record.runtimeVerified ? "Runtime Tested" : "Not Checked";
    upsertNode({ id: evidenceId, type: "ValidationEvidence", title: record.evidenceId || record.scenarioId || item.relative,
      summary: "Recorded evidence imported for traceability; production requirements and validated status are not promoted.",
      status: "Implemented", owner: "Input Agent", validationLevel: level,
      refs: [{ kind: "Recorded validation evidence", path: item.relative }],
      metadata: { producer: tag, artifactHash: sourceHash(item.raw), recordedStatus: record.status || record.outcome || "Unknown", projectRoot: settings.projectRoot } });
    for (const acceptanceId of record.acceptanceIds || []) if (byId.get(acceptanceId)?.type === "AcceptanceCriterion") edge("validates", evidenceId, acceptanceId, "Recorded evidence relation; assess outcome, input route and source scope separately.");
    for (const requirementId of record.requirementIds || []) for (const link of links.filter((link) => link.requirementId === requirementId)) edge("maps_to", evidenceId, link.targetId, "Recorded requirement scope associated with implementation target.");
    let testedFiles = record.sourceSnapshot?.files || record.sourceFiles || null;
    const snapshotPath = record.sourceSnapshot?.path;
    if (!testedFiles && snapshotPath) {
      const absolute = path.resolve(settings.workspaceRoot, snapshotPath), relative = path.relative(settings.workspaceRoot, absolute);
      if (relative.startsWith("..") || path.isAbsolute(relative)) warnings.push({ code: "SnapshotOutsideWorkspace", path: item.relative });
      else {
        let physical;
        try { physical = await realpath(absolute); } catch (error) { if (error.code !== "ENOENT") throw error; }
        const physicalRelative = physical && path.relative(await realpath(settings.workspaceRoot), physical);
        if (physicalRelative && (physicalRelative.startsWith("..") || path.isAbsolute(physicalRelative))) warnings.push({ code: "SnapshotOutsideWorkspace", path: item.relative });
        else testedFiles = (await optionalJson(absolute))?.files || null;
      }
    }
    const mismatched = testedFiles ? Object.keys(testedFiles).filter((file) => testedFiles[file] !== snapshot.files[file]).sort() : [];
    const dependencyChanges = testedFiles ? changedFiles.filter((file) => !Object.hasOwn(testedFiles, file)
      && impactFiles(index, [file]).some((affected) => Object.hasOwn(testedFiles, affected))) : [];
    const associatedFiles = [...new Set([
      ...links.filter((link) => (record.requirementIds || []).includes(link.requirementId)).map((link) => byId.get(link.targetId)?.metadata.file),
      ...metadata.records.filter((annotation) => annotation.requirementIds?.some((id) => (record.requirementIds || []).includes(id))).map((annotation) => annotation.file),
      ...graph.edges.filter((relationship) => relationship.type === "maps_to" && (record.requirementIds || []).includes(relationship.from))
        .map((relationship) => byId.get(relationship.to)?.metadata?.file)
    ].filter(Boolean))];
    if (!testedFiles) warnings.push({ code: "EvidenceSourceUnversioned", path: item.relative, requirementScope: record.requirementIds || [] });
    const unknownButAffected = !testedFiles && associatedFiles.some((file) => impactedFiles.includes(file));
    if (!mismatched.length && !dependencyChanges.length && !unknownButAffected) continue;
    const scopedChanges = testedFiles ? [...new Set([...mismatched, ...dependencyChanges])].sort() : associatedFiles.filter((file) => impactedFiles.includes(file));
    const id = key("NA-Revalidate", item.relative), reason = mismatched.length ? "Tested source snapshot differs from current indexed source."
      : dependencyChanges.length ? "A known static dependency of tested source changed outside the recorded snapshot scope."
      : "A linked source/dependency changed; retained evidence has no comparable source snapshot.";
    upsertNode({ id, type: "NextAction", title: `Revalidate ${record.scenarioId || record.evidenceId || item.relative}`, status: "Planned", owner: "Input Agent",
      summary: reason, refs: [{ kind: "Evidence requiring review", path: item.relative }],
      nextAction: { actionId: id, title: "Review changed scope and rerun affected acceptance checks", owner: "Input Agent", status: "Planned", reason, referencesNodeId: evidenceId, requiredValidationLevel: level },
      metadata: { producer: tag, evidencePath: item.relative, currentSourceVersion: snapshot.sourceVersion,
        changedFiles: scopedChanges, snapshotComparable: Boolean(testedFiles), dependencyScopeIncomplete: Boolean(dependencyChanges.length) } });
    edge("next_step_for", id, evidenceId, "Source-change revalidation candidate; no evidence file was modified.");
    revalidation.push({ actionId: id, evidencePath: item.relative, changedFiles: scopedChanges, reason });
  }
  const result = { schemaVersion: "1.0.0", projectRoot: settings.projectRoot, generatedAt: now, sourceVersion: snapshot.sourceVersion,
    changedFiles, impactedFiles, links, revalidation, warnings,
    limitations: ["Static/saved relationships and semantic associations are incomplete; absence of a candidate does not prove no impact.", "Source-of-truth design and historical evidence were not rewritten or promoted."] };
  await writeArtifact(graphPath, `${JSON.stringify({ ...graph, nodes, edges, updatedAt: now }, null, 2)}\n`);
  await writeArtifact(path.join(settings.workspaceRoot, "memory/production-sync.json"), `${JSON.stringify({ schemaVersion: "1.0.0", projectRoot: settings.projectRoot, snapshot, lastReport: result }, null, 2)}\n`);
  await writeArtifact(path.join(settings.workspaceRoot, "reports/production_index_sync.json"), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

function diffFiles(before, after) { return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((file) => before[file] !== after[file]).sort(); }
function impactFiles(index, changedFiles) {
  const affected = new Set(changedFiles), affectedNodes = new Set(index.nodes.filter((node) => affected.has(node.file)).map((node) => node.id));
  let changed = true;
  while (changed) { changed = false; for (const edge of index.edges) if (edge.resolution === "Resolved" && affectedNodes.has(edge.to) && !affectedNodes.has(edge.from)) { affectedNodes.add(edge.from); const node = index.nodes.find((node) => node.id === edge.from); if (node) affected.add(node.file); changed = true; } }
  return [...affected].sort();
}
async function readEvidence(workspaceRoot) {
  const records = [];
  for (const dir of ["validation/evidence", "playtests"]) {
    let files; try { files = await readdir(path.join(workspaceRoot, dir)); } catch (error) { if (error.code === "ENOENT") continue; throw error; }
    for (const file of files.filter((name) => name.endsWith("-latest.json"))) { const relative = `${dir}/${file}`, raw = await readFile(path.join(workspaceRoot, relative), "utf8"); records.push({ relative, raw, data: JSON.parse(raw) }); }
  }
  return records;
}
async function optionalJson(file) { try { return JSON.parse(await readFile(file, "utf8")); } catch (error) { if (error.code !== "ENOENT") throw error; return null; } }
