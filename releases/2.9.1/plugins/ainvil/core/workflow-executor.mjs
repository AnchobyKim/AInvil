import { writeArtifact } from "./artifact-io.mjs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { createBenchmarkReport, formatBenchmarkReportMarkdown } from "./benchmark-report.mjs";
import { loadJsonArtifact, loadValidationEvidence } from "./loaders.mjs";
import { relativeAInvilPath, resolveAInvilPath, workspaceRoot } from "./ainvil-paths.mjs";
import { createWorkflowRuntimeReport } from "./workflow-report.mjs";
import { createWorkflowTransitionPlan } from "./workflow-transitions.mjs";
import { createWorkflowTransitionApproval } from "./workflow-approvals.mjs";
import { evaluateOperationalRuntimeEvidence, isPrimaryEvidenceRecord, normalizeProjectPath } from "./validation-coverage.mjs";
import { validateProductionHandoff } from "./production-handoff.mjs";
import { resolveWorkflowPolicy } from "./workflow-policy.mjs";
import { rejectArtifactOutputParameters } from "./artifact-transitions.mjs";
import { createExecutionEnvelope } from "./execution-contract.mjs";

const executionVersion = "0.2.0";
const supportedTransitions = new Set(["RunBenchmark", "RefreshIndex", "RetrieveContext", "AssessEvidence", "GenerateHandoff"]);

export async function dryRunApprovedTransition(options = {}) {
  return executeApprovedTransition({ ...options, mode: "dryRun", allowMutations: false });
}

