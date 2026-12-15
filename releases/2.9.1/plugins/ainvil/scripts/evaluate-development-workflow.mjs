import { writeArtifact } from "../core/artifact-io.mjs";
import { mkdtemp, readFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { resolveAInvilPath } from "../core/ainvil-paths.mjs";

const at = process.argv.indexOf("--projects");
const projects = at < 0 ? [] : process.argv.slice(at + 1).filter((value) => !value.startsWith("--"));
if (!projects.length) throw new Error("Usage: evaluate-development-workflow.mjs --projects <UnityProject1> <UnityProject2> ...");
const folder = await mkdtemp(path.join(tmpdir(), "ainvil-workflow-evaluation-"));
const report = { schemaVersion: "1.0.0", startedAt: new Date().toISOString(), workspaceRoot: folder, projects: [],
  limitations: ["Single cold and warm CLI trial per project; not a statistical benchmark.", "Synthetic annotations test search plumbing, not the accuracy of inferred game semantics.", "No LLM token/cost reduction, gameplay quality or CCGS/Autopilot superiority is established.", "Existing Unity project source files are read-only in this evaluation."] };
const cli = resolveAInvilPath("cli/ainvil-cli.mjs");
for (let i = 0; i < projects.length; i++) {
  const project = path.resolve(projects[i]), workspace = path.join(folder, `project-${i}`);
  const run = (command, args = []) => JSON.parse(execFileSync(process.execPath, [cli, command, ...args, "--project", project, "--workspace", workspace],
    { windowsHide: true, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, timeout: 180000, env: { ...process.env, AINVIL_WORKSPACE: "", AINVIL_PROJECT_PATH: "" } }));
  run("workspace-init"); const setup = run("workspace-check");
  const coldStart = performance.now(), cold = run("index-build"), coldMs = performance.now() - coldStart;
  const store = path.join(workspace, "index/project-index.json"), index = JSON.parse(await readFile(store, "utf8"));
  const warmStart = performance.now(), warm = run("index-build"), warmMs = performance.now() - warmStart;
  const node = index.nodes.find((item) => item.kind === "Method" && item.file.endsWith(".cs")) || index.nodes.find((item) => item.id.startsWith("symbol:"));
  if (!node) throw new Error(`No symbol found in ${project}`);
  const metadata = { symbolId: node.id, file: node.file, sourceHash: node.sourceHash,
    purpose: "Evaluation-only synthetic semantic search annotation", searchTerms: ["검증검색표식"], requirementIds: ["REQ-EVAL-SEMANTIC-001"], sourceKind: "Inferred" };
  const metadataFile = path.join(workspace, "meaning.json"); await writeArtifact(metadataFile, JSON.stringify(metadata));
  run("meaning-add", ["--file", metadataFile]);
  const context = run("index-search", ["--query", "검증검색표식", "--max-chars", "6000"]);
  const impact = run("index-impact", ["--symbol", node.id]);
  const links = run("index-trace");
  const refresh = run("artifact-task", ["--type", "RefreshIndex", "--apply"]);
  const retrieved = run("artifact-task", ["--type", "RetrieveContext", "--query", "검증검색표식", "--apply"]);
  let sourceUnchanged = true;
  for (const [file, entry] of Object.entries(index.files)) {
    if (createHash("sha256").update(await readFile(path.join(project, file))).digest("hex") !== entry.hash) sourceUnchanged = false;
  }
  const row = { project, setupReady: setup.ready, coldMs, warmMs, coldStatistics: cold.statistics, warmStatistics: warm.statistics,
    files: cold.files, nodes: cold.nodes, edges: cold.edges, compilerDiagnostics: index.analysis.diagnostics,
    contextChars: JSON.stringify(context).length, contextBudget: 6000,
    semanticSymbolFound: context.results.some((item) => item.symbolId === node.id), impactCandidates: impact.affectedIds.length,
    missingRequirementDisclosed: links.rows.some((item) => item.requirementId === "REQ-EVAL-SEMANTIC-001" && item.status === "Missing requirement"),
    refreshStatus: refresh.executionRecord.status, retrieveStatus: retrieved.executionRecord.status, sourceFilesUnchanged: sourceUnchanged };
  row.passed = row.setupReady && row.semanticSymbolFound && row.missingRequirementDisclosed && row.contextChars <= 6000 && !warm.statistics.analyzerRan
    && row.refreshStatus === "Succeeded" && row.retrieveStatus === "Succeeded" && sourceUnchanged;
  report.projects.push(row);
  console.log(JSON.stringify({ project, passed: row.passed, files: row.files, nodes: row.nodes, edges: row.edges, coldMs, warmMs }));
}
report.finishedAt = new Date().toISOString(); report.passed = report.projects.every((item) => item.passed);
const output = resolveAInvilPath("reports/development/multi_project_evaluation.json");
await mkdir(path.dirname(output), { recursive: true }); await writeArtifact(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Report: ${output}`);
if (!report.passed) process.exitCode = 1;
