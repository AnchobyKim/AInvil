#!/usr/bin/env node
import { encoded, note } from "../core/phase1-observation.mjs";
import { writeArtifact } from "../core/artifact-io.mjs";
import { executeAutomation, maxAutomationRequestBytes } from "../core/automation.mjs";
import { publishPlaytestEvidence } from "../core/playtest-publication.mjs";
import { createStoredVisualReviewer } from "../core/visual-review.mjs";
import { spawn } from "node:child_process";
import path from "node:path";
import {
  existsAInvilArtifact,
  findLatestAInvilFile,
  loadBenchmarkCases,
  loadKpiArtifacts,
  loadProductionIntelligenceReport,
  loadProductionStateGraph,
  loadReviewRecords,
  loadWorkflowExecutionRecords,
  loadValidationEvidence,
  loadJsonArtifact
} from "../core/loaders.mjs";
import {
  formatFinding,
  formatNode,
  formatRelativePath,
  formatRisk,
  summarizeBenchmarks,
  summarizeGraph,
  summarizeHealth,
  summarizeIntelligenceReport,
  summarizeKpi,
  summarizeReviews,
  summarizeStatus,
  summarizeValidationCoverage
} from "../core/summaries.mjs";
import { checkRequiredArtifacts } from "../core/artifact-checks.mjs";
import { pluginRoot, projectRoot, workspaceRoot, relativeAInvilPath, resolveAInvilPath, isExplicitWorkspaceAdoption } from "../core/ainvil-paths.mjs";
import { initializeProjectWorkspace, inspectProjectWorkspace, migrateLegacyWorkspace } from "../core/workspace-isolation.mjs";
import { normalizeProjectPath } from "../core/validation-coverage.mjs";
import { readFile, mkdir } from "node:fs/promises";
import { buildProjectIndex, canonicalProject } from "../core/index-store.mjs";
import { recordSemanticMetadata, queryProjectIndex, inspectIndexImpact } from "../core/retrieval.mjs";
import { resolveWorkflowPolicy } from "../core/workflow-policy.mjs";
import { validateProductionHandoff } from "../core/production-handoff.mjs";
import { createLocalArtifactTransition } from "../core/artifact-transitions.mjs";
import { runPlaytest, validatePlaytestSpec } from "../core/playtest-harness.mjs";
import { createUnityPlaytestAdapter } from "../core/playtest-unity-adapter.mjs";
import { createSourceSnapshot } from "../core/source-snapshot.mjs";
import { createProductionIndexLinks } from "../core/production-index-links.mjs";
import { createWorkflowRuntimeReport } from "../core/workflow-report.mjs";
import { createWorkflowTransitionPlan } from "../core/workflow-transitions.mjs";
import { createWorkflowTransitionApproval } from "../core/workflow-approvals.mjs";
import { executeApprovedTransition } from "../core/workflow-executor.mjs";
import { runGuardedWorkflowRuntime } from "../core/workflow-runtime.mjs";
import { createTraceabilityView } from "../core/traceability-view.mjs";
import { createProjectDashboard } from "../core/project-dashboard.mjs";
import { createSyncReport } from "../core/sync-report.mjs";
import { runOnboardingDoctor } from "../core/workspace-manager.mjs";
import { createReleaseReadinessReport } from "../core/release-readiness.mjs";
import { auditGameRelease } from "../core/game-release-security.mjs";
import { createInitialProductionGraph, createProductizationStatusReport } from "../core/productization-status.mjs";
import { evaluateProductionCoreReview } from "../core/production-core-review.mjs";
import { createRcBaselineManifest } from "../core/rc-baseline.mjs";
import { runUnityValidationPreflight, writeCompileBlockedEvidence, writeCompileGateReport } from "../core/unity-compile-gate.mjs";
import { evaluateOperationalRuntimeEvidence, isPrimaryEvidenceRecord } from "../core/validation-coverage.mjs";
import { inspectPlatformDeployment } from "../core/platform-freeze.mjs";

const command = process.argv[2] || "help";

async function printRcVersion() {
  const { name,version }=JSON.parse(await readFile(new URL("../.codex-plugin/plugin.json",import.meta.url),"utf8"));
  console.log(JSON.stringify({name,version,node:process.version}));
}
const commands = new Map([
  ["--version",printRcVersion],["version",printRcVersion],
  ["automation", runAutomation],
  ["deployment-check", runDeploymentCheck],
  ["help", showHelp],
  ["status", showStatus],
  ["graph", showGraph],
  ["intelligence", showIntelligence],
  ["reviews", showReviews],
  ["benchmark", showBenchmark],
  ["kpi", showKpi],
  ["workflow", showWorkflow],
  ["transitions", showTransitions],
  ["approvals", showApprovals],
  ["executions", showExecutions],
  ["evidence", showEvidence],
  ["evidence-coverage", showEvidenceCoverage],
  ["workspace-init", initializeWorkspace],
  ["workspace-check", checkWorkspace],
  ["workspace-migrate", migrateWorkspace],
  ["index-build", buildIndex],
  ["index-search", searchIndex],
  ["index-impact", showIndexImpact],
  ["index-trace", showIndexTrace],
  ["meaning-add", addMeaning],
  ["workflow-policy", showWorkflowPolicy],
  ["handoff-check", checkHandoff],
  ["artifact-task", runArtifactTask],
  ["playtest-check", checkPlaytest],
  ["playtest-run", executePlaytest],
  ["traceability", showTraceability],
  ["dashboard", showDashboard],
  ["sync", showSync],
  ["productization", showProductization],
  ["init-production-graph", initProductionGraph],
  ["gate", showGate],
  ["review", showReviewEvaluation],
  ["release", showRelease],
  ["release-security", showReleaseSecurity],
  ["rc", showRcBaseline],
  ["regression", runRegression],
  ["compile-check", runCompileCheck],
  ["execute-transition", runTransitionExecution],
  ["execute", runRuntime],
  ["doctor", runDoctor]
]);

if (!commands.has(command)) {
  console.error(`Unknown command: ${command}`);
  console.error("Run: node plugins/ainvil/cli/ainvil-cli.mjs help");
  process.exit(1);
}

