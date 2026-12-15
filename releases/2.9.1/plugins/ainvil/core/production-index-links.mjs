import { loadProjectIndex } from "./index-store.mjs";
import { loadSemanticMetadata } from "./retrieval.mjs";

// A derived view only: annotations are not authority to rewrite production requirements.
export async function createProductionIndexLinks({ projectRoot, storePath, graph }) {
  const index = await loadProjectIndex({ projectRoot, storePath });
  const metadata = await loadSemanticMetadata({ projectRoot, storePath });
  const requirements = new Set((graph?.nodes || []).filter((node) => node.type === "Requirement").map((node) => node.id));
  const rows = metadata.records.flatMap((record) => record.requirementIds.map((requirementId) => ({
    requirementId, requirementExists: requirements.has(requirementId), symbolId: record.symbolId, file: record.file,
    sourceHash: record.sourceHash, sourceKind: record.sourceKind,
    staleIndex: index.files[record.file]?.hash !== record.sourceHash,
    status: !requirements.has(requirementId) ? "Missing requirement" : index.files[record.file]?.hash !== record.sourceHash ? "Needs refresh" : "Linked"
  })));
  return { schemaVersion: "1.0.0", projectRoot: index.projectRoot, graphId: graph?.graphId || null, rows,
    limitations: ["Derived requirement-to-symbol links only. A Linked row is not implementation or validation proof.", "Use index-search to check current source hashes; this view compares saved index/metadata versions."] };
}