export async function executeApprovedTransition(options = {}) {
  rejectArtifactOutputParameters(options.parameters);
  const identityRecord = await loadJsonArtifact("state/workspace_manifest.json");
  const identity = !options.parameters?.projectRoot || normalizeProjectPath(identityRecord.data?.unityProjectPath) === normalizeProjectPath(options.parameters.projectRoot) ? identityRecord.data : null;
  const persistRecord = options.recordWriter || (options.persist === false
    ? async (executionRecord) => executionResult(executionRecord, []) : persistExecutionRecord);
  const writeExecutionRecord = (executionRecord) => persistRecord({ ...executionRecord,
    inputs: { ...executionRecord.inputs, parameters: options.parameters || {} },
    execution: createExecutionEnvelope({ projectId: identity?.projectId || null, workspaceInstanceId: identity?.workspaceInstanceId || null,
      runId: options.runId || executionRecord.executionId, stageId: options.stageId || executionRecord.transitionId, attemptId: executionRecord.executionId,
      requirementIds: options.requirementIds || [], acceptanceIds: options.acceptanceIds || [],
      executionStatus: executionRecord.status === "DryRun" ? "Planned" : executionRecord.status,
      applicationStatus: executionRecord.status === "Succeeded" ? "Applied" : executionRecord.status === "DryRun" || executionRecord.status === "Blocked" ? "NotApplied" : "Unknown",
      validationOutcome: "NotChecked", artifactRefs: [...(executionRecord.outputs?.createdFiles || []), ...(executionRecord.outputs?.updatedFiles || [])],
      evidenceRefs: (executionRecord.evidenceRefs || []).map((ref) => typeof ref === "string" ? ref : ref.path || ref.id), error: executionRecord.errors?.length ? executionRecord.errors.join("; ") : null })
  });
  const startedAt = options.startedAt || new Date().toISOString();
  const mode = options.mode || "dryRun";
  if (!["apply", "dryRun"].includes(mode)) throw new Error(`Unsupported execution mode: ${mode}`);
  const allowMutations = Boolean(options.allowMutations);
  const report = options.report || (await createWorkflowRuntimeReport({ generatedAt: startedAt }));
  const plan = options.plan || (await createWorkflowTransitionPlan({ generatedAt: startedAt, workflowReport: report }));
  const approval = options.approval || (await createWorkflowTransitionApproval({ generatedAt: startedAt, transitionPlan: plan }));
  const transitionId = options.transitionId || firstExecutableTransitionId(approval) || plan.safestNextTransition?.transitionId;
  const transition = (plan.transitionCandidates || []).find((item) => item.transitionId === transitionId);
  const approvalRecord = (approval.approvalRecords || []).find((item) => item.transitionId === transitionId);

  if (!transition || !approvalRecord) {
    return writeExecutionRecord(
      record({
        startedAt,
        transitionId: transitionId || "UNKNOWN",
        transitionType: "Unknown",
        approvalClass: "Blocked",
        status: "Blocked",
        inputs: baseInputs(report, plan, approval, mode, allowMutations),
        outputs: { createdFiles: [], updatedFiles: [], graphPatchPlan: null, summary: "Transition was not found in the current plan or approval report." },
        errors: [`Transition not found: ${transitionId || "none"}`],
        blockedReason: "TransitionMissing",
        nextAction: report.nextAction
      })
    );
  }

  if (!isExecutable(approvalRecord) || approvalRecord.transitionType && approvalRecord.transitionType !== transition.transitionType) {
    return writeExecutionRecord(
      record({
        startedAt,
        transitionId,
        transitionType: transition.transitionType,
        approvalClass: approvalRecord.approvalClass,
        status: "Blocked",
        inputs: baseInputs(report, plan, approval, mode, allowMutations, transition),
        outputs: { createdFiles: [], updatedFiles: [], graphPatchPlan: null, summary: approvalRecord.userFacingMessage },
        evidenceRefs: approvalRecord.evidenceRefs || [],
        errors: [...(approvalRecord.missingEvidence || []), ...(approvalRecord.missingReviews || [])],
        blockedReason: approvalRecord.reason,
        nextAction: report.nextAction
      })
    );
  }

  if (!supportedTransitions.has(transition.transitionType)) {
    return writeExecutionRecord(
      record({
        startedAt,
        transitionId,
        transitionType: transition.transitionType,
        approvalClass: approvalRecord.approvalClass,
        status: "Blocked",
        inputs: baseInputs(report, plan, approval, mode, allowMutations, transition),
        outputs: { createdFiles: [], updatedFiles: [], graphPatchPlan: null, summary: "This transition has no supported local artifact executor." },
        evidenceRefs: approvalRecord.evidenceRefs || [],
        errors: ["Unsupported executable transition type."],
        blockedReason: "UnsupportedTransition",
        nextAction: report.nextAction
      })
    );
  }

  if (mode === "dryRun" || !allowMutations) {
    return writeExecutionRecord(
      record({
        startedAt,
        transitionId,
        transitionType: transition.transitionType,
        approvalClass: approvalRecord.approvalClass,
        status: "DryRun",
        inputs: baseInputs(report, plan, approval, mode, allowMutations, transition),
        outputs: {
          createdFiles: [],
          updatedFiles: [],
          graphPatchPlan: null,
          summary: `${transition.transitionType} would execute its local artifact handler; no handler was run.`
        },
        evidenceRefs: approvalRecord.evidenceRefs || [],
        errors: [],
        blockedReason: null,
        nextAction: report.nextAction
      })
    );
  }

  try {
    const handler = options.handlers?.[transition.transitionType] || artifactHandlers[transition.transitionType];
    const output = await handler({ ...(options.parameters || {}), generatedAt: startedAt });
    if (!output || !Array.isArray(output.createdFiles) || typeof output.summary !== "string") {
      throw new Error("Artifact handler did not return its output contract.");
    }
    return writeExecutionRecord(
      record({
        startedAt,
        transitionId,
        transitionType: transition.transitionType,
        approvalClass: approvalRecord.approvalClass,
        status: "Succeeded",
        inputs: baseInputs(report, plan, approval, mode, allowMutations, transition),
        outputs: {
          createdFiles: output.createdFiles,
          updatedFiles: output.updatedFiles || output.createdFiles,
          graphPatchPlan: null,
          summary: output.summary
        },
        evidenceRefs: [
          ...(approvalRecord.evidenceRefs || []),
          ...(output.evidenceRefs || [])
        ],
        errors: [],
        blockedReason: null,
        nextAction: report.nextAction
      })
    );
  } catch (error) {
    return writeExecutionRecord(
      record({
        startedAt,
        transitionId,
        transitionType: transition.transitionType,
        approvalClass: approvalRecord.approvalClass,
        status: "Failed",
        inputs: baseInputs(report, plan, approval, mode, allowMutations, transition),
        outputs: { createdFiles: [], updatedFiles: [], graphPatchPlan: null, summary: `${transition.transitionType} transition failed.` },
        evidenceRefs: approvalRecord.evidenceRefs || [],
        errors: [error.message],
        blockedReason: "ExecutionError",
        nextAction: report.nextAction
      })
    );
  }
}

export async function loadWorkflowExecutionRecords() {
  const latest = await loadJsonArtifact("workflow/runs/latest.json");
  return latest.exists ? [latest] : [];
}

function firstExecutableTransitionId(approval) {
  return (approval.approvalRecords || []).find((item) => item.executionReadiness === "Ready" && item.approvalClass === "AutoEligible")?.transitionId || null;
}

function isExecutable(approvalRecord) {
  return approvalRecord.approvalClass === "AutoEligible" && approvalRecord.executionReadiness === "Ready";
}

function baseInputs(report, plan, approval, mode, allowMutations, transition = null) {
  return {
    mode,
    allowMutations,
    sourceReportId: report.reportId,
    sourcePlanId: plan.planId,
    sourceApprovalId: approval.approvalId,
    transitionId: transition?.transitionId || null,
    targetArtifactId: transition?.targetArtifactId || null
  };
}

function record(input) {
  const finishedAt = new Date().toISOString();
  return {
    schemaVersion: "1.0.0",
    executionVersion,
    executionId: `WER-${finishedAt.replace(/[:.]/g, "-")}-${input.transitionId}`,
    transitionId: input.transitionId,
    transitionType: input.transitionType,
    approvalClass: input.approvalClass,
    startedAt: input.startedAt,
    finishedAt,
    status: input.status,
    inputs: input.inputs,
    outputs: input.outputs,
    evidenceRefs: input.evidenceRefs || [],
    errors: input.errors || [],
    blockedReason: input.blockedReason,
    nextAction: input.nextAction || null
  };
}