if (workspaceRoot && projectRoot && !isExplicitWorkspaceAdoption) {
  const selected = await loadJsonArtifact("state/workspace_manifest.json");
  if (selected.exists && normalizeProjectPath(await canonicalProject(selected.data.unityProjectPath)) !== normalizeProjectPath(await canonicalProject(projectRoot))) {
    throw new Error("Selected workspace belongs to a different project.");
  }
}
if (workspaceRoot) process.env.AINVIL_WORKSPACE = workspaceRoot;
if (projectRoot) process.env.AINVIL_PROJECT_PATH = projectRoot;
await commands.get(command)();

async function requestFromStdin() {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > maxAutomationRequestBytes) throw new Error("Automation request exceeds 4 MiB.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function runAutomation() {
  note("cli-call");
  const inline = valueOption("--request");
  const stdin = process.argv.includes("--stdin");
  if (stdin && (inline || process.argv.includes("--file"))) throw new Error("Select one automation input source.");
  const request = stdin ? await requestFromStdin() : inline ? JSON.parse(inline) : await jsonOption();
  const selectedProject = valueOption("--project") || projectRoot;
  if (!selectedProject) throw new Error("automation requires --project or AINVIL_PROJECT_PATH");
  const selectedWorkspace = valueOption("--workspace") || workspaceRoot || path.join(selectedProject, ".ainvil");
  const selection = { projectRoot: path.resolve(selectedProject), workspaceRoot: path.resolve(selectedWorkspace) };
  if (request.action === "meaning-watch") {
    const controller = new AbortController(), stop = () => controller.abort();
    process.once("SIGINT", stop); process.once("SIGTERM", stop);
    try { await executeAutomation(request, selection, { signal: controller.signal, onRefresh: (value) => console.log(encoded("cli-json", JSON.stringify(value))) }); }
    finally { process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop); }
    return;
  }
  console.log(encoded("cli-json", JSON.stringify(await executeAutomation(request, selection), null, 2)));
}

async function runDeploymentCheck() {
  const referenceRoot = valueOption("--reference");
  const installedRoot = valueOption("--installed");
  const report = await inspectPlatformDeployment({
    referenceRoot: referenceRoot ? path.resolve(referenceRoot) : undefined,
    installedRoot: installedRoot ? path.resolve(installedRoot) : undefined
  });
  console.log(JSON.stringify(report, null, 2));
  if (process.argv.includes("--require-match") && report.status !== "Match") process.exitCode = 1;
}

function showHelp() {
  console.log(`AInvil CLI Prototype

Usage:
  node plugins/ainvil/cli/ainvil-cli.mjs <command>

Commands:
  automation    Run durable lifecycle, pipeline, knowledge, visual, experiment or setup action with --file <JSON> or --request <JSON>.
  --version         Read version from this plugin. Developer regression requires separate developer files.\n  deployment-check  Compare an installed package with --reference <pluginRoot> and optional --installed <pluginRoot>. Use --require-match to fail on drift.
  status        Summarize current project state.
  graph         Validate references and summarize the Production State Graph.
  intelligence  Read the Production Intelligence Report.
  reviews       Summarize review records.
  benchmark     Summarize benchmark datasets and report availability.
  kpi           Summarize KPI framework and dashboard availability.
  workflow      Generate an in-memory Workflow Runtime Report summary.
  transitions   Generate an in-memory Workflow Transition Plan summary.
  approvals     Generate an in-memory Workflow Transition Approval summary.
  executions    List workflow execution records.
  evidence      List validation evidence records.
  evidence-coverage  Inspect evidence scope and runtime eligibility without writes; supports --json.
  workspace-init  Initialize isolated state with --project <UnityProject> [--workspace <Directory>].
  workspace-check  Check isolated setup without live Unity access; supports --json.
  workspace-migrate  Copy matching legacy artifacts without overwriting target records.
  index-build    Index local code and Unity assets for --project.
  index-search   Retrieve bounded context with --query, --max-chars, --max-results, --hops.
  index-impact   Find change-impact candidates with --symbol <SymbolId>.
  index-trace    Link saved semantic records to current production requirement IDs.
  meaning-add    Add Codex-authored semantic metadata with --file <JSON>.
  workflow-policy  Resolve --mode, --risk, --system and comma-separated --domains.
  handoff-check  Validate a handoff packet with --file <JSON>.
  artifact-task Execute a bounded --type task; dry-run unless --apply.
  playtest-check Validate a scenario contract with --file <JSON> without Unity.
  playtest-run   Run --file against selected project; --enter-play-mode opts into entry.
  traceability  Show generated or in-memory traceability view.
  dashboard     Show generated or in-memory project dashboard.
  sync          Show generated or in-memory sync report.
  productization  Generate and show productization/E2E status.
  init-production-graph  Reset state/production_state_graph.json to the operational AInvil productization graph.
  gate          Show Production Core gate decision.
  review        Reevaluate the Production Core review against current evidence.
  release       Generate and show the launch readiness decision.
  release-security  Inventory --package <dir>. For verification also pass --file <JSON>, --evidence-root <dir> and --source-digest <SHA-256>.
  rc            Generate and show the Core Release Candidate baseline manifest.
  regression    Run the offline regression suite. Pass --live-smoke, --product-mvp, --procedural, --visual, --space-quality, --compile-gate-safety, --playability, or --build for live/product gates.
  compile-check Run Unity compile gate and block Play Mode validation when compile errors exist.
  execute-transition  Execute or dry-run a guarded transition. Use --transition <id> and optional --apply.
  execute       Run guarded workflow synchronization and persist runtime artifacts.
  doctor        Run onboarding health checks and write workspace/doctor reports.

Most commands are read-only. The doctor command writes state/workspace_manifest.json and reports/onboarding_doctor_report.json. The productization command writes reports/productization_status_report.*. The execute command writes workflow reports, a run record, generated dashboard/traceability views, and a graph next-action sync. It does not modify Unity or promote validation without evidence.`);
}

async function selectedProjectOptions() {
  const existing = await loadJsonArtifact("state/workspace_manifest.json");
  const selectedProject = projectRoot || existing.data?.unityProjectPath;
  if (!workspaceRoot || !selectedProject) throw new Error("Use --project <UnityProject> or --workspace <Directory> with an initialized manifest.");
  return { projectRoot: selectedProject, workspaceRoot };
}

async function initializeWorkspace() {
  const result = await initializeProjectWorkspace(await selectedProjectOptions());
  console.log(JSON.stringify(result, null, 2));
}

