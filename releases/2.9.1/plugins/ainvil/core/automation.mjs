import { tick, note } from "./phase1-observation.mjs";
import { discoveryAction } from "./discovery-playtest.mjs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { initializeProjectWorkspace, adoptProjectWorkspace } from "./workspace-isolation.mjs";
import { semanticWorkspace, beginSemanticWork, refreshSemanticLifecycle, claimSemanticJobs, completeSemanticJob, finishSemanticWork, readSemanticLifecycle, watchSemanticLifecycle } from "./semantic-lifecycle.mjs";
import { syncProductionGraph } from "./production-sync.mjs";
import { queryProjectIndex } from "./retrieval.mjs";
import { buildProjectIndex } from "./index-store.mjs";
import { createSourceSnapshot } from "./source-snapshot.mjs";
import { ingestPlaytestKnowledge, queryPlaytestKnowledge, planKnowledgeReuse, readDiagnosticExperience, importProductionExperience } from "./playtest-knowledge.mjs";
import { manageKnowledgeCatalog } from "./knowledge-catalog.mjs";
import { createVisualReview, importVisualObservation, evaluateVisualReview, createStoredVisualReviewer, createExecutionVisualReview, assessVisualNeed, assessVisualRepair, readVisualFrame } from "./visual-review.mjs";
import { createExperimentPlan, importExperimentRun, analyzeExperiment, collectUsageMetrics } from "./experiment-runner.mjs";
import { createProductionPipeline, readProductionPipeline, advanceProductionPipeline, submitProductionStage, controlProductionPipeline, reconcileProductionStage, publicProductionRun } from "./production-pipeline.mjs";
import { planProjectInstallation, applyProjectInstallation, restoreProjectInstallation } from "./project-installation.mjs";
import { recoverBridge } from "./bridge-watchdog.mjs";
import { runUnityValidationPreflight, writeCompileGateReport, writeCompileBlockedEvidence } from "./unity-compile-gate.mjs";
import { runPlaytest } from "./playtest-harness.mjs";
import { createUnityPlaytestAdapter } from "./playtest-unity-adapter.mjs";
import { writeArtifact } from "./artifact-io.mjs";
import { createReleaseReadinessReport } from "./release-readiness.mjs";
import { publishPlaytestEvidence } from "./playtest-publication.mjs";
import { resolveUiDesign } from "./ui-design-system.mjs";
import { diagnoseUi, applyUiPatch, uiRepairContext, searchUiPatterns, insertUiPattern, runUiRepairSequence } from "./ui-ux.mjs";
import { loadUiDesignContext } from "./ui-design-context.mjs";
import { loadUiAuthoring, saveUiAuthoring } from "./ui-authoring-store.mjs";
import { createUiMergeSnapshot, planUiRoundTripMerge, applyUiMergePlan } from "./ui-roundtrip.mjs";
import { inspectCapabilities, buildOnboardingPlan } from "./capability-registry.mjs";
import { assessProjectEvidence } from "./evidence-lifecycle.mjs";
import { planDataRetention, applyDataRetentionPlan } from "./data-retention.mjs";
import { planTaskContext } from "./context-planner.mjs";
import { createReviewRun, readReviewRun, updateReviewFinding } from "./review-modules.mjs";
import { runGoalPlaytest, createUnityGoalAdapter } from "./goal-playtest.mjs";
import { routeSpecialistTask, prepareSpecialistTask, validateSpecialistResult } from "./specialist-router.mjs";
import { prepareIndependentReview, readIndependentReview, submitIndependentReview, runIndependentReview } from "./independent-review.mjs";
import { createCodexReviewHost } from "./codex-review-host.mjs";
import { createImprovementCase, readImprovementCase, updateImprovementCase, publishImprovementGraph, continueImprovementCase } from "./improvement-loop.mjs";
import { createContentPlan, inspectContentPlan, applyContentPlan, reviewContentCandidates, runSpriteJob, compareContentRoleEvidence, measureContentRoleFrames } from "./content-pipeline.mjs";
import { runDesignSimulation, runParameterSweep, analyzeLevelReachability, reviewProductionDesign, compareStrategyOutcomes, analyzeStrategyFrontiers, searchDesignCandidates, compareMechanismAlternatives } from "./design-analysis.mjs";
import { createValidationCampaign, readValidationCampaign, importCampaignTrial, analyzeValidationCampaign } from "./validation-campaign.mjs";
import { pluginRoot } from "./ainvil-paths.mjs";
import { productionQaActions, runProductionQa } from "./production-qa.mjs";

