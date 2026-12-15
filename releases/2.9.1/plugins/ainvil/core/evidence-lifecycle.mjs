import { readFile, readdir, realpath, access } from "node:fs/promises";
import path from "node:path";
import { semanticWorkspace } from "./semantic-lifecycle.mjs";
import { normalizeProjectPath } from "./validation-coverage.mjs";
import { writeArtifact } from "./artifact-io.mjs";

export function assessEvidenceCurrentness({ evidence, currentSnapshot, projectId, workspaceInstanceId, environmentSnapshot = null, impactCandidates = [] }) {
  if (!evidence || !currentSnapshot) throw new Error("Evidence and current source snapshot are required");
  const observedVersion = evidence.sourceVersion || evidence.sourceSnapshot?.after || evidence.sourceSnapshot?.sourceVersion || evidence.inputSnapshot?.sourceVersion;
  const observedFiles = evidence.sourceSnapshot?.files;
  let freshness = "Unknown", reason = "Historical record has no comparable source snapshot";
  const foreign = projectId && evidence.projectId && evidence.projectId !== projectId
    || evidence.unityProjectPath && currentSnapshot.projectRoot && normalizeProjectPath(evidence.unityProjectPath) !== normalizeProjectPath(currentSnapshot.projectRoot) && !(projectId && evidence.projectId === projectId);
  if (foreign) { freshness = "Unknown"; reason = "Evidence project does not match current logical project/checkout"; }
  else if (observedVersion) { freshness = observedVersion === currentSnapshot.sourceVersion ? "Current" : "Stale"; reason = freshness === "Current" ? "Source version matches" : "Source version changed"; }
  else if (observedFiles && currentSnapshot.files) {
    freshness = Object.keys(observedFiles).length && Object.entries(observedFiles).every(([file, hash]) => currentSnapshot.files[file] === hash) ? "Current" : "Stale";
    reason = "Compared explicitly scoped source files; does not establish unrecorded dependencies";
  }
  const environmentFreshness = environmentSnapshot && evidence.environmentSnapshot
    ? JSON.stringify(environmentSnapshot) === JSON.stringify(evidence.environmentSnapshot) ? "Current" : "Stale" : "Unknown";
  return { evidenceId: evidence.evidenceId ?? null, outcome: evidence.status ?? evidence.outcome ?? "Unknown", freshness, reason, environmentFreshness,
    workspaceChanged: Boolean(workspaceInstanceId && evidence.workspaceInstanceId && workspaceInstanceId !== evidence.workspaceInstanceId),
    impact: impactCandidates.length ? "Candidate" : "Unknown", impactCandidates,
    sourceApplicable: freshness === "Current", reusableAsCurrentRuntimeProof: freshness === "Current" && environmentFreshness === "Current" && !foreign,
    limitations: ["Assessment preserves the original verdict and does not promote validation", "Missing/dynamic dependencies remain unknown; a new checkout alone neither validates nor invalidates historical proof"] };
}

export async function assessProjectEvidence(options) {
  const c = await semanticWorkspace(options), records = [], currentSnapshot = options.currentSnapshot;
  if (!currentSnapshot) throw new Error("Supply a current source snapshot");
  const directory = path.join(c.workspaceRoot, "validation/evidence");
  const physicalRoot = await realpath(c.workspaceRoot), physicalDirectory = await realpath(directory);
  if (!inside(physicalRoot, physicalDirectory)) throw new Error("Evidence directory escapes workspace");
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const file = path.join(directory, entry.name);
    if (!inside(physicalRoot, await realpath(file))) throw new Error("Evidence file escapes workspace");
    const evidence = JSON.parse(await readFile(file, "utf8"));
    const assessment = assessEvidenceCurrentness({ ...options, ...c, evidence, currentSnapshot });
    const missingEvidenceRefs = [];
    const refs = [...(evidence.evidenceRefs || []), evidence.observations?.playtestReportPath].filter((ref) => typeof ref === "string");
    for (const ref of refs) {
      const match = /^(project|workspace):(.+)$/.exec(ref);
      const base = match?.[1] === "project" ? c.projectRoot : c.workspaceRoot;
      const target = match ? path.resolve(base, match[2]) : path.isAbsolute(ref) ? ref : path.resolve(base, ref);
      if (!inside(c.workspaceRoot, target) && !inside(c.projectRoot, target)) { missingEvidenceRefs.push({ ref, status: "OutOfScope" }); continue; }
      try { await access(target); } catch (e) { if (e.code !== "ENOENT") throw e; missingEvidenceRefs.push({ ref, status: "MissingEvidence" }); }
    }
    records.push({ file: entry.name, ...assessment, missingEvidenceRefs, reusableAsCurrentRuntimeProof: assessment.reusableAsCurrentRuntimeProof && missingEvidenceRefs.length === 0 });
  }
  const report = { schemaVersion: "1.0.0", projectRoot: c.projectRoot, sourceVersion: currentSnapshot.sourceVersion, assessedAt: new Date().toISOString(), records, originalEvidenceModified: false };
  if (options.write !== false) await writeArtifact(path.join(c.workspaceRoot, "reports/evidence_currentness.json"), `${JSON.stringify(report, null, 2)}\n`);
  return report;
}
function inside(root, file) { const rel = path.relative(root, file); return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel); }