function valueOption(name, fallback = undefined) {
  const at = process.argv.indexOf(name);
  if (at < 0) return fallback;
  const value = process.argv[at + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value.`);
  return value;
}

async function indexOptions() {
  const selected = await selectedProjectOptions();
  const inspected = await inspectProjectWorkspace(selected);
  if (!inspected.ready) throw new Error("Initialize the selected project with workspace-init before indexing or searching.");
  return { projectRoot: selected.projectRoot, storePath: resolveAInvilPath("index/project-index.json"), excludedRoots: [selected.workspaceRoot] };
}

async function buildIndex() {
  const { index, statistics } = await buildProjectIndex(await indexOptions());
  console.log(JSON.stringify(process.argv.includes("--full") ? { index, statistics } : { schemaVersion: index.schemaVersion,
    projectRoot: index.projectRoot, statistics, files: Object.keys(index.files).length,
    nodes: index.nodes.length, edges: index.edges.length, limitations: index.limitations }, null, 2));
}

async function searchIndex() {
  console.log(JSON.stringify(await queryProjectIndex({ ...await indexOptions(), query: valueOption("--query", ""),
    maxChars: Number(valueOption("--max-chars", "12000")), maxResults: Number(valueOption("--max-results", "8")), hops: Number(valueOption("--hops", "1")) })));
}

async function showIndexImpact() {
  console.log(JSON.stringify(await inspectIndexImpact({ ...await indexOptions(), symbolId: valueOption("--symbol", "") }), null, 2));
}

async function showIndexTrace() {
  const graph = await loadProductionStateGraph();
  console.log(JSON.stringify(await createProductionIndexLinks({ ...await indexOptions(), graph: graph.data }), null, 2));
}

async function jsonOption() {
  const file = valueOption("--file");
  if (!file) throw new Error("--file <JSON> is required.");
  return JSON.parse(await readFile(path.resolve(file), "utf8"));
}

async function addMeaning() {
  console.log(JSON.stringify(await recordSemanticMetadata({ ...await indexOptions(), record: await jsonOption() }), null, 2));
}

async function selectedPolicy() {
  const config = await loadJsonArtifact("state/workflow_policy.json");
  return resolveWorkflowPolicy({ ...config.data, mode: valueOption("--mode", config.data?.mode || "standard") }, {
    risk: valueOption("--risk", "medium"), system: valueOption("--system"),
    domains: valueOption("--domains", "").split(",").filter(Boolean), requiresInput: process.argv.includes("--requires-input"),
    visual: process.argv.includes("--visual"), kind: valueOption("--kind", "code")
  });
}

async function showWorkflowPolicy() {
  const policy = await selectedPolicy();
  if (process.argv.includes("--save")) {
    await selectedProjectOptions();
    const existing = await loadJsonArtifact("state/workflow_policy.json");
    const config = { mode: existing.data?.mode || "standard", systemOverrides: { ...existing.data?.systemOverrides } };
    const system = valueOption("--system");
    if (system) config.systemOverrides[system] = { mode: policy.requestedMode };
    else config.mode = policy.requestedMode;
    const file = resolveAInvilPath("state/workflow_policy.json");
    await mkdir(path.dirname(file), { recursive: true }); await writeArtifact(file, `${JSON.stringify(config, null, 2)}\n`);
    policy.savedPolicyPath = file;
  }
  console.log(JSON.stringify(policy, null, 2));
}

async function checkHandoff() {
  const result = validateProductionHandoff(await jsonOption(), await selectedPolicy());
  console.log(JSON.stringify(result, null, 2));
  if (!result.valid) process.exitCode = 1;
}

async function runArtifactTask() {
  const selected = await selectedProjectOptions();
  const local = createLocalArtifactTransition({ type: valueOption("--type"), projectRoot: selected.projectRoot,
    query: valueOption("--query", ""), packet: valueOption("--file") ? await jsonOption() : null,
    maxChars: Number(valueOption("--max-chars", "12000")) });
  const apply = process.argv.includes("--apply");
  const result = await executeApprovedTransition({ ...local, mode: apply ? "apply" : "dryRun", allowMutations: apply });
  console.log(JSON.stringify(result, null, 2));
  if (["Blocked", "Failed"].includes(result.executionRecord.status)) process.exitCode = 1;
}

async function checkPlaytest() {
  const errors = validatePlaytestSpec(await jsonOption());
  const result = { valid: errors.length === 0, errors };
  console.log(JSON.stringify(result, null, 2));
  if (!result.valid) process.exitCode = 1;
}

async function executePlaytest() {
  const selected = await selectedProjectOptions();
  const spec = await jsonOption();
  const errors = validatePlaytestSpec(spec);
  if (errors.length) throw new Error(errors.join("\n"));
  const indexSettings = await indexOptions();
  const before = await createSourceSnapshot((await buildProjectIndex(indexSettings)).index);
  const inputPath = valueOption("--input-driver");
  const adapter = createUnityPlaytestAdapter({ expectedProjectPath: selected.projectRoot,
    sourceVersion: before.sourceVersion,
    exitPlayMode: !process.argv.includes("--keep-play-mode"),
    enterPlayMode: process.argv.includes("--enter-play-mode"),
    inputDriver: inputPath ? { targetPath: inputPath } : null });
  const previous = valueOption("--resume") ? JSON.parse(await readFile(path.resolve(valueOption("--resume")), "utf8")) : null;
  if (previous && previous.provenance?.sourceVersion !== before.sourceVersion) throw new Error("Cannot resume after a source/package version change.");
    const visualRequestId = valueOption("--visual-review");
    const storedReviewer = visualRequestId ? await createStoredVisualReviewer({ ...selected, requestId: visualRequestId }) : null;
    const visualReviewer = storedReviewer ? async (args) => { const observation = await storedReviewer(args); if (observation.sourceVersion !== before.sourceVersion) throw new Error("Visual observation source is stale"); return observation; } : undefined;
    const report = await runPlaytest(spec, adapter, { continuation: previous?.continuation, visualReviewer });
  const after = await createSourceSnapshot((await buildProjectIndex(indexSettings)).index);
  report.sourceStateVerified = before.sourceVersion === after.sourceVersion;
  report.sourceSnapshot = { before: before.sourceVersion, after: after.sourceVersion, limitations: before.limitations };
  const snapshotPath = resolveAInvilPath("playtests/sources", `${before.sourceVersion}.json`);
  await mkdir(path.dirname(snapshotPath), { recursive: true });
  await writeArtifact(snapshotPath, `${JSON.stringify(before, null, 2)}\n`);
  report.sourceSnapshot.path = snapshotPath;
  if (!report.sourceStateVerified) {
    report.outcome = "Inconclusive"; report.failureClass = "SourceChanged";
    report.playerInputVerified = false; report.runtimeVerified = false;
  }
  const name = String(spec.scenarioId || "unknown").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 100);
  const output = resolveAInvilPath("playtests", `${name}-latest.json`);
  await mkdir(path.dirname(output), { recursive: true });
  await writeArtifact(output, `${JSON.stringify(report, null, 2)}\n`);
    const publication = await publishPlaytestEvidence({ ...selected, report, spec, snapshot: before });
    console.log(JSON.stringify({ path: output, report, publication }, null, 2));
  if (report.outcome !== "Passed") process.exitCode = 1;
}

async function checkWorkspace() {
  const result = await inspectProjectWorkspace(await selectedProjectOptions());
  console.log(JSON.stringify(result, null, 2));
  if (!result.ready) process.exitCode = 1;
}

async function migrateWorkspace() {
  console.log(JSON.stringify(await migrateLegacyWorkspace(await selectedProjectOptions()), null, 2));
}

async function showStatus() {
  const graph = await loadProductionStateGraph();
  const report = await loadProductionIntelligenceReport();
  const kpiDashboard = await findLatestAInvilFile("reports", /kpi.*\.(md|json)$/i);

  printHeader("AInvil Status");
  if (!graph.exists) {
    printMissing("Production State Graph", graph.path);
    return;
  }

  const summary = summarizeStatus(graph.data, report.exists ? report.data : null, kpiDashboard);
  printField("Project", summary.project);
  printField("Vision", formatNode(summary.vision));
  printField("Milestone", formatNode(summary.milestone));
  printField("Active feature", formatNode(summary.activeFeature));
  printField("Health", summarizeHealth(summary.healthSummary));
  printField("Blocked tasks", summary.blockedNodes.length ? `${summary.blockedNodes.length}` : "None found");
  printField("Next recommended action", summary.nextAction?.title || "Unknown");
  if (summary.nextAction?.reason) printField("Reason", summary.nextAction.reason);

  if (report.exists) {
    printField("Intelligence summary", summary.intelligenceSummary || "No summary");
    printField("Validation coverage", summarizeValidationCoverage(summary.validationCoverage));
  } else {
    printField("Intelligence summary", `Missing (${relativeAInvilPath(report.path)})`);
  }

  printField("KPI dashboard", summary.kpiDashboardPath ? formatRelativePath(summary.kpiDashboardPath) : "No KPI dashboard values found");
}

async function showGraph() {
  const graph = await loadProductionStateGraph();
  printHeader("Production State Graph");
  if (!graph.exists) {
    printMissing("Production State Graph", graph.path);
    return;
  }

  const summary = summarizeGraph(graph.data);
  printField("Graph ID", summary.graphId);
  printField("Nodes", `${summary.nodeCount}`);
  printCounts("Node counts by type", summary.nodeCountsByType);
  printField("Edges", `${summary.edgeCount}`);
  printCounts("Edge counts by type", summary.edgeCountsByType);
  printField("Invalid edge references", summary.invalidEdgeReferences.length ? `${summary.invalidEdgeReferences.length}` : "None found");
  for (const edge of summary.invalidEdgeReferences) {
    console.log(`  - ${edge.id || "(missing id)"}: ${edge.from} -> ${edge.to}`);
  }
  printField("Missing links", summary.missingLinks.length ? `${summary.missingLinks.length}` : "None found");
  for (const link of summary.missingLinks) console.log(`  - ${link}`);
  printField("Open questions", summary.openQuestions.length ? `${summary.openQuestions.length}` : "None found");
  for (const node of summary.openQuestions) console.log(`  - ${formatNode(node)}`);
  printField("Blocked nodes", summary.blockedNodes.length ? `${summary.blockedNodes.length}` : "None found");
  for (const node of summary.blockedNodes) console.log(`  - ${formatNode(node)}`);
}

async function showIntelligence() {
  const report = await loadProductionIntelligenceReport();
  printHeader("Production Intelligence");
  if (!report.exists) {
    printMissing("Production Intelligence Report", report.path);
    console.log("This CLI is read-only and will not generate the report.");
    return;
  }

  const summary = summarizeIntelligenceReport(report.data);
  printField("Report ID", summary.reportId);
  printField("Generated at", summary.generatedAt);
  printField("Summary", summary.summary);
  printList("Health", summary.health.map((item) => `${item.category}: ${item.status} - ${item.reason}`));
  printList("Coverage gaps", summary.coverageGaps.map(formatFinding));
  printList("Risks", summary.risks.map(formatFinding));
  printList("Recommendations", summary.recommendations.map((item) => `${item.recommendationId || "Recommendation"}: ${item.title || item.summary || item.reason || "No summary"}`));
  printField("Validation coverage", summarizeValidationCoverage(summary.validationCoverage));
}

async function showReviews() {
  const reviewFiles = await loadReviewRecords();
  printHeader("Review Records");
  if (reviewFiles.length === 0) {
    console.log("No review records found.");
    return;
  }

  const summary = summarizeReviews(reviewFiles);
  printField("Review records", `${summary.count}`);
  printCounts("Review count by type", summary.countsByType);
  printField("Pending reviews", `${summary.pending.length}`);
  printField("Changes requested", `${summary.changesRequested.length}`);
  printField("Approved reviews", `${summary.approved.length}`);
  printList("Major risks", summary.majorRisks.map(formatRisk));
}

async function showBenchmark() {
  const benchmarkFiles = await loadBenchmarkCases();
  const summary = summarizeBenchmarks(benchmarkFiles, {
    scoringRubricAvailable: await existsAInvilArtifact("templates/scoring_rubric.md"),
    benchmarkReportTemplateAvailable: await existsAInvilArtifact("templates/benchmark_report.md"),
    latestBenchmarkReportPath: await findLatestAInvilFile("benchmarks/reports", /\.(md|json)$/i)
  });

  printHeader("Capability Benchmark");
  printField("Benchmark cases", `${summary.count}`);
  printCounts("Case count by category", summary.countsByCategory);
  printList("Missing expected outputs", summary.missingExpectedOutputs);
  printField("Scoring rubric", summary.scoringRubricAvailable ? "Available" : "Missing");
  printField("Benchmark report template", summary.benchmarkReportTemplateAvailable ? "Available" : "Missing");
  printField("Latest benchmark report", summary.latestBenchmarkReportPath ? formatRelativePath(summary.latestBenchmarkReportPath) : "No benchmark report found");
}

async function showKpi() {
  const summary = summarizeKpi(await loadKpiArtifacts());
  printHeader("Studio KPI");
  printList("Known KPI categories", summary.categories);
  printField("Collection strategy", summary.collectionStrategyAvailable ? "Available" : "Missing");
  printField("Review process", summary.reviewProcessAvailable ? "Available" : "Missing");
  printField("Dashboard template", summary.dashboardTemplateAvailable ? "Available" : "Missing");
  printField("Dashboard values", summary.latestDashboardPath ? formatRelativePath(summary.latestDashboardPath) : "No KPI dashboard values found");
  printList("Available evidence sources", summary.evidenceSources);
  printList("Missing KPI data", summary.missingData);
}

async function showWorkflow() {
  const report = await createWorkflowRuntimeReport();
  printHeader("Workflow Runtime Report");
  printField("Report ID", report.reportId);
  printField("Generated at", report.generatedAt);
  printField("Current vision", report.currentState.currentVision ? `${report.currentState.currentVision.title} (${report.currentState.currentVision.nodeId})` : "Unknown");
  printField("Current milestone", report.currentState.currentMilestone ? `${report.currentState.currentMilestone.title} (${report.currentState.currentMilestone.nodeId})` : "Unknown");
  printField("Active feature", report.currentState.activeFeature ? `${report.currentState.activeFeature.title} (${report.currentState.activeFeature.nodeId})` : "Unknown");
  printField("Workflow blockers", `${report.workflowBlockers.length}`);
  printList("Top blockers", report.workflowBlockers.slice(0, 5).map((item) => `${item.kind}: ${item.summary}`));
  printField("Pending reviews", `${report.reviewStatus.pendingReviewIds.length}`);
  printField("Changes requested", `${report.reviewStatus.changesRequestedReviewIds.length}`);
  printField("Missing required reviews", `${report.reviewStatus.missingRequiredReviews.length}`);
  printField("Validation level gaps", `${report.validationStatus.validationLevelGaps.length}`);
  printField("Acceptance criteria without evidence", `${report.validationStatus.acceptanceCriteriaWithoutEvidence.length}`);
  printField("Benchmark report", report.benchmarkKpiStatus.latestBenchmarkReportAvailable ? report.benchmarkKpiStatus.latestBenchmarkReportPath : "Missing");
  printField("KPI dashboard", report.benchmarkKpiStatus.kpiDashboardAvailable ? report.benchmarkKpiStatus.kpiDashboardPath : "Missing");
  printField("Next action", report.nextAction.title);
  printField("Reason", report.nextAction.reason);
  printField("Suggested owner", report.nextAction.suggestedOwner);
  printField("Evidence status", report.nextAction.evidenceStatus);
}

async function showTransitions() {
  const plan = await createWorkflowTransitionPlan();
  const available = plan.transitionCandidates.filter((item) => item.status === "Available");
  const blocked = plan.transitionCandidates.filter((item) => item.status === "Blocked");
  const needsReview = plan.transitionCandidates.filter((item) => item.status === "Needs Review");
  printHeader("Workflow Transition Plan");
  printField("Plan ID", plan.planId);
  printField("Source report", plan.sourceReportId);
  printField("Execution allowed", `${plan.executionPolicy.executionAllowed}`);
  printField("Available transitions", `${available.length}`);
  printField("Blocked transitions", `${blocked.length}`);
  printField("Needs review", `${needsReview.length}`);
  printList("Available transition candidates", available.map(formatTransition));
  printList("Blocked transition candidates", blocked.map(formatTransition));
  printField("Safest next transition", plan.safestNextTransition.transitionType === "NoSafeTransition" ? "No safe transition available" : formatTransition(plan.safestNextTransition));
  printField("Reason", plan.safestNextTransition.reason);
}

async function showApprovals() {
  const approval = await createWorkflowTransitionApproval();
  const autoEligible = approval.approvalRecords.filter((item) => item.approvalClass === "AutoEligible");
  const approvalRequired = approval.approvalRecords.filter((item) => ["UserApprovalRequired", "ReviewRequired", "EvidenceRequired"].includes(item.approvalClass));
  const blocked = approval.approvalRecords.filter((item) => item.approvalClass === "Blocked");
  const forbidden = approval.approvalRecords.filter((item) => item.approvalClass === "Forbidden");
  printHeader("Workflow Transition Approval");
  printField("Approval ID", approval.approvalId);
  printField("Source plan", approval.sourcePlanId);
  printField("Execution allowed", `${approval.executionPolicy.executionAllowed}`);
  printCounts("Approval classes", approval.summary.byApprovalClass);
  printCounts("Execution readiness", approval.summary.byReadiness);
  printCounts("Safety levels", approval.summary.bySafetyLevel);
  printList("Auto-eligible transitions", autoEligible.map(formatApproval));
  printList("Approval-required transitions", approvalRequired.map(formatApproval));
  printList("Blocked transitions", blocked.map(formatApproval));
  printList("Forbidden transitions", forbidden.map(formatApproval));
  printField("Safest next approved action", approval.safestNextApprovedAction.transitionId);
  printField("Reason", approval.safestNextApprovedAction.reason);
  printField("User-facing message", approval.safestNextApprovedAction.userFacingMessage);
}

async function showExecutions() {
  const records = (await loadWorkflowExecutionRecords()).filter((item) => item.name !== "latest.json");
  printHeader("Workflow Executions");
  if (records.length === 0) {
    console.log("No workflow execution records found.");
    return;
  }
  printField("Records", `${records.length}`);
  for (const item of records.slice(-10)) {
    const record = item.data;
    console.log(`  - ${record.executionId}: ${record.status} ${record.transitionId} (${record.transitionType})`);
  }
}

async function showEvidence() {
  const records = await loadValidationEvidence();
  printHeader("Validation Evidence");
  printField("Records", `${records.length}`);
  for (const item of records) console.log(`  - ${item.data.evidenceId}: ${item.data.status} ${item.data.scenarioId} (${item.data.validationLevel})`);
}

async function showEvidenceCoverage() {
  const workspace = await loadJsonArtifact("state/workspace_manifest.json");
  const options = { expectedProjectPath: workspace.data?.unityProjectPath };
  const records = (await loadValidationEvidence()).map((item) => {
    const { coverage, ...runtimeGate } = evaluateOperationalRuntimeEvidence(item.data, options);
    if (!isPrimaryEvidenceRecord(item)) {
      runtimeGate.passed = false;
      runtimeGate.reasons.push("Retained historical records cannot replace the primary latest record.");
    }
    return {
      path: relativeAInvilPath(item.path), evidenceId: item.data.evidenceId,
      status: item.data.status, validationLevel: item.data.validationLevel, coverage, runtimeGate
    };
  });
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ schemaVersion: "1.0.0", records }, null, 2));
    return;
  }
  printHeader("Validation Evidence Coverage (read-only)");
  for (const item of records) {
    console.log(`  - ${item.path}: ${item.status}; scope=${item.coverage.scope}; routes=${item.coverage.inputRoutes.join(",") || "Unknown"}; runtime=${item.runtimeGate.passed}; playerInput=false`);
    for (const reason of item.runtimeGate.reasons) console.log(`      ${reason}`);
  }
}

async function showTraceability() {
  const existing = await loadJsonArtifact("reports/traceability_view.json");
  const view = existing.exists ? existing.data : await createTraceabilityView();
  printHeader("Traceability View");
  printField("View ID", view.viewId);
  printField("Rows", `${view.rows.length}`);
  printCounts("Counts by status", view.summary.countsByStatus || {});
  printList("Top gaps", view.rows.filter((row) => row.status !== "Complete").slice(0, 5).map((row) => `${row.rowId}: ${row.status} - ${row.missingLinks.join(", ")}`));
}

async function showDashboard() {
  const existing = await loadJsonArtifact("reports/project_dashboard.json");
  const dashboard = existing.exists ? existing.data : await createProjectDashboard();
  printHeader("Project Dashboard");
  printField("Project", dashboard.projectName);
  printField("Milestone", dashboard.currentMilestone ? `${dashboard.currentMilestone.title} (${dashboard.currentMilestone.status})` : "Unknown");
  printField("Active feature", dashboard.activeFeature ? `${dashboard.activeFeature.title} (${dashboard.activeFeature.status})` : "Unknown");
  printField("Latest benchmark", dashboard.latestBenchmarkReport || "Missing");
  printField("Latest harness", dashboard.latestLiveHarnessReport || "Missing");
  printField("Latest execution", dashboard.latestExecutionRecord || "Missing");
  printField("Next action", dashboard.nextRecommendedAction?.title || "Unknown");
}

async function showSync() {
  const existing = await loadJsonArtifact("reports/sync_report.json");
  const report = existing.exists ? existing.data : await createSyncReport();
  printHeader("Sync Report");
  printField("Report ID", report.syncReportId);
  printField("Drift findings", `${report.driftFindings.length}`);
  printField("Blocked sync items", `${report.blockedSyncItems.length}`);
  printList("Recommended next actions", report.recommendedNextActions.map((action) => `${action.actionId}: ${action.summary}`));
}

async function showProductization() {
  const result = await createProductizationStatusReport();
  const report = result.data;
  printHeader("AInvil Productization Status");
  printField("JSON report", relativeAInvilPath(result.path));
  printField("Markdown report", relativeAInvilPath(result.markdownPath));
  printField("Decision", report.summary.decision);
  printField("Graph classification", report.graphClassification);
  printField("Core Release Ready", report.releaseLevel?.coreReleaseReady ? "Yes" : "No");
  printField("Core RC Reproducibility Verified", report.releaseLevel?.coreRcReproducibilityVerified ? "Yes" : "No");
  printField("Canonical Unity Bridge Package Verified", report.releaseLevel?.canonicalUnityBridgePackageVerified ? "Yes" : "No");
  printField("Product MVP Workflow", report.productMvpWorkflow ? report.productMvpWorkflow.status : "Unknown");
  printField("Human Playability Review", report.productMvpWorkflow?.humanPlayabilityReview?.status || "Unknown");
  printField("Build Verification", report.productMvpWorkflow?.buildVerification?.status || "Unknown");
  printField("Product MVP Ready Candidate", report.productMvpWorkflow?.readyCandidate ? "Yes" : "No");
  printField("Human Playable First Build Candidate", report.productMvpWorkflow?.humanPlayableFirstBuildCandidate ? "Yes" : "No");
  printField("Product MVP First Playable Verified", report.productMvpWorkflow?.productMvpFirstPlayableVerified ? "Yes" : "No");
  printField("First Gameplay Loop", report.releaseLevel?.firstGameplayLoop || "Unknown");
  printField("Procedural Recovery Job", report.proceduralRecoveryJob?.status || "Unknown");
  printField("Procedural Generation Verified", report.proceduralRecoveryJob?.proceduralGenerationVerified ? "Yes" : "No");
  printField("Visual Validation", report.visualValidation?.status || "Unknown");
  printField("Procedural Space Quality", report.spaceQuality?.status || "Unknown");
  printField("Compile Gate", report.compileGate?.status || "Not Run");
  printField("Compile Gate Safety", report.compileGateSafety?.status || "Not Run");
  printField("Play Mode Blocked On Compile Error", report.compileGateSafety?.playModeBlockedOnCompileError ? "Yes" : "No");
  printField("Screenshot Evidence Available", report.visualValidation?.screenshotEvidenceAvailable ? "Yes" : "No");
  printField("Missing Shader Suspected", report.visualValidation?.missingShaderSuspected ? "Yes" : "No");
  printField("Camera Framing Check", report.visualValidation?.cameraFramingCheck || "Unknown");
  printField("Public Release Ready", report.releaseLevel?.publicReleaseReady ? "Yes" : "No");
  printCounts("Feature status counts", report.summary.featureCounts);
  printCounts("E2E status counts", report.summary.e2eCounts);
  printList("Release blockers", report.releaseBlockers.map((item) => `${item.id}: ${item.title} -> ${item.nextAction}`));
  printList("Next commands", report.nextCommands);
}

async function initProductionGraph() {
  const dryRun = process.argv.includes("--dry-run");
  const result = await createInitialProductionGraph({ write: !dryRun });
  printHeader("Production Graph Initialization");
  if (dryRun) {
    printField("Mode", "dry-run");
    printField("Graph ID", result.data.graphId);
    printField("Project", result.data.projectName);
    return;
  }
  printField("Written", relativeAInvilPath(result.path));
  printField("Graph ID", result.data.graphId);
  printField("Project", result.data.projectName);
  printField("Next action", result.data.nextRecommendedAction.title);
}

async function showGate() {
  const review = await loadJsonArtifact("reviews/production_core_readiness_review.json");
  printHeader("Production Core Gate");
  if (!review.exists) {
    console.log("No Production Core readiness review found.");
    return;
  }
  printField("Review ID", review.data.reviewId);
  printField("Decision", review.data.decision);
  printField("Confidence", review.data.confidence);
  printList("Findings", review.data.findings || []);
}

async function showReviewEvaluation() {
  const dryRun = process.argv.includes("--dry-run");
  const result = await evaluateProductionCoreReview({ writeReview: !dryRun });
  const evaluation = result.evaluation;
  printHeader("Production Core Review Evaluation");
  printField("Review ID", evaluation.reviewId);
  printField("Gate", evaluation.reviewedGateId);
  printField("Previous status", evaluation.previousStatus);
  printField("New status", evaluation.newStatus);
  printField("Evaluation report", relativeAInvilPath(result.evaluationPath));
  printField("Criteria report", relativeAInvilPath(result.criteriaPath));
  printList("Resolved changes", evaluation.resolvedChanges.map((item) => `${item.id}: ${item.summary}`));
  printList("Remaining changes", evaluation.remainingChanges.map((item) => `${item.id}: ${item.summary} -> ${item.nextAction}`));
  if (dryRun) printField("Mode", "dry-run");
}

async function showRelease() {
  const result = await createReleaseReadinessReport();
  const report = result.data;
  printHeader("Release Readiness");
  printField("Report", relativeAInvilPath(result.path));
  printField("Decision", report.decision);
  printField("Confidence", report.confidence);
  printField("Core Release Ready", report.releaseLevel?.coreReleaseReady ? "Yes" : "No");
  printField("Product MVP Workflow", report.releaseLevel?.productMvpWorkflow || "Unknown");
  printField("Human Playability Review", report.releaseLevel?.humanPlayabilityReview || "Unknown");
  printField("Build Verification", report.releaseLevel?.buildVerification || "Unknown");
  printField("Product MVP Ready Candidate", report.releaseLevel?.productMvpReadyCandidate ? "Yes" : "No");
  printField("Human Playable First Build Candidate", report.releaseLevel?.humanPlayableFirstBuildCandidate ? "Yes" : "No");
  printField("Product MVP First Playable Verified", report.releaseLevel?.productMvpFirstPlayableVerified ? "Yes" : "No");
  printField("First Gameplay Loop", report.releaseLevel?.firstGameplayLoop || "Unknown");
  printField("Procedural Recovery Job", report.releaseLevel?.proceduralRecoveryJob || "Unknown");
  printField("Procedural Generation Verified", report.releaseLevel?.proceduralGenerationVerified ? "Yes" : "No");
  printField("Visual Validation", report.releaseLevel?.visualValidation || "Unknown");
  printField("Procedural Space Quality", report.releaseLevel?.proceduralSpaceQuality || "Unknown");
  printField("Compile Gate", report.releaseLevel?.compileGate || "Not Run");
  printField("Compile Gate Safety", report.releaseLevel?.compileGateSafety || "Not Run");
  printField("Play Mode Blocked On Compile Error", report.releaseLevel?.playModeBlockedOnCompileError ? "Yes" : "No");
  printField("Screenshot Evidence Available", report.releaseLevel?.screenshotEvidenceAvailable ? "Yes" : "No");
  printField("Missing Shader Suspected", report.releaseLevel?.missingShaderSuspected ? "Yes" : "No");
  printField("Camera Framing Check", report.releaseLevel?.cameraFramingCheck || "Unknown");
  printField("Public Release Ready", report.releaseLevel?.publicReleaseReady ? "Yes" : "No");
  printList("Gates", report.gates.map((gate) => `${gate.status}: ${gate.gateId} - ${gate.title} (${gate.evidence})`));
  printList("Next actions", report.nextActions.map((action) => `${action.gateId}: ${action.summary}`));
}

async function showReleaseSecurity() {
  const request = valueOption("--file") ? await jsonOption() : {};
  const result = await auditGameRelease({
    packageRoot: valueOption("--package"),
    evidenceRoot: valueOption("--evidence-root"),
    expectedSourceDigest: valueOption("--source-digest"),
    expectedPackageDigest: valueOption("--expected-package-digest"),
    record: request.record,
    approvals: request.approvals
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.decision !== "Passed") process.exitCode = 1;
}

async function showRcBaseline() {
  const result = await createRcBaselineManifest();
  const manifest = result.data;
  printHeader("AInvil RC Baseline");
  printField("Manifest", relativeAInvilPath(result.path));
  printField("Markdown", relativeAInvilPath(result.markdownPath));
  printField("RC", `${manifest.rcName} (${manifest.rcVersion})`);
  printField("Release level", manifest.releaseLevel.current);
  printField("Production Core review", manifest.decisions.productionCoreReview);
  printField("Release readiness", manifest.decisions.releaseReadiness);
  printField("Productization", manifest.decisions.productization);
  printField("Fresh workspace", manifest.freshWorkspaceVerification?.label || "Not Run");
  printField("Canonical Unity Bridge Package Verified", manifest.freshWorkspaceVerification?.canonicalPackageVerified ? "Yes" : "No");
  printField("Visual Validation", manifest.visualValidation?.status || "Unknown");
  printField("Procedural Space Quality", manifest.spaceQuality?.status || "Unknown");
  printField("Screenshot Evidence Available", manifest.visualValidation?.screenshotEvidenceAvailable ? "Yes" : "No");
  printField("Camera Framing Check", manifest.visualValidation?.cameraFramingCheck || "Unknown");
  printList("Operational scenarios", manifest.operationalScenarios.map((item) => `${item.id}: ${item.path}`));
  printList("Known limitations", manifest.knownLimitations);
}

async function runRegression() {
  const passThrough = process.argv.slice(3);
  const result = await runNode("scripts/run-ainvil-regression-suite.mjs", passThrough);
  if (result.output.trim()) console.log(result.output.trim());
  if (result.code !== 0) process.exitCode = result.code;
}

async function runCompileCheck() {
  const unityProjectIndex = process.argv.indexOf("--unity-project");
  const unityProjectPath = unityProjectIndex >= 0 ? process.argv[unityProjectIndex + 1] : undefined;
  if (unityProjectPath) {
    await runOnboardingDoctor({ unityProjectPath });
  }
  const result = await runUnityValidationPreflight({
    scenarioId: "compile-check",
    category: "ProductMvp",
    validationType: "CompileGate"
  });
  const reports = await writeCompileGateReport(result);
  if (result.status !== "Passed") {
    await writeCompileBlockedEvidence(result, {
      evidencePath: "validation/evidence/EVID-compile-check-compile-blocked-latest.json"
    });
  }

  printHeader("AInvil Compile Check");
  printField("Status", result.status);
  printField("Can enter Play Mode", result.canEnterPlayMode ? "Yes" : "No");
  printField("Compile status", result.compileStatus);
  printField("Compile error count", `${result.compileErrorCount}`);
  printField("Report", relativeAInvilPath(reports.reportPath));
  printField("Markdown", relativeAInvilPath(reports.markdownPath));
  if (result.compileErrors.length) {
    printList("Compile errors", result.compileErrors.map((error) => `${error.file || "Unknown"}:${error.line || 0} ${error.code || "CS????"} ${error.message}`));
  }
  if (!result.canEnterPlayMode) {
    printField("Play Mode Validation", "Blocked");
    printField("Next action", result.nextAction);
    process.exitCode = 1;
  }
}

async function runTransitionExecution() {
  const transitionIndex = process.argv.indexOf("--transition");
  const transitionId = transitionIndex >= 0 ? process.argv[transitionIndex + 1] : undefined;
  const apply = process.argv.includes("--apply");
  const result = await executeApprovedTransition({
    transitionId,
    mode: apply ? "apply" : "dryRun",
    allowMutations: apply
  });
  printHeader("Workflow Transition Execution");
  printField("Execution ID", result.executionRecord.executionId);
  printField("Status", result.executionRecord.status);
  printField("Transition", result.executionRecord.transitionId);
  printField("Blocked reason", result.blockedReason || "None");
  printList("Created files", result.createdFiles);
}

async function runRuntime() {
  const result = await runGuardedWorkflowRuntime();
  printHeader("Guarded Workflow Runtime");
  printField("Run ID", result.runRecord.runId);
  printField("Mode", result.runRecord.mode);
  printField("Applied operations", `${result.runRecord.appliedOperations.length}`);
  printField("Skipped transitions", `${result.runRecord.skippedTransitions.length}`);
  printField("Next action", result.runRecord.nextAction.title);
  printField("Reason", result.runRecord.nextAction.reason);
  printList("Artifacts", [
    "reports/workflow_runtime_report.json",
    "reports/workflow_transition_plan.json",
    "reports/workflow_transition_approval.json",
    "reports/workflow_run_latest.json",
    "reports/traceability_matrix.generated.md",
    "reports/project_dashboard.generated.md"
  ]);
}

async function runDoctor() {
  printHeader("AInvil Doctor");
  let failed = false;

  const unityProjectIndex = process.argv.indexOf("--unity-project");
  const unityProjectPath = unityProjectIndex >= 0 ? process.argv[unityProjectIndex + 1] : undefined;
  const doctor = await runOnboardingDoctor({ unityProjectPath });
  const doctorReport = doctor.report.data;

  printField("Workspace manifest", relativeAInvilPath(doctor.manifest.path));
  printField("Doctor report", relativeAInvilPath(doctor.report.path));
  printField("Release readiness", doctorReport.releaseReadiness);
  printField("Health checks", `${doctorReport.summary.passed} passed, ${doctorReport.summary.warning} warning, ${doctorReport.summary.failed} failed, ${doctorReport.summary.blocked} blocked`);
  printList("Onboarding next actions", doctorReport.nextActions.map((action) => `${action.checkId}: ${action.summary}`));

  for (const result of await checkRequiredArtifacts()) {
    console.log(`${result.exists ? "OK" : "MISSING"} ${result.relativePath}`);
    if (!result.exists) failed = true;
  }

  const checks = [
    ["Production State Graph", "scripts/validate-production-state-graph.mjs"],
    ["Production Intelligence Report", "scripts/validate-production-intelligence-report.mjs"],
    ["Review Records", "scripts/validate-review-records.mjs"],
    ["Benchmark Datasets", "scripts/validate-benchmark-datasets.mjs"],
    ["Onboarding Doctor", "scripts/validate-onboarding-doctor.mjs"]
  ];

  for (const [label, script] of checks) {
    const result = await runNode(script);
    console.log(`${result.code === 0 ? "OK" : "FAIL"} ${label}`);
    if (result.output.trim()) console.log(indent(result.output.trim()));
    if (result.code !== 0) failed = true;
  }

  console.log("SKIP Full plugin validation: read-only CLI does not run validators that may regenerate reports.");
  if (failed) process.exitCode = 1;
}

function runNode(relativeScript, args = []) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [resolveAInvilPath(relativeScript), ...args], {
      cwd: pluginRoot,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      output += chunk.toString("utf8");
    });
    child.on("error", (error) => resolve({ code: 1, output: error.message }));
    child.on("exit", (code) => resolve({ code: code ?? 1, output }));
  });
}

function printHeader(title) {
  console.log(`\n${title}`);
  console.log("=".repeat(title.length));
}

function printField(label, value) {
  console.log(`${label}: ${value}`);
}

function printCounts(label, counts) {
  console.log(`${label}:`);
  const entries = Object.entries(counts);
  if (entries.length === 0) {
    console.log("  - None");
    return;
  }
  for (const [key, value] of entries) console.log(`  - ${key}: ${value}`);
}

function printList(label, items) {
  console.log(`${label}:`);
  if (!items || items.length === 0) {
    console.log("  - None");
    return;
  }
  for (const item of items) console.log(`  - ${item}`);
}

function printMissing(label, filePath) {
  console.log(`${label}: Missing (${relativeAInvilPath(filePath)})`);
}

function formatTransition(transition) {
  return `${transition.transitionId} [${transition.transitionType}, ${transition.status}, ${transition.priority}] -> ${transition.targetArtifactId}: ${transition.reason}`;
}

function formatApproval(record) {
  return `${record.transitionId} [${record.approvalClass}, ${record.executionReadiness}, ${record.safetyLevel}] -> ${record.targetArtifactId}: ${record.reason}`;
}

function indent(text) {
  return text
    .split(/\r?\n/)
    .map((line) => `  ${line}`)
    .join("\n");
}