export const maxAutomationRequestBytes = 4 * 1024 * 1024;

export const automationActions = [
  "workspace-init", "workspace-adopt", "capabilities", "onboarding-plan", "install-plan", "install-apply", "install-restore", "bridge-recover",
  "work-begin", "meaning-refresh", "meaning-claim", "meaning-complete", "work-finish", "meaning-status", "meaning-watch", "graph-sync", "context", "context-plan",
  "knowledge-ingest", "knowledge-query", "knowledge-reuse", "knowledge-diagnostic", "knowledge-transfer-import", "knowledge-catalog", "visual-create", "visual-observe", "visual-evaluate", "visual-frame",
  "experiment-create", "experiment-import", "experiment-analyze", "experiment-next", "experiment-usage",
  "pipeline-create", "pipeline-status", "pipeline-advance", "pipeline-submit", "pipeline-control", "pipeline-reconcile",
  "ui-design-resolve", "ui-merge-snapshot", "ui-merge-plan", "ui-merge-apply", "review-create", "review-status", "review-finding", "goal-playtest",
  "ui-diagnose", "ui-patch", "ui-repair-context", "ui-pattern-search", "ui-pattern-insert",
  "ui-direction-context", "ui-repair-run",
  "ui-document-load", "ui-document-save",
  "evidence-assess", "retention-plan", "retention-apply",
  "specialist-route", "specialist-prepare", "specialist-validate",
  "independent-review-prepare", "independent-review-status", "independent-review-submit", "independent-review-run",
  "improvement-create", "improvement-status", "improvement-update", "improvement-publish", "improvement-continue",
  "content-plan", "content-inspect", "content-apply", "content-candidates", "content-sprite-job", "content-role-compare", "content-role-measure", "design-simulate", "design-sweep", "level-analyze", "design-review-loop", "design-compare-strategies", "design-strategy-frontiers", "design-search", "design-mechanism-review",
  "campaign-create", "campaign-status", "campaign-import", "campaign-analyze",
  "discovery-observe", "discovery-step", "discovery-status", "discovery-replay", "discovery-regression-draft", "discovery-propose", "discovery-diagnosis-plan",
  ...Object.keys(productionQaActions)
];