async function persistExecutionRecord(executionRecord) {
  const latestPath = "workflow/runs/latest.json";
  const historyPath = `workflow/runs/${executionRecord.executionId}.json`;
  await writeText(latestPath, `${JSON.stringify(executionRecord, null, 2)}\n`);
  await writeText(historyPath, `${JSON.stringify(executionRecord, null, 2)}\n`);
  return executionResult(executionRecord, [latestPath, historyPath]);
}

function executionResult(executionRecord, createdFiles) {
  return {
    executionRecord,
    createdFiles,
    graphPatchPlan: null,
    blockedReason: executionRecord.blockedReason || null,
    nextAction: executionRecord.nextAction
  };
}

const artifactHandlers = {
  async RunBenchmark({ generatedAt }) {
    const benchmark = await createBenchmarkReport({ generatedAt });
    const mdPath = "benchmarks/reports/latest-benchmark-report.md";
    const jsonPath = "benchmarks/reports/latest-benchmark-report.json";
    await writeText(mdPath, formatBenchmarkReportMarkdown(benchmark));
    await writeText(jsonPath, `${JSON.stringify(benchmark, null, 2)}\n`);
    return { createdFiles: [mdPath, jsonPath], summary: `Benchmark report generated: ${benchmark.reportId}`,
      evidenceRefs: [{ kind: "BenchmarkReport", id: benchmark.reportId, path: jsonPath }] };
  },
  async RefreshIndex({ projectRoot }) {
    if (!projectRoot) throw new Error("RefreshIndex requires projectRoot.");
    await assertWorkspaceProject(projectRoot);
    const { buildProjectIndex } = await import("./index-store.mjs");
    const storePath = resolveAInvilPath("index/project-index.json");
    const result = await buildProjectIndex({ projectRoot, storePath, excludedRoots: workspaceRoot ? [workspaceRoot] : [] });
    return persistTaskResult("RefreshIndex", result, ["index/project-index.json"]);
  },
  async RetrieveContext({ projectRoot, query, maxChars, maxResults, hops }) {
    if (!projectRoot || typeof query !== "string" || !query.trim()) throw new Error("RetrieveContext requires projectRoot and query.");
    await assertWorkspaceProject(projectRoot);
    const { queryProjectIndex } = await import("./retrieval.mjs");
    const result = await queryProjectIndex({ projectRoot, storePath: resolveAInvilPath("index/project-index.json"), query, maxChars, maxResults, hops });
    return persistTaskResult("RetrieveContext", result);
  },
  async AssessEvidence() {
    const workspace = await loadJsonArtifact("state/workspace_manifest.json");
    const records = await loadValidationEvidence();
    const result = records.map((item) => {
      const assessment = evaluateOperationalRuntimeEvidence(item.data, { expectedProjectPath: workspace.data?.unityProjectPath });
      return { path: relativeAInvilPath(item.path), evidenceId: item.data.evidenceId, primary: isPrimaryEvidenceRecord(item),
        eligible: isPrimaryEvidenceRecord(item) && assessment.passed, ...assessment };
    });
    return persistTaskResult("AssessEvidence", { generatedAt: new Date().toISOString(), records: result });
  },
  async GenerateHandoff({ packet }) {
    const config = await loadJsonArtifact("state/workflow_policy.json");
    const result = validateProductionHandoff(packet, resolveWorkflowPolicy(config.data || {}));
    if (!result.valid) throw new Error(`Invalid handoff: ${result.errors.join(" ")}`);
    return persistTaskResult("GenerateHandoff", { packet, validation: result });
  }
};

async function assertWorkspaceProject(projectRoot) {
  const workspace = await loadJsonArtifact("state/workspace_manifest.json");
  if (!workspace.exists || !workspace.data?.unityProjectPath) throw new Error("Initialize the selected project workspace before indexing or retrieval.");
  if (normalizeProjectPath(workspace.data.unityProjectPath) !== normalizeProjectPath(projectRoot)) {
    throw new Error("Task projectRoot does not match the selected workspace project.");
  }
}

async function persistTaskResult(type, data, additionalFiles = []) {
  const outputPath = `reports/artifact_tasks/${type}-latest.json`;
  await writeText(outputPath, `${JSON.stringify(data, null, 2)}\n`);
  return { createdFiles: [...additionalFiles, outputPath], summary: `${type} local artifact produced; no validation status was promoted.`,
    evidenceRefs: [{ kind: "LocalArtifact", id: `LOCAL-${type}`, path: outputPath }] };
}

async function writeText(relativePath, content) {
  const filePath = resolveAInvilPath(relativePath);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeArtifact(filePath, content, "utf8");
}