export async function executeAutomation(request, selected, dependencies = {}) {
  note("automation");
  if (!request || !automationActions.includes(request.action)) {
    note("error", { status: "Failed" });
    throw new Error("Unknown automation action");
  }
  // Selection is authoritative: request payload cannot redirect another project's operation.
  const options = { ...(request.parameters || {}), ...selected };
  if (!options.projectRoot || !options.workspaceRoot) throw new Error("Select --project and its isolated workspace");
  if (request.action === "workspace-init") return initializeProjectWorkspace(options);
  if (request.action === "workspace-adopt") return adoptProjectWorkspace(options);
  if (request.action === "capabilities") return inspectCapabilities({ ...options, ...dependencies });
  if (request.action === "onboarding-plan") return buildOnboardingPlan({ ...options, ...dependencies });
  if (request.action === "install-plan") return planProjectInstallation(options);
  if (request.action === "install-apply") {
    if (!options.plan?.projectRoot || !options.plan.workspaceRoot || await physicalPath(options.plan.projectRoot) !== await physicalPath(options.projectRoot) || await physicalPath(options.plan.workspaceRoot) !== await physicalPath(options.workspaceRoot)) throw new Error("Installation plan does not match selected project/workspace");
    return applyProjectInstallation(options);
  }
  const c = await semanticWorkspace(options);
  if (Object.hasOwn(productionQaActions, request.action)) return runProductionQa(request.action, request.parameters ?? {},
    { projectId: c.projectId, workspaceInstanceId: c.workspaceInstanceId });
  const readSnapshot = async () => createSourceSnapshot((await (dependencies.indexBuilder || buildProjectIndex)(c)).index);
  const currentGuidance = async (o) => o.task?.diagnosticExperience || o.task?.problemType
    ? { ...o, sourceVersion: (await readSnapshot()).sourceVersion } : o;
  if (request.action.startsWith("discovery-")) return discoveryAction(request.action, { ...options, ...c }, {
    snapshot: readSnapshot,
    createAdapter: (adapterOptions) => dependencies.discoveryAdapter || createUnityGoalAdapter({ ...adapterOptions, expectedProjectPath: c.projectRoot })
  });
  const actions = {
    "specialist-route": routeSpecialistTask, "specialist-prepare": async (o) => prepareSpecialistTask(await currentGuidance(o)),
    "specialist-validate": (o) => validateSpecialistResult({ packet: o.packet, result: o.result }),
    "independent-review-prepare": prepareIndependentReview, "independent-review-status": readIndependentReview,
    "independent-review-submit": submitIndependentReview,
    "independent-review-run": (o) => runIndependentReview(o, { hostAdapter: dependencies.independentReviewHost
      ?? (o.host === "CodexCLI" ? createCodexReviewHost() : undefined) }),
    "improvement-create": createImprovementCase, "improvement-status": readImprovementCase,
    "improvement-update": updateImprovementCase, "improvement-publish": publishImprovementGraph, "improvement-continue": continueImprovementCase,
    "content-plan": createContentPlan, "content-inspect": inspectContentPlan, "content-apply": applyContentPlan, "content-candidates": reviewContentCandidates,
    "content-sprite-job": (o) => runSpriteJob(o, dependencies.contentProviderRegistry),
    "content-role-compare": async (o) => {
      const result = compareContentRoleEvidence(o);
      const reportPath = await writeWorkspaceJson(c, `reports/analysis/content-role-${randomUUID()}.json`, result);
      return { ...result, reportPath };
    },
    "content-role-measure": async (o) => {
      const result = await measureContentRoleFrames(o);
      const reportPath = await writeWorkspaceJson(c, `reports/analysis/content-measure-${randomUUID()}.json`, result);
      return { ...result, reportPath };
    },
    "campaign-create": (o) => createValidationCampaign({ ...o, platformRoot: path.resolve(pluginRoot, "../..") }),
    "campaign-status": readValidationCampaign,
    "campaign-import": (o) => importCampaignTrial({ ...o, platformRoot: path.resolve(pluginRoot, "../..") }),
    "campaign-analyze": (o) => analyzeValidationCampaign({ ...o, platformRoot: path.resolve(pluginRoot, "../..") }),
    ...Object.fromEntries(Object.entries({ "design-simulate": runDesignSimulation, "design-sweep": runParameterSweep,
      "level-analyze": analyzeLevelReachability, "design-review-loop": reviewProductionDesign, "design-compare-strategies": compareStrategyOutcomes,
      "design-strategy-frontiers": analyzeStrategyFrontiers, "design-search": searchDesignCandidates,
      "design-mechanism-review": compareMechanismAlternatives }).map(([action, analyze]) => [action, async (o) => {
      const before = await readSnapshot();
      const result = analyze({ ...o, sourceVersion: before.sourceVersion });
      const after = await readSnapshot();
      const report = { ...result, projectId: c.projectId, workspaceInstanceId: c.workspaceInstanceId, sourceSnapshot: { before: before.sourceVersion, after: after.sourceVersion },
        sourceStateVerified: before.sourceVersion === after.sourceVersion, runtimeVerified: false, qualityVerdict: "NotAssessed" };
      const reportPath = await writeWorkspaceJson(c, `reports/analysis/${action}-${randomUUID()}.json`, report);
      return { ...report, reportPath };
    }])),
    "ui-design-resolve": (o) => {
      const result = resolveUiDesign(o);
      return { ...result, mergeSnapshot: createUiMergeSnapshot({ layout: result.resolvedLayout, provenance: result.provenance }) };
    },
    "ui-merge-plan": planUiRoundTripMerge,
    "ui-merge-snapshot": createUiMergeSnapshot,
    "ui-merge-apply": applyUiMergePlan,
    "ui-diagnose": o => diagnoseUi(o.bundle, o.observation),
    "ui-patch": o => applyUiPatch(o.bundle, o.patch),
    "ui-repair-context": o => uiRepairContext(o.bundle, o.report, o.budget),
    "ui-pattern-search": o => searchUiPatterns(o.query),
    "ui-pattern-insert": o => insertUiPattern(o.bundle, o.pattern),
    "ui-direction-context": o => loadUiDesignContext({projectRoot:c.projectRoot,profile:o.profile,maxChars:o.maxChars}),
    "ui-document-load": o => loadUiAuthoring({projectRoot:c.projectRoot,relativePath:o.relativePath}),
    "ui-document-save": o => saveUiAuthoring({projectRoot:c.projectRoot,relativePath:o.relativePath,bundle:o.bundle,expectedFileHash:o.expectedFileHash,create:o.create}),
    "ui-repair-run": async o => {const result=runUiRepairSequence(o.bundle,o.sequence);const reportPath=await writeWorkspaceJson(c,`reports/ui/repair-${randomUUID()}.json`,result);return {...result,reportPath};},
    "context-plan": async (o) => planTaskContext(await currentGuidance(o)),
    "review-create": createReviewRun, "review-status": readReviewRun, "review-finding": updateReviewFinding,
    "experiment-usage": collectUsageMetrics,
    "retention-plan": planDataRetention, "retention-apply": applyDataRetentionPlan,
    "evidence-assess": async (o) => assessProjectEvidence({ ...o, currentSnapshot: await createSourceSnapshot((await (dependencies.indexBuilder || buildProjectIndex)(c)).index) }),
    "pipeline-reconcile": (o) => reconcileProductionStage({ ...o, recoveryHandlers: {
      Compile: async ({ stage, attempt, sourceSnapshot }) => {
        const result = await runUnityValidationPreflight({ ...o.validationOptions, unityProjectPath: c.projectRoot });
        await writeCompileGateReport(result);
        const proofPath = await writeWorkspaceJson(c, `reports/reconciliation/${attempt.attemptId}.json`, { stageId: stage.id, result, sourceVersion: sourceSnapshot.sourceVersion, observedAt: new Date().toISOString() });
        return { attemptId: attempt.attemptId, inputFingerprint: attempt.inputFingerprint, sourceVersion: sourceSnapshot.sourceVersion,
          applicationStatus: "Applied", executionQuiescent: true, observedAt: new Date().toISOString(), evidenceRefs: [proofPath], result };
      },
      Playtest: async ({ stage, attempt, sourceSnapshot, signal }) => {
        const response = await fetch(o.validationOptions?.unityUrl || "http://127.0.0.1:17777/rpc", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ method: "unity_get_status", params: {} }), signal: signal || AbortSignal.timeout(5000) });
        const body = await response.json(); if (!response.ok || body.error) throw new Error("Unity recovery status could not be observed");
        const status = body.result ?? body;
        const observed = typeof status.projectPath === "string" ? status.projectPath.replace(/[\\/]Assets[\\/]?$/i, "") : null;
        if (!observed || await physicalPath(observed) !== await physicalPath(c.projectRoot)) throw new Error("Recovery readback belongs to another or unidentified Unity project");
        const result = stage.result;
        const unstarted = status.isPlaying === false && status.isPlayingOrWillChangePlaymode === false
          && result?.outcome === "Blocked" && result.provenance === null
          && result.trace?.length === 0 && result.inputRoutes?.length === 0 && result.setupMutations?.length === 0
          && /^Unity Bridge returned an unreadable response to unity_enter_play_mode /.test(result.reason || "");
        const proofPath = await writeWorkspaceJson(c, `reports/reconciliation/${attempt.attemptId}.json`, { stageId: stage.id, status, sourceVersion: sourceSnapshot.sourceVersion,
          reason: unstarted ? "Edit Mode restored after transport failure before acceptance input" : "Editor status alone cannot establish whether the interrupted gameplay effects occurred or cleanup completed" });
        return { attemptId: attempt.attemptId, inputFingerprint: attempt.inputFingerprint, sourceVersion: sourceSnapshot.sourceVersion,
          applicationStatus: unstarted ? "NotApplied" : "Unknown", executionQuiescent: unstarted, observedAt: new Date().toISOString(), evidenceRefs: [proofPath] };
      },
      Visual: async ({ stage, attempt, sourceSnapshot }) => {
        const evaluation = await evaluateVisualReview({ ...c, requestId: stage.requestId });
        const result = { ...evaluation, outcome: evaluation.verdict === "Confirmed" ? "Passed" : evaluation.verdict === "Denied" ? "Failed" : "Inconclusive" };
        const proofPath = await writeWorkspaceJson(c, `reports/reconciliation/${attempt.attemptId}.json`, result);
        return { attemptId: attempt.attemptId, inputFingerprint: attempt.inputFingerprint, sourceVersion: sourceSnapshot.sourceVersion,
          applicationStatus: "Applied", executionQuiescent: true, observedAt: new Date().toISOString(), evidenceRefs: [proofPath], result };
      },
      ...dependencies.recoveryHandlers
    } }),
    "goal-playtest": async (o) => {
      if (o.executeValidation !== true && !dependencies.goalAdapter) return { schemaVersion: "1.0.0", status: "AwaitingValidation", applied: false,
        nextAction: "Set executeValidation:true with authored goal spec and input/probe configuration to run the selected Unity project", runtimeVerified: false, playerInputVerified: false };
      if ((o.spec?.timeoutMs ?? 30000) > 120000) throw new Error("CLI/MCP goal episodes must leave cleanup time within the 170-second transport limit; timeoutMs <= 120000");
      const before = await createSourceSnapshot((await (dependencies.indexBuilder || buildProjectIndex)(c)).index);
      const adapter = dependencies.goalAdapter || createUnityGoalAdapter({ ...o.validationOptions, expectedProjectPath: c.projectRoot, sourceVersion: before.sourceVersion });
      const report = await runGoalPlaytest(o.spec, adapter, dependencies.goalOptions || {});
      const after = await createSourceSnapshot((await (dependencies.indexBuilder || buildProjectIndex)(c)).index);
      report.sourceSnapshot = { before: before.sourceVersion, after: after.sourceVersion };
      report.sourceStateVerified = before.sourceVersion === after.sourceVersion;
      report.projectRoot = c.projectRoot; report.projectId = c.projectId; report.workspaceInstanceId = c.workspaceInstanceId;
      if (!report.sourceStateVerified) { report.outcome = "Inconclusive"; report.failureClass = "SourceChanged"; }
      const name = String(o.spec.scenarioId).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
      const reportPath = await writeWorkspaceJson(c, `playtests/goals/${name}-${randomUUID()}.json`, report);
      return { ...report, reportPath, releaseEvidencePublished: false };
    },
    "install-restore": restoreProjectInstallation, "bridge-recover": recoverBridge,
    "work-begin": beginSemanticWork, "meaning-refresh": refreshSemanticLifecycle, "meaning-claim": claimSemanticJobs,
    "meaning-complete": completeSemanticJob, "work-finish": finishSemanticWork, "meaning-status": readSemanticLifecycle,
    "meaning-watch": watchSemanticLifecycle, "graph-sync": syncProductionGraph,
    "context": async (o) => { await refreshSemanticLifecycle(o); return queryProjectIndex(o); },
    "knowledge-ingest": ingestPlaytestKnowledge, "knowledge-query": queryPlaytestKnowledge, "knowledge-transfer-import": importProductionExperience,
    "knowledge-catalog": async (o) => manageKnowledgeCatalog(["BindReview", "Approve", "List"].includes(o.operation)
      ? { ...o, currentSourceVersion: (await readSnapshot()).sourceVersion } : o),
    "knowledge-diagnostic": async (o) => readDiagnosticExperience({ ...o, sourceVersion: (await readSnapshot()).sourceVersion }),
    "knowledge-reuse": async (o) => planKnowledgeReuse({ ...o, currentSnapshot: await createSourceSnapshot((await buildProjectIndex(c)).index) }),
    "visual-create": async (o) => o.needOnly === true ? assessVisualNeed(o) : o.executionIdentity
      ? createExecutionVisualReview({ ...o, identity: o.executionIdentity })
      : createVisualReview({ ...o, sourceVersion: (await createSourceSnapshot((await buildProjectIndex(c)).index)).sourceVersion }),
    "visual-observe": importVisualObservation,
    "visual-frame": readVisualFrame,
    "visual-evaluate": async (o) => {
      if (!o.visualRepair) return evaluateVisualReview(o);
      const result = await assessVisualRepair({ ...o, ...o.visualRepair, projectRoot: c.projectRoot, workspaceRoot: c.workspaceRoot });
      const reportPath = await writeWorkspaceJson(c, `reports/visual/repair-${randomUUID()}.json`, result); return { ...result, reportPath };
    },
    "experiment-create": createExperimentPlan, "experiment-import": importExperimentRun, "experiment-analyze": analyzeExperiment,
    "experiment-next": async (o) => {
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(o.experimentId)) throw new Error("Invalid experimentId");
      const directory = path.join(c.workspaceRoot, "reports/experiments", o.experimentId);
      const plan = JSON.parse(await readFile(path.join(directory, "plan.json"), "utf8"));
      const results = await readFile(path.join(directory, "results.json"), "utf8").then(JSON.parse).catch((e) => { if (e.code === "ENOENT") return { runs: [] }; throw e; });
      const trial = plan.trials.find((t) => !results.runs.some((r) => r.trialId === t.id));
      return { experimentId: o.experimentId, complete: !trial, trial, task: plan.tasks.find((t) => t.id === trial?.taskId), conditions: plan.conditions,
        instructions: "Run this task with its declared source, treatment and cold/warm reset. Import measured usage, timing, intervention and defect metrics. Missing metrics stay unknown." };
    },
    "pipeline-create": createProductionPipeline, "pipeline-status": readProductionPipeline, "pipeline-submit": submitProductionStage,
    "pipeline-control": controlProductionPipeline, "pipeline-advance": (o) => advanceProductionPipeline({ ...o, handlers: {
      Compile: async ({ projectRoot }) => {
        const result = await runUnityValidationPreflight({ ...o.validationOptions, unityProjectPath: projectRoot });
        await writeCompileGateReport(result); if (result.status !== "Passed") await writeCompileBlockedEvidence(result);
        return result;
      },
      Playtest: async ({ stage, sourceSnapshot }) => {
        const adapter = createUnityPlaytestAdapter({ ...o.validationOptions, expectedProjectPath: c.projectRoot, sourceVersion: sourceSnapshot.sourceVersion });
        const storedReviewer = stage.visualRequestId ? await createStoredVisualReviewer({ ...c, requestId: stage.visualRequestId }) : null;
        const reviewer = storedReviewer ? async (args) => {
          const observation = await storedReviewer(args);
          if (observation.sourceVersion !== sourceSnapshot.sourceVersion) throw new Error("Visual observation belongs to another source version");
          return observation;
        } : undefined;
        const report = await runPlaytest(stage.spec, adapter, { visualReviewer: reviewer });
        const after = await createSourceSnapshot((await buildProjectIndex(c)).index);
        report.sourceStateVerified = sourceSnapshot.sourceVersion === after.sourceVersion;
        report.sourceSnapshot = { before: sourceSnapshot.sourceVersion, after: after.sourceVersion };
        if (!report.sourceStateVerified) { report.outcome = "Inconclusive"; report.runtimeVerified = false; report.playerInputVerified = false; }
        const snapshotPath = path.join(c.workspaceRoot, "playtests/sources", `${sourceSnapshot.sourceVersion}.json`);
        await writeArtifact(snapshotPath, `${JSON.stringify(sourceSnapshot, null, 2)}\n`); report.sourceSnapshot.path = snapshotPath;
        await publishPlaytestEvidence({ ...c, report, spec: stage.spec, snapshot: sourceSnapshot });
        return report;
      },
      Visual: async ({ stage }) => {
        const result = await evaluateVisualReview({ ...c, requestId: stage.requestId });
        return { ...result, outcome: result.verdict === "Confirmed" ? "Passed" : result.verdict === "Denied" ? "Failed" : "Inconclusive" };
      },
      Release: async ({ stage, sourceSnapshot }) => {
        const options = o.validationOptions?.gameReleaseSecurity;
        if (!options && stage.requireGameReleaseSecurity !== true) return (await createReleaseReadinessReport({ write: true })).data;
        if (!options) return { decision: "Not Release Ready", gameReleaseSecurity: {
          decision: "Blocked", blockers: ["A staged release and evidence are required by this plan."]
        } };
        const { auditGameRelease } = await import("./game-release-security.mjs");
        const security = await auditGameRelease({
          ...options,
          expectedSourceDigest: sourceSnapshot.sourceVersion
        });
        const { data } = await createReleaseReadinessReport({ write: true });
        return { ...data, decision: security.decision === "Passed" ? data.decision : "Not Release Ready",
          gameReleaseSecurity: security };
      },
      ...dependencies.handlers
    } })
  };
  const dispatchStart = tick();
  let result;
  try {
    result = await actions[request.action]({ ...options, ...c, ...dependencies });
    note("dispatch", {}, dispatchStart);
  } catch (error) {
    note("error", { status: "Failed" }, dispatchStart);
    throw error;
  }
  return request.action.startsWith("pipeline-") ? publicProductionRun(result) : result;
}

async function writeWorkspaceJson(c, relative, value) {
  const root = await realpath(c.workspaceRoot), target = await physicalPath(path.join(c.workspaceRoot, relative));
  const rel = path.relative(root, target);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error("Generated artifact escapes workspace");
  await writeArtifact(target, `${JSON.stringify(value, null, 2)}\n`);
  return target;
}

async function physicalPath(file) {
  const absolute = path.resolve(file);
  try { return await realpath(absolute); }
  catch (error) { if (error.code !== "ENOENT") throw error; return path.join(await physicalPath(path.dirname(absolute)), path.basename(absolute)); }
}
