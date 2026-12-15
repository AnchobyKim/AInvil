import { decodeContextState, encodeContextState, beginRequiredReads } from "./phase2-context.mjs";
import { specialistProfiles as readProfiles } from "./specialist-router.mjs";
import { note, tick, encoded } from "./phase1-observation.mjs";
import { readFile, realpath, unlink, stat } from "node:fs/promises";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { writeArtifact, writeImmutableArtifact } from "./artifact-io.mjs";
import { semanticWorkspace, beginSemanticWork, finishSemanticWork, withSemanticWorkspaceLock } from "./semantic-lifecycle.mjs";
import { syncProductionGraph } from "./production-sync.mjs";
import { buildProjectIndex } from "./index-store.mjs";
import { createSourceSnapshot } from "./source-snapshot.mjs";
import { resolveWorkflowPolicy, evaluateWorkflowEvidence } from "./workflow-policy.mjs";
import { planTaskContext } from "./context-planner.mjs";
import { routeSpecialistTask, prepareSpecialistTask, validateSpecialistResult } from "./specialist-router.mjs";
import { usingContract, checkExperiment, pinExperiment, checkPin, retainFloors, mandatoryContext, buildObligations,
  missingPreparation, checkExperimentalSubmission } from "./phase2-policy.mjs";
import { readIndependentReview } from "./independent-review.mjs";
import { validatePlaytestSpec } from "./playtest-harness.mjs";
import { assertExecutionRevision, executionRevision, createExecutionAttempt, createExecutionEnvelope, executionFingerprint,
  validateIntegratedContract, getIntegratedContractSupport, assertIntegratedClient, reserveIntegratedBudget } from "./execution-contract.mjs";
import { boundedExecutionCall } from "./execution-contract.mjs";
import { executionArtifactStore, commitExecutionPacket, readExecutionCommit, retainCollectionFailure,
  validateRequiredScenarioManifest, requiredScenarioSegments, assessRequiredPath } from "./playtest-publication.mjs";
import { normalizeProjectPath } from "./validation-coverage.mjs";
import { inspectVisualReview, assessVisualNeed, inspectExecutionRender } from "./visual-review.mjs";
import { readReviewRun } from "./review-modules.mjs";

const types = new Set(["Design", "Implement", "Semantic", "Graph", "Compile", "Playtest", "Visual", "Review", "Release"]);
const validation = new Set(["Compile", "Playtest", "Visual", "Release"]);
const host = new Set(["Design", "Implement", "Review"]);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const safe = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(id);
const save = async (c, run) => {
  const revision = executionRevision(run) + 1;
  if (!Number.isSafeInteger(revision)) throw new Error("Execution revision exhausted");
  for (const stage of run.stages) {
    const attempt = stage.attempts.at(-1);
    stage.executionEnvelope = createExecutionEnvelope({ projectId: run.projectId, workspaceInstanceId: run.workspaceInstanceId,
      runId: run.runId, stageId: stage.id, attemptId: attempt?.attemptId || null, taskId: stage.taskId || null,
      requirementIds: run.requirementIds, acceptanceIds: stage.acceptanceIds || stage.spec?.acceptanceIds || [], inputSnapshot: attempt?.inputSnapshot || null,
      executionStatus: stage.status === "Pending" ? "Planned" : ["Executing", "Reconciling"].includes(stage.status) ? "Running"
        : ["Succeeded", "Failed", "Cancelled"].includes(stage.status) ? stage.status : "Blocked",
      applicationStatus: attempt?.applicationStatus || "Unknown", validationOutcome: attempt?.validationOutcome || "NotChecked",
      artifactRefs: (Array.isArray(stage.result?.outputs) ? stage.result.outputs : []).map((output) => `${output.root}:${output.path}`),
      evidenceRefs: Array.isArray(stage.result?.evidenceRefs) ? stage.result.evidenceRefs : [], error: attempt?.error || null });
  }
  // The caller holds the existing workspace lock for mutations. State and events share one write.
  const agentRequest = run.agentRequest ? { ...run.agentRequest, expectedRevision: revision } : undefined;
  await writeArtifact(path.join(c.workspaceRoot, "workflow/pipelines", `${run.runId}.json`), `${encoded("state-json", JSON.stringify(encodeContextState({ ...run, revision, ...(agentRequest ? { agentRequest } : {}) }), null, 2))}\n`);
  run.revision = revision;
  if (agentRequest) run.agentRequest = agentRequest;
};

export function createFirstPlayablePlan(brief) {
  if (!brief || typeof brief !== "object" || Array.isArray(brief)) throw new Error("Supply a first-playable-2d brief.");
  if (brief.task?.kind === "document") throw new Error("A first-playable-2d brief requires a gameplay task.");
  if (!Array.isArray(brief.acceptanceIds) || !brief.acceptanceIds.length) throw new Error("A first-playable-2d brief requires acceptanceIds.");
  if (Array.isArray(brief.playtestSpec?.acceptanceIds) && brief.playtestSpec.acceptanceIds.some((id) => !brief.acceptanceIds.includes(id))) {
    throw new Error("The playtest acceptance IDs must belong to the first-playable brief.");
  }
  const stages = [
    { id: "design", type: "Design", dependsOn: [], outputs: [brief.designOutput],
      instructions: "Capture the confirmed core action, success, failure and recovery rules with the acceptance criteria in a single brief." },
    { id: "implement", type: "Implement", dependsOn: ["design"], outputs: brief.implementationOutputs,
      instructions: "Build the playable slice, connect real controls and expose the declared read-only consumption and gameplay-effect probes. Capture the intended build and play steps." },
    { id: "semantic", type: "Semantic", dependsOn: ["implement"] },
    { id: "graph", type: "Graph", dependsOn: ["semantic"] },
    { id: "compile", type: "Compile", dependsOn: ["graph"] },
    { id: "input", type: "Playtest", dependsOn: ["compile"], requirePlayerInput: true, spec: brief.playtestSpec }
  ];
  if (brief.visualRequestId !== undefined) {
    stages.push({ id: "visual", type: "Visual", dependsOn: ["input"], requestId: brief.visualRequestId });
  }
  stages.push({ id: "review", type: "Review", dependsOn: [stages.at(-1).id], outputs: [brief.reviewOutput],
    instructions: "Report independently measured results, first-player build evidence when present, launch controls and remaining verification gaps." });
  return {
    objective: brief.objective,
    requirementIds: brief.requirementIds,
    acceptanceIds: brief.acceptanceIds,
    requireIndependentReview: brief.requireIndependentReview,
    task: { ...brief.task, runtime: true, requiresInput: true },
    policy: { mode: "lightweight", ...brief.policy },
    stages
  };
}

export function validateProductionPlan(plan) {
  const errors = checkExperiment(plan);
  if (plan?.integrated !== undefined) errors.push(...validateIntegratedContract(plan.integrated));
  if (!plan || typeof plan.objective !== "string" || !plan.objective.trim()) errors.push("objective is required");
  if (!Array.isArray(plan?.requirementIds) || !plan.requirementIds.length || plan.requirementIds.some((id) => !/^REQ-[A-Za-z0-9-]+$/.test(id))) errors.push("requirementIds are required");
  if (plan?.requireIndependentReview !== undefined && typeof plan.requireIndependentReview !== "boolean") errors.push("requireIndependentReview must be boolean");
  if (plan?.acceptanceIds !== undefined && (!Array.isArray(plan.acceptanceIds) || plan.acceptanceIds.some((id) => typeof id !== "string" || !/^AC-[A-Za-z0-9-]+$/.test(id)))) errors.push("acceptanceIds must contain AC IDs");
  if (plan?.task?.acceptanceIds !== undefined && (!Array.isArray(plan.task.acceptanceIds) || plan.task.acceptanceIds.some((id) => typeof id !== "string" || !/^AC-[A-Za-z0-9-]+$/.test(id)))) errors.push("task.acceptanceIds must contain AC IDs");
  const stages = plan?.stages;
  if (!Array.isArray(stages) || !stages.length || stages.length > 100) return [...errors, "Supply 1–100 stages"];
  const seen = new Set();
  for (const stage of stages) {
    if (plan.integrated && stage.timeoutMs !== undefined && (!Number.isSafeInteger(stage.timeoutMs) || stage.timeoutMs < 1 || stage.timeoutMs > 300000)) errors.push(`${stage.id}: invalid integrated stage timeoutMs`);
    if (!safe(stage.id) || seen.has(stage.id)) errors.push("Stages need unique safe IDs");
    if (!types.has(stage.type)) errors.push(`Unknown stage type: ${stage.type}`);
    if (stage.requireIndependentReview !== undefined && (typeof stage.requireIndependentReview !== "boolean" || stage.type !== "Review")) errors.push(`${stage.id}: requireIndependentReview is a Review-stage boolean`);
    if (stage.requireSpecialists !== undefined && typeof stage.requireSpecialists !== "boolean") errors.push(`${stage.id}: requireSpecialists must be boolean`);
    if (stage.acceptanceIds !== undefined && (!Array.isArray(stage.acceptanceIds) || stage.acceptanceIds.some((id) => typeof id !== "string" || !/^AC-[A-Za-z0-9-]+$/.test(id)))) errors.push(`${stage.id}: invalid acceptanceIds`);
    if (stage.type === "Review" && (plan.requireIndependentReview === true || stage.requireIndependentReview === true) && !(stage.acceptanceIds || plan.acceptanceIds || plan.task?.acceptanceIds)?.length) errors.push(`${stage.id}: independent review requires acceptanceIds`);
    if (!Array.isArray(stage.dependsOn) || stage.dependsOn.some((id) => !seen.has(id))) errors.push(`${stage.id}: dependencies must precede stage (acyclic order)`);
    if (host.has(stage.type) && (!Array.isArray(stage.outputs) || !stage.outputs.length || stage.outputs.some((v) => !v || !["project", "workspace"].includes(v.root) || typeof v.path !== "string" || !v.path || path.isAbsolute(v.path) || v.path.split(/[\\/]/).includes("..")))) errors.push(`${stage.id}: host stages need safe expected outputs`);
    if (stage.type === "Playtest") {
      if (!stage.spec) errors.push(`${stage.id}: playtest spec is required`);
      else {
        errors.push(...validatePlaytestSpec(stage.spec).map((e) => `${stage.id}: ${e}`));
        if (stage.spec.requirementIds?.some((id) => !plan.requirementIds?.includes(id))) errors.push(`${stage.id}: playtest refers to requirements outside this plan`);
        if (stage.requirePlayerInput === true && stage.spec.track !== "PlayerInput") errors.push(`${stage.id}: player input requires the PlayerInput track`);
      }
    }
    if (stage.type === "Visual" && !stage.requestId) errors.push(`${stage.id}: sealed visual requestId is required`);
    seen.add(stage.id);
  }
  for (const type of ["Design", "Implement", "Semantic", "Graph", "Compile", "Review"]) if (!stages.some((s) => s.type === type)) errors.push(`Required production stage missing: ${type}`);
  const ancestors = (stage, result = new Set()) => { for (const id of stage.dependsOn || []) { if (result.has(id)) continue; result.add(id); const parent = stages.find((s) => s.id === id); if (parent) ancestors(parent, result); } return result; };
  const required = { Implement: ["Design"], Semantic: ["Implement"], Graph: ["Semantic"], Compile: ["Graph"], Playtest: ["Compile"], Visual: ["Compile"], Review: ["Compile"], Release: ["Review"] };
  for (const stage of stages) for (const type of required[stage.type] || []) if (![...ancestors(stage)].some((id) => stages.find((s) => s.id === id)?.type === type)) errors.push(`${stage.id} must depend on ${type}`);
  const reviews = stages.filter((s) => s.type === "Review");
  if (plan.task?.commercialRelease === true && !stages.some((stage) =>
    stage.type === "Release" && stage.requireGameReleaseSecurity === true)) {
    errors.push("A commercial release plan requires a Release stage with requireGameReleaseSecurity");
  }
  for (const stage of stages.filter((s) => validation.has(s.type) && s.type !== "Release")) if (!reviews.some((r) => ancestors(r).has(stage.id))) errors.push(`${stage.id} must be included in final review dependencies`);
  try {
    const policy = resolveWorkflowPolicy(plan.policy || {}, plan.task || {});
    if (policy.requiredChecks.includes("RuntimeState") && !stages.some((s) => s.type === "Playtest")) errors.push("Runtime task requires a Playtest stage");
    if (policy.requiredChecks.includes("RuntimeState") && plan.requirementIds?.some((id) => !stages.some((s) => s.type === "Playtest" && s.spec?.requirementIds?.includes(id)))) errors.push("Runtime scenario coverage is missing a planned requirement");
    if (policy.requiredChecks.includes("PlayerInput") && !stages.some((s) => s.type === "Playtest" && s.requirePlayerInput === true)) errors.push("Input task requires player-input playtest evidence");
    if (policy.requiredChecks.includes("VisualObservation") && !stages.some((s) => s.type === "Visual")) errors.push("Visual task requires a Visual stage");
  } catch (error) { errors.push(error.message); }
  return errors;
}

export async function createProductionPipeline(options) {
  if (options.profile !== undefined) {
    if (options.profile !== "first-playable-2d" || options.plan !== undefined) throw new Error("Supply either a full production plan or the first-playable-2d profile.");
    const plan = createFirstPlayablePlan(options.brief);
    const errors = validateProductionPlan(plan);
    if (errors.length) throw new Error(errors.join("; "));
    if (options.preview === true) return { plan, resolvedPolicy: resolveWorkflowPolicy(plan.policy, plan.task), applied: false };
    options = { ...options, plan };
  }
  const c = await semanticWorkspace(options), errors = validateProductionPlan(options.plan);
  if (errors.length) throw new Error(errors.join("; "));
  let integratedManifest;
  if (options.plan.integrated !== undefined) {
    assertIntegratedClient(options.clientSupport, await getIntegratedContractSupport());
    integratedManifest = await readIntegratedManifest(c, options.plan);
  }
  const runId = `PIPE-${randomUUID()}`;
  const session = await beginSemanticWork({ ...c, requirementIds: options.plan.requirementIds, indexBuilder: options.indexBuilder });
  const run = { schemaVersion: "1.0.0", runId, projectRoot: c.projectRoot, projectId: c.projectId, workspaceInstanceId: c.workspaceInstanceId, workId: session.workId,
    objective: options.plan.objective, requirementIds: options.plan.requirementIds, acceptanceIds: options.plan.acceptanceIds || options.plan.task?.acceptanceIds || [], requireIndependentReview: options.plan.requireIndependentReview === true, policy: options.plan.policy || {}, task: options.plan.task || {},
    resolvedPolicy: resolveWorkflowPolicy(options.plan.policy || {}, options.plan.task || {}), status: "Ready", createdAt: new Date().toISOString(),
    stages: options.plan.stages.map((s) => ({ ...s, status: "Pending", attempts: [], result: null })), events: [] };
  if (usingContract(run)) run.experimentalRoutingPin = await pinExperiment(run, integratedPlanFingerprint(run), options.plan.requireIndependentReview);
  if (integratedManifest) {
    run.executionProfile = "IntegratedI1";
    run.integrated = structuredClone(options.plan.integrated);
    run.integratedState = { contractFingerprint: executionFingerprint(run.integrated), planFingerprint: integratedPlanFingerprint(run),
      manifest: integratedManifest, startedAtMs: null, deadlineAtMs: null, lastObservedAt: null, reservations: [] };
  }
  await save(c, run); return run;
}

async function load(options, { readOnly = false, safety = false, assessmentRead = false } = {}) {
  const c = await semanticWorkspace(options);
  if (!safe(options.runId)) throw new Error("Invalid runId");
  const run = decodeContextState(JSON.parse(await readFile(path.join(c.workspaceRoot, "workflow/pipelines", `${options.runId}.json`), "utf8")));
  if (run.projectRoot !== c.projectRoot || run.runId !== options.runId) throw new Error("Pipeline project/ID mismatch");
  if (run.projectId && run.projectId !== c.projectId || run.workspaceInstanceId && run.workspaceInstanceId !== c.workspaceInstanceId) throw new Error("Pipeline belongs to another project/workspace instance; historical runs cannot inherit execution ownership");
  safety = safety && run.stages?.some((s) => s.attempts?.some((a) => a.execution?.identity?.runId === run.runId));
  if (assessmentRead && !readOnly) throw new Error("Assessment inspection cannot authorize mutation");
  safety ||= assessmentRead;
  if (!safety && validateProductionPlan(run).length) throw new Error("Stored pipeline contract is invalid");
  if (!safety && (usingContract(run) || run.experimentalRoutingPin)) await checkPin(run, integratedPlanFingerprint(run));
  if (!safety && (run.executionProfile === "IntegratedI1" || run.integrated !== undefined || run.integratedState !== undefined)) {
    if (run.executionProfile !== "IntegratedI1" || !run.integrated || !run.integratedState
      || run.integratedState.contractFingerprint !== executionFingerprint(run.integrated)
      || run.integratedState.planFingerprint !== integratedPlanFingerprint(run)
      || executionFingerprint(run.resolvedPolicy) !== executionFingerprint(resolveWorkflowPolicy(run.policy, run.task))) throw integratedFailure("IntegratedPlanDrift", "Stored integrated plan changed or lost its contract");
    if (!readOnly) assertIntegratedClient(options.clientSupport, await getIntegratedContractSupport());
    const manifest = await readIntegratedManifest(c, run);
    if (executionFingerprint(manifest) !== executionFingerprint(run.integratedState.manifest)) throw integratedFailure("IntegratedManifestDrift", "Stored scenario manifest changed");
    validateIntegratedLedger(run);
  }
  run.revision = executionRevision(run);
  if (options.expectedRevision !== undefined && options.submission?.expectedRevision !== undefined && options.expectedRevision !== options.submission.expectedRevision) throw new Error("Conflicting expected revisions");
  assertExecutionRevision(run, options.expectedRevision ?? options.submission?.expectedRevision);
  return { c, run };
}
function hasLegacyGuidance(agentRequest) {
  return agentRequest && JSON.stringify(agentRequest).includes('"sourceKind":"PinnedUpstreamExcerpt"');
}

export function publicProductionRun(run) {
  if (!hasLegacyGuidance(run?.agentRequest)) return run;
  const { agentRequest: _legacy, ...publicRun } = run;
  return { ...publicRun, nextAction: { action: "pipeline-advance", reason: "Rebuild the host packet with current AInvil-authored guidance." } };
}

export async function readProductionPipeline(options) {
  if (options.safetyStatus) return readProductionExecutionStatus(options);
  const { c, run } = await load(options, { readOnly: true });
  if (run.integrated && (options.completion === true || run.status === "Complete")) {
    run.completionAssessment = await assessCompletion(c, run, options);
    if (run.status === "Complete" && !run.completionAssessment.scopeAccepted) { run.storedStatus = "Complete"; run.status = "AwaitingValidation"; }
  }
  return publicProductionRun(run);
}

const integratedFailure = (code, message) => Object.assign(new Error(message), { code });
const integratedPlanFingerprint = (plan) => executionFingerprint({ objective: plan.objective, requirementIds: plan.requirementIds,
  acceptanceIds: plan.acceptanceIds || plan.task?.acceptanceIds || [], policy: plan.policy || {}, task: plan.task || {},
  requireIndependentReview: plan.requireIndependentReview === true, stages: plan.stages.map((s) => {
    const contract = stageContract(s);
    // HOST-* is runtime correlation. Visual requestId is authored proof identity.
    if (host.has(s.type)) delete contract.requestId;
    return contract;
  }) });

async function readIntegratedManifest(c, plan) {
  const root = await realpath(c.workspaceRoot), file = await realpath(path.join(root, plan.integrated.manifestRef.slice(10)));
  const rel = path.relative(root, file);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw integratedFailure("IntegratedManifestInvalid", "Manifest escapes workspace");
  if ((await stat(file)).size > 1024 * 1024) throw integratedFailure("IntegratedManifestInvalid", "Scenario manifest exceeds 1 MiB");
  const bytes = await readFile(file);
  if (digest(bytes) !== plan.integrated.manifestSha256) throw integratedFailure("IntegratedManifestDrift", "Scenario manifest hash mismatch");
  const value = JSON.parse(bytes.toString("utf8"));
  if (value.schemaVersion !== "1.0.0" || !Array.isArray(value.scenarios) || !value.scenarios.length || value.scenarios.length > 100) throw integratedFailure("IntegratedManifestInvalid", "Supply 1–100 versioned required scenarios");
  const errors = validateRequiredScenarioManifest(value, plan);
  if (errors.length) throw integratedFailure("IntegratedManifestInvalid", errors.join("; "));
  return { ref: plan.integrated.manifestRef, sha256: digest(bytes), value };
}

async function completionArtifact(c, ref, sha256, { json = true, limit = 16 * 1024 * 1024 } = {}) {
  const match = /^(project|workspace):(.+)$/.exec(typeof ref === "string" ? ref : "");
  const base = match?.[1] === "project" ? c.projectRoot : c.workspaceRoot;
  if (!ref || match && (path.isAbsolute(match[2]) || match[2].split(/[\\/]/).includes(".."))) throw new Error("Unsafe completion evidence reference");
  const file = await realpath(match ? path.resolve(base, match[2]) : path.resolve(c.workspaceRoot, ref));
  if (![c.workspaceRoot, c.projectRoot].some((root) => { const rel = path.relative(root, file); return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel); })) throw new Error("Completion evidence escapes project/workspace");
  const info = await stat(file); if (!info.isFile() || info.size > limit) throw new Error("Completion evidence byte limit exceeded");
  const bytes = await readFile(file), actual = digest(bytes);
  if (sha256 && actual !== sha256) throw new Error("Completion evidence hash mismatch");
  return { ref, sha256: actual, bytes: bytes.length, ...(json ? { data: JSON.parse(bytes.toString("utf8")) } : {}) };
}

async function completionBundle(c, run, stage, budget) {
  const a = stage.attempts?.at(-1), e = a?.execution;
  const bundle = { stageId: stage.id, errors: [], cancelled: stage.status === "Cancelled", spec: stage.spec };
  if (!e || e.collectionStatus !== "Collected" || !e.commit) return { ...bundle, errors: ["CollectionMissing"] };
  try {
    const identity = e.identity;
    if (identity.attemptId !== a.attemptId || identity.runId !== run.runId || identity.stageId !== stage.id || identity.stageType !== stage.type
      || identity.projectId !== c.projectId || identity.workspaceInstanceId !== c.workspaceInstanceId
      || identity.inputFingerprint !== a.inputFingerprint || executionFingerprint(a.inputSnapshot) !== a.inputFingerprint
      || identity.sourceVersion !== a.inputSnapshot.sourceVersion || identity.adapterId !== e.descriptor.adapterId
      || identity.backendId !== e.descriptor.backendId || identity.environmentHash !== e.descriptor.environmentHash
      || (identity.backendInstanceId || null) !== (e.descriptor.backendInstanceId || null)) throw new Error("ExecutionIdentityMismatch");
    const directory = (await executionArtifactStore(c, identity, { create: false })).directory;
    const anchor = await completionArtifact(c, path.join(directory, "commit.json"), e.commit.sha256, { limit: 1024 * 1024 });
    if (path.resolve(e.commit.ref) !== path.join(directory, "commit.json")) throw new Error("ForeignCommitReference");
    for (const item of Object.values(anchor.data.artifacts || {})) {
      if (path.dirname(item.ref) !== directory || path.dirname(await realpath(item.ref)) !== directory) throw new Error("ForeignArtifactReference");
      const info = await stat(item.ref); budget.bytes += info.size;
      if (info.size > 16 * 1024 * 1024 || budget.bytes > 64 * 1024 * 1024) throw new Error("CompletionEvidenceBudgetExceeded");
    }
    const sealedSpec = a.inputSnapshot.input.stage.spec;
    const saved = await readExecutionCommit(c, identity, sealedSpec);
    const scopeStale = stage.type === "Playtest" && executionFingerprint(sealedSpec) !== executionFingerprint(stage.spec);
    for (const name of ["request", "accepted", "started"]) {
      const receipt = (await completionArtifact(c, saved.receipt.artifacts[name].ref, saved.receipt.artifacts[name].sha256)).data;
      if (executionFingerprint(receipt.identity) !== executionFingerprint(identity) || name === "accepted" && receipt.accepted !== true
        || name === "started" && (receipt.started !== true || executionFingerprint(receipt.target) !== executionFingerprint(saved.packet.target))) throw new Error("StartOrRequestReceiptMismatch");
    }
    const stop = e.stopReadback;
    let safetyVerified = executionFingerprint(stop?.identity ?? null) === executionFingerprint(identity) && stop?.termination?.observed === true
      && stop.termination.executionQuiescent === true && saved.packet.termination.observed === true && saved.packet.termination.executionQuiescent === true
      && !["Unknown", "PartiallyApplied"].includes(a.applicationStatus) && saved.packet.cleanup?.status === "Passed" && saved.packet.cleanup.restored === true;
    if (e.descriptor.ownershipProtocol) {
      const owned = await completionArtifact(c, path.join(directory, "ownership.json"));
      const release = e.ownershipRelease && await completionArtifact(c, e.ownershipRelease.ref, e.ownershipRelease.sha256);
      const proof = e.ownership;
      safetyVerified &&= executionFingerprint(owned.data) === executionFingerprint(proof) && e.ownershipState === "Released"
        && proof.attemptId === identity.attemptId && proof.workspaceInstanceId === identity.workspaceInstanceId && proof.backendInstanceId === identity.backendInstanceId
        && release?.data.executionQuiescent === true && release.data.environmentRestored === true
        && release.data.owner?.attemptId === identity.attemptId && release.data.owner.workspaceInstanceId === identity.workspaceInstanceId
        && release.data.owner.backendInstanceId === identity.backendInstanceId && release.data.owner.generation === proof.generation;
    }
    Object.assign(bundle, { identity, packet: saved.packet, receipt: saved.receipt, spec: sealedSpec, safetyVerified,
      adapterVersion: e.descriptor.version, descriptor: e.descriptor, attempt: a, commit: saved.receipt.commit, scopeStale,
      stageStatus: stage.status, originalValidationOutcome: a.validationOutcome });
  } catch (error) { bundle.errors.push(error.message === "StaleScenarioSpec" ? "StaleScenarioSpec" : `CollectionInvalid:${error.message}`); }
  return bundle;
}

async function completionReviewModules(c, run, options, sourceVersion) {
  const refs = [...new Set([...(options.completionFindingReviewRefs || []), ...(options.submission?.findingReviewRefs || []),
    ...run.stages.filter((s) => s.type === "Review").flatMap((s) => [...(s.result?.findingReviewRefs || []), ...Object.values(s.result?.reviews || {}).map((r) => r.recordRef)]),
    ...Object.values(options.submission?.reviews || {}).map((r) => r.recordRef)])];
  if (refs.length > 100) throw new Error("Review evidence count limit exceeded");
  const findings = new Set(), modules = new Set(), proofs = [], diagnostics = [];
  for (const ref of refs) {
    try {
      const artifact = await completionArtifact(c, ref, null, { limit: 2 * 1024 * 1024 });
      if (!artifact.data.reviewId || !Array.isArray(artifact.data.modules)) continue;
      const record = await readReviewRun({ ...c, reviewId: artifact.data.reviewId });
      if (executionFingerprint(record) !== executionFingerprint(artifact.data) || !run.requirementIds.every((id) => record.requirementIds.includes(id))) continue;
      for (const module of record.modules.filter((m) => m.status === "Completed")) {
        const owned = record.findings.filter((f) => f.moduleId === module.moduleId);
        if (record.sourceVersion !== sourceVersion && (!owned.length || owned.some((f) => f.revalidation?.sourceVersion !== sourceVersion))) continue;
        if (!module.evidence?.length) continue;
        for (const proof of module.evidence) await completionArtifact(c, proof.ref, proof.sha256, { json: false });
        let valid = true;
        for (const finding of owned) {
          if (finding.status !== "Revalidated" || finding.revalidation?.sourceVersion !== sourceVersion) { diagnostics.push({ ref, findingId: finding.id, error: "Finding revalidation is not current" }); valid = false; break; }
          const proof = (await completionArtifact(c, finding.revalidation.ref, finding.revalidation.sha256)).data;
          const proofProject = typeof proof.projectRoot === "string" ? await realpath(path.resolve(proof.projectRoot)).catch(() => null) : null;
          if (!(proof.status === "Passed" || proof.outcome === "Passed") || proof.sourceVersion !== sourceVersion
            || !finding.requirementIds.every((id) => proof.requirementIds?.includes(id)) || normalizeProjectPath(proofProject) !== normalizeProjectPath(c.projectRoot)) { diagnostics.push({ ref, findingId: finding.id, error: "Finding proof scope mismatch" }); valid = false; break; }
          for (const item of finding.changedArtifacts || []) await completionArtifact(c, item.ref, item.sha256, { json: false });
        }
        if (valid) { modules.add(module.moduleId); owned.forEach((f) => findings.add(f.id)); }
      }
      proofs.push({ ref: artifact.ref, sha256: artifact.sha256, reviewId: record.reviewId });
    } catch (error) { diagnostics.push({ ref, error: error.message }); }
  }
  return { findings, modules, proofs, diagnostics };
}

async function completionBoundary(c, pathResult, scenario, bundles) {
  const declared = requiredScenarioSegments(scenario);
  for (let i = 1; i < declared.length; i++) {
    const prior = bundles.find((b) => b.stageId === declared[i - 1].stageId), next = bundles.find((b) => b.stageId === declared[i].stageId), b = declared[i].boundary;
    try {
      if (!prior?.packet || !next?.packet || !b || prior.identity.attemptId === next.identity.attemptId
        || prior.packet.target.sessionId === next.packet.target.sessionId || prior.identity.sourceVersion !== next.identity.sourceVersion
        || prior.identity.planFingerprint !== next.identity.planFingerprint || prior.identity.environmentHash !== next.identity.environmentHash
        || prior.identity.backendId !== next.identity.backendId || prior.identity.backendInstanceId !== next.identity.backendInstanceId
        || prior.adapterVersion !== next.adapterVersion) throw new Error("Session/source/plan/environment continuity mismatch");
      const linkRef = next.packet.raw.segmentLink;
      if (!linkRef?.sha256) throw new Error("No commit-bound segment link");
      const link = (await completionArtifact(c, linkRef.ref, linkRef.sha256, { limit: 256 * 1024 })).data;
      if (link.schemaVersion !== "1.0.0" || link.kind !== "SaveReload" || link.pathId !== scenario.pathId || link.checkpointId !== b.checkpointId
        || executionFingerprint(link.from) !== executionFingerprint({ identity: prior.identity, sessionId: prior.packet.target.sessionId, segmentId: declared[i - 1].segmentId })
        || executionFingerprint(link.to) !== executionFingerprint({ identity: next.identity, sessionId: next.packet.target.sessionId, segmentId: declared[i].segmentId })) throw new Error("Segment link identity mismatch");
      const saved = prior.packet.raw.saveCheckpoint;
      if (!saved || saved.checkpointId !== b.checkpointId || executionFingerprint(saved.artifact) !== executionFingerprint(link.checkpoint)) throw new Error("Checkpoint does not match original save receipt");
      const checkpoint = await completionArtifact(c, link.checkpoint.ref, link.checkpoint.sha256, { json: false });
      const after = (bundle, phase) => bundle.packet.trace.findLast((t) => t.type === "observation" && t.stepId === phase && t.effectsPassed === true && t.consumptionPassed === true)?.after;
      if (!prior.spec.observations.some((o) => o.name === b.saveHashObservation && o.role === "Gameplay")
        || after(prior, b.savePhaseId)?.[b.saveHashObservation] !== checkpoint.sha256
        || after(next, b.restorePhaseId)?.[b.restoreHashObservation] !== checkpoint.sha256) throw new Error("Save/restore production state hash observation missing");
      pathResult.segments[i].boundary = { status: "Connected", checkpointId: b.checkpointId, sha256: checkpoint.sha256, receiptRef: linkRef.ref };
    } catch (error) {
      pathResult.reasons.push(`SessionBoundaryInvalid:${error.message}`); pathResult.requiredPathSatisfied = false; pathResult.outcome = "Unverified";
    }
  }
}

function completionOutcome(paths, reasons, accepted) {
  if (accepted) return "ScopeAccepted";
  if (paths.some((p) => p.outcome === "Failed")) return "Failed";
  if (paths.some((p) => p.outcome === "Cancelled")) return "Cancelled";
  if (reasons.some((x) => /Stale|Drift/.test(x)) || paths.some((p) => p.outcome === "Stale")) return "Stale";
  if (paths.some((p) => p.outcome === "Blocked")) return "Blocked";
  if (paths.some((p) => !p.requiredPathSatisfied)) return paths.some((p) => p.segments.some((s) => s.phases?.some((x) => x.outcome === "Satisfied"))) ? "Partial" : "Unverified";
  if (reasons.some((x) => /RequiredGateUnverified|ContractInvalid|ScopeInvalid/.test(x))) return "Blocked";
  if (reasons.some((x) => /Awaiting.*(?:Review|Approval)/.test(x))) return "AwaitingReviewOrApproval";
  if (paths.length && paths.every((p) => p.requiredPathSatisfied) && !reasons.length) return "RequiredPathsSatisfied";
  return paths.some((p) => p.segments.some((s) => s.outcome === "Satisfied")) ? "Partial" : "Unverified";
}

async function assessCompletion(c, run, options) {
  const reasons = [], paths = [], bundles = [], environments = {}, budget = { bytes: 0 }, proofs = [];
  const visuals = new Map();
  const visualEvidence = (requestId) => { if (!visuals.has(requestId)) visuals.set(requestId, inspectVisualReview({ ...c, requestId })); return visuals.get(requestId); };
  let current, manifest, currentPlan;
  try {
    if (run.executionProfile !== "IntegratedI1" || !run.integrated || !run.integratedState) throw new Error("Integrated contract missing");
    if (validateProductionPlan(run).length || executionFingerprint(run.resolvedPolicy) !== executionFingerprint(resolveWorkflowPolicy(run.policy, run.task))) throw new Error("Stored plan/policy invalid or changed");
    currentPlan = integratedPlanFingerprint(run);
    if (currentPlan !== run.integratedState.planFingerprint || executionFingerprint(run.integrated) !== run.integratedState.contractFingerprint) reasons.push("PlanContractDrift");
    manifest = await readIntegratedManifest(c, run);
    if (executionFingerprint(manifest) !== executionFingerprint(run.integratedState.manifest)) reasons.push("ManifestSnapshotDrift");
    reasons.push(...validateRequiredScenarioManifest(manifest.value, run, { completeScope: true }).map((x) => `ManifestScopeInvalid:${x}`));
    validateIntegratedLedger(run);
  } catch (error) { reasons.push(`ManifestOrContractInvalid:${error.code || error.message}`); manifest = run.integratedState?.manifest; }
  try { current = await snapshot(c, options); } catch (error) { reasons.push(`CurrentSourceUnverified:${error.message}`); }
  const observerDeadline = Date.now() + 5000;
  const visualReviewRefs = options.visualReviewRefs || run.completionAssessment?.visualReviewRefs || {};
  if (typeof visualReviewRefs !== "object" || Array.isArray(visualReviewRefs) || Object.keys(visualReviewRefs).length > 100) throw new Error("Invalid visual review selection");
  const visualArtifacts = [];
  const visualContextProofs = [];
  const contextRefs = [...new Set([...(run.task?.requiredContext || []), ...(run.stages || []).flatMap((s) => s.requiredContext || [])].map((x) => x.ref))];
  if (contextRefs.length > 100) reasons.push("RequiredVisualContextBudgetExceeded");
  for (const ref of contextRefs.slice(0, 100)) {
    try {
      const proof = await completionArtifact(c, ref, null, { json: false, limit: 256000 });
      const m = /^(project|workspace):(.+)$/.exec(ref); if (!m) throw new Error("Contained requirement source required");
      visualArtifacts.push({ path: ref, content: (await readFile(path.join(m[1] === "project" ? c.projectRoot : c.workspaceRoot, m[2]), "utf8")).slice(0, 128000) });
      visualContextProofs.push({ ref, sha256: proof.sha256 });
    } catch { reasons.push("RequiredVisualContextUnavailable"); }
  }
  for (const s of (run.stages || []).filter((s) => ["Design", "Implement"].includes(s.type))) for (const output of s.result?.outputs || []) {
    const ref = `${output.root}:${output.path}`;
    try {
      await completionArtifact(c, ref, output.sha256, { json: false, limit: 256000 });
      const file = path.join(output.root === "project" ? c.projectRoot : c.workspaceRoot, output.path);
      visualArtifacts.push({ path: output.path, content: (await readFile(file, "utf8")).slice(0, 128000) });
    } catch { visualArtifacts.push({ path: output.path, description: "SourceArtifactUnavailable" }); }
  }
  const visualTask = { ...run.task, objective: `${run.objective} ${run.task?.objective || ""}` };
  const globalVisualNeed = assessVisualNeed({ task: visualTask, requirementIds: run.requirementIds, acceptanceIds: run.acceptanceIds, artifacts: visualArtifacts });
  const declarations = run.task?.visualRequirements || [];
  const declaredRenderTargets = declarations.filter((d) => assessVisualNeed({ task: { visualRequirements: [d] }, requirementIds: run.requirementIds, acceptanceIds: run.acceptanceIds }).level === "Rendered");
  const visualTargets = declaredRenderTargets.length ? declaredRenderTargets : globalVisualNeed.level === "Rendered"
    ? run.requirementIds.map((id) => ({ requirementId: id, acceptanceIds: run.acceptanceIds })) : [];
  const visualCoverageValid = !globalVisualNeed.reasons.includes("InvalidVisualRequirementContract") && declarations.every((d) => run.requirementIds.includes(d.requirementId) && d.acceptanceIds?.length && d.acceptanceIds.every((id) => run.acceptanceIds.includes(id)))
    && visualTargets.every((d) => manifest?.value?.scenarios?.some((s) => s.requirementIds.includes(d.requirementId) && d.acceptanceIds.every((id) => s.acceptanceIds.includes(id))));
  for (const stage of (run.stages || []).filter((s) => ["Compile", "Playtest", "Visual"].includes(s.type))) {
    const bundle = await completionBundle(c, run, stage, budget); bundles.push(bundle);
    if (!bundle.identity) continue;
    proofs.push({ stageId: stage.id, commit: bundle.commit, identity: bundle.identity });
    if (!environments[bundle.identity.adapterId] && typeof options.completionEnvironmentObserver === "function") {
      try {
        environments[bundle.identity.adapterId] = await boundedExecutionCall((signal) => options.completionEnvironmentObserver({
          identity: structuredClone(bundle.identity), descriptor: structuredClone(bundle.descriptor), signal, permission: "ReadOnly" }), observerDeadline);
      } catch (error) { /* Missing current environment never becomes an inherited pass. */ }
    }
  }
  if (manifest?.value?.scenarios && current) for (const scenario of manifest.value.scenarios) {
    try {
      const assessed = assessRequiredPath({ scenario, bundles, currentSnapshot: current, currentEnvironments: environments,
        manifestSha256: run.integrated.manifestSha256, planFingerprint: currentPlan, projectId: c.projectId, workspaceInstanceId: c.workspaceInstanceId });
      await completionBoundary(c, assessed, scenario, bundles);
      const pathBundles = requiredScenarioSegments(scenario).map((s) => bundles.find((b) => b.stageId === s.stageId)).filter(Boolean);
      const visualNeed = assessVisualNeed({ task: visualTask, requirementIds: scenario.requirementIds, acceptanceIds: scenario.acceptanceIds, artifacts: visualArtifacts });
      const visualRequired = scenario.visualRequired === true || pathBundles.some((b) => b.spec?.visualRequired === true) || visualNeed.level === "Rendered";
      assessed.runtimePathSatisfied = assessed.requiredPathSatisfied;
      assessed.visualGate = { required: visualRequired, need: visualNeed, outcome: visualRequired ? "Unverified" : visualNeed.level === "Data" ? "DataValidationOnly" : "NotRequired" };
      if (visualRequired) {
        try {
          const visualStage = run.stages.find((s) => s.type === "Visual" && s.id === scenario.visualStageId);
          const requestId = visualReviewRefs[scenario.pathId] || visualStage?.requestId;
          const review = await visualEvidence(requestId);
          if (review.sourceVersion !== current.sourceVersion || review.verdict !== "Confirmed" || !review.renderEvidence) throw new Error("Current native render review missing; legacy sealed frames have no I4 origin certification");
          const binding = review.renderEvidence;
          const b = pathBundles.find((b) => b.identity && executionFingerprint(b.identity) === executionFingerprint(binding.identity));
          if (!b?.packet || executionFingerprint(b.commit) !== executionFingerprint(binding.commit)) throw new Error("Review belongs to another execution commit");
          const render = await inspectExecutionRender({ ...c, packet: b.packet, descriptor: b.descriptor, ownership: b.attempt.execution.ownership, expected: b.spec.visualCapture });
          if (binding.imageSha256 !== render.image.sha256 || binding.receipt.sha256 !== render.receiptSeal.sha256
            || review.frames.length !== 1 || review.frames[0].sha256 !== render.image.sha256 || review.frames[0].kind !== "ActualUnityRender"
            || !scenario.requirementIds.every((id) => binding.requirementIds.includes(id)) || !scenario.acceptanceIds.every((id) => binding.acceptanceIds.includes(id))) throw new Error("Reviewed frame/scope differs from actual native capture");
          if (visualNeed.world3D && (!render.receipt.world3D?.observed || !render.receipt.world3D.objects?.length)) throw new Error("3D requirements lack world/camera projection evidence");
          assessed.visualGate = { required: true, need: visualNeed, outcome: "Satisfied", requestId: review.requestId, observationHash: review.observationHash, receipt: render.receiptSeal, kind: render.kind, assurance: render.assurance };
        } catch (error) { assessed.requiredPathSatisfied = false; assessed.outcome = "Partial"; assessed.reasons.push("RequiredVisualEvidenceMissing"); assessed.visualGate.reason = error.message; }
      }
      assessed.evidenceFingerprint = executionFingerprint({ scenario, commits: pathBundles.map((b) => b.commit || null), identities: pathBundles.map((b) => b.identity || null), ...(visualRequired ? { visualGate: assessed.visualGate, visualContextProofs } : {}) });
      assessed.approvalGate = { required: scenario.humanApprovalRequired === true, outcome: "NotRequired" };
      if (scenario.humanApprovalRequired) {
        try {
          const approval = await completionArtifact(c, scenario.approvalRef, null, { limit: 1024 * 1024 }), a = approval.data;
          if (a.actorType !== "User" || typeof a.actorId !== "string" || !a.actorId.trim() || a.decision !== "Approved" || a.runId !== run.runId || a.pathId !== scenario.pathId
            || a.sourceVersion !== current.sourceVersion || a.planFingerprint !== currentPlan || a.manifestSha256 !== run.integrated.manifestSha256
            || a.evidenceFingerprint !== assessed.evidenceFingerprint || executionFingerprint(a.requirementIds) !== executionFingerprint(scenario.requirementIds)
            || executionFingerprint(a.acceptanceIds) !== executionFingerprint(scenario.acceptanceIds)) throw new Error("User approval scope mismatch");
          assessed.approvalGate = { required: true, outcome: "Approved", ref: approval.ref, sha256: approval.sha256, assurance: "SourceReferencedUserDeclaration" };
        } catch { assessed.approvalGate = { required: true, outcome: "AwaitingApproval" }; reasons.push(`AwaitingHumanApproval:${scenario.pathId}`); }
      }
      paths.push(assessed);
    } catch (error) { paths.push({ pathId: scenario.pathId, outcome: "Unverified", requiredPathSatisfied: false, executionCollected: false, segments: [], reasons: [error.message] }); }
  }
  const gates = {};
  gates.VisualRequirementCoverage = { satisfied: visualCoverageValid, targets: visualTargets, need: globalVisualNeed };
  const subjects = (run.stages || []).filter((s) => ["Design", "Implement"].includes(s.type));
  gates.SubjectArtifacts = { satisfied: subjects.length > 0 && subjects.every((s) => s.status === "Succeeded" && s.result?.outputs?.length) };
  for (const subject of subjects) for (const output of subject.result?.outputs || []) {
    try { await completionArtifact(c, `${output.root}:${output.path}`, output.sha256, { json: false }); }
    catch { gates.SubjectArtifacts.satisfied = false; }
  }
  const closure = await completionReviewModules(c, run, options, current?.sourceVersion);
  const blockedFindings = (run.events || []).filter((e) => e.type === "RequiredReviewFindingBlocked" && e.sourceVersion === current?.sourceVersion)
    .flatMap((e) => e.findingIds).filter((id) => !closure.findings.has(id));
  gates.MandatoryFindings = { satisfied: blockedFindings.length === 0, unresolved: [...new Set(blockedFindings)], proofRefs: closure.proofs, diagnostics: closure.diagnostics };
  for (const type of ["Semantic", "Graph"]) {
    const stages = (run.stages || []).filter((s) => s.type === type);
    gates[type] = { satisfied: stages.length > 0 && stages.every((s) => s.status === "Succeeded" && s.sourceVersion === current?.sourceVersion) };
  }
  const compiles = bundles.filter((b) => run.stages.find((s) => s.id === b.stageId)?.type === "Compile");
  gates.Compile = { satisfied: compiles.length > 0 && compiles.every((b) => b.packet && !b.errors.length && b.safetyVerified
    && b.identity.sourceVersion === current?.sourceVersion && b.packet.result.status === "Passed" && b.packet.result.canEnterPlayMode === true
    && b.packet.result.compileStatus === "Passed" && b.packet.result.compileErrorCount === 0
    && b.packet.result.checks?.some((x) => /compile/i.test(x.id || x.checkId || x.type || "") && (x.ok === true || x.status === "Passed"))) };
  gates.ExecutionIdentity = { satisfied: bundles.length > 0 && bundles.every((b) => b.identity && !b.errors.length
    && b.identity.sourceVersion === current?.sourceVersion && b.identity.planFingerprint === currentPlan && b.identity.manifestSha256 === run.integrated?.manifestSha256
    && environments[b.identity.adapterId]?.environmentHash === b.identity.environmentHash
    && environments[b.identity.adapterId]?.backendId === b.identity.backendId
    && (environments[b.identity.adapterId]?.backendInstanceId || null) === (b.identity.backendInstanceId || null)
    && environments[b.identity.adapterId]?.adapterVersion === b.adapterVersion) };
  const visualStages = (run.stages || []).filter((s) => s.type === "Visual");
  if (visualStages.length || run.resolvedPolicy?.requiredChecks.includes("VisualObservation") || paths.some((p) => p.visualGate?.required)) {
    gates.Visual = { satisfied: paths.length > 0 && paths.filter((p) => p.visualGate?.required).every((p) => p.visualGate.outcome === "Satisfied") };
    for (const stage of visualStages) {
      try {
        const bundle = bundles.find((b) => b.stageId === stage.id), reviewed = await visualEvidence(stage.requestId);
        if (!bundle?.safetyVerified || stage.status !== "Succeeded" || stage.sourceVersion !== current?.sourceVersion
          || reviewed.sourceVersion !== current?.sourceVersion || reviewed.verdict !== "Confirmed") throw new Error("Visual evidence missing");
      } catch { gates.Visual.satisfied = false; }
    }
  }
  for (const [name, gate] of Object.entries(gates)) if (!gate.satisfied) reasons.push(`RequiredGateUnverified:${name}`);
  const reviews = (run.stages || []).filter((s) => s.type === "Review");
  gates.Review = { satisfied: reviews.length > 0 && reviews.every((s) => s.status === "Succeeded" && s.sourceVersion === current?.sourceVersion) };
  for (const review of reviews) if (review.status === "Succeeded") {
    try {
      for (const output of review.result.outputs || []) await completionArtifact(c, `${output.root}:${output.path}`, output.sha256, { json: false });
      if (!review.result.completionProofSnapshot?.length) throw new Error("No scope-bound review proof snapshot");
      for (const proof of review.result.completionProofSnapshot) await completionArtifact(c, proof.ref, proof.sha256, { json: false });
      const sourceMatches = (run.stages || []).filter((s) => ["Compile", "Playtest", "Visual"].includes(s.type)).every((s) => s.sourceVersion === current?.sourceVersion);
      const checks = { DocumentReview: { status: "Passed", proofRef: review.result.outputs[0].path, sourceMatches: true },
        Compile: { status: gates.Compile.satisfied ? "Passed" : "Blocked", proofRef: "I3:CompileCommits", sourceMatches },
        RuntimeState: { status: paths.length && paths.every((p) => p.requiredPathSatisfied) ? "Passed" : "Blocked", proofRef: "I3:AllRequiredPaths", sourceMatches },
        PlayerInput: { status: paths.length && paths.every((p) => p.requiredPathSatisfied) ? "Passed" : "Blocked", proofRef: "I3:AllProductionInputPhases", sourceMatches,
          route: "InputAction", productionInputObserved: true, effectObserved: true, mutationAuditPassed: true },
        VisualObservation: { status: gates.Visual?.satisfied ? "Passed" : "Blocked", proofRef: "I3:SealedVisualEvidence", sourceMatches, observerRef: "ExistingSealedObserver", expectedVerdictDisclosed: false } };
      if (!evaluateWorkflowEvidence(run.resolvedPolicy, { artifacts: review.result.artifacts, reviews: review.result.reviews, checks }).passed) throw new Error("Existing workflow policy is not satisfied");
      if (run.resolvedPolicy.requiredReviews.some((name) => !closure.modules.has(name))) throw new Error("Required review module closure is no longer current");
      if (run.requireIndependentReview || review.requireIndependentReview) {
        const independent = await readIndependentReview({ ...c, reviewId: review.result.independentReviewId });
        if (independent.sourceVersion !== current?.sourceVersion || independent.contextSeparation !== "HostAttested"
          || !["ContextSeparated", "Human"].includes(independent.reviewMode) || independent.verdict === "Inconclusive"
          || independent.findings.some((f) => ["Critical", "High"].includes(f.severity) && !closure.findings.has(f.findingId))) throw new Error("Independent review/finding gate is not satisfied");
        for (const item of independent.contextManifest.provided) await completionArtifact(c, item.ref, item.sha256, { json: false });
      }
    } catch (error) { gates.Review.satisfied = false; reasons.push(`ReviewEvidenceUnverified:${error.message}`); }
  }
  if (!gates.Review.satisfied) reasons.push("AwaitingRequiredReview");
  if (run.cancelRequested) reasons.push("ExecutionScopeCancelled");
  let observedSourceVersionAfter = null;
  try {
    observedSourceVersionAfter = (await snapshot(c, options)).sourceVersion;
    if (current?.sourceVersion !== observedSourceVersionAfter) {
      reasons.push("StaleSourceChangedDuringAssessment");
      for (const p of paths) { p.requiredPathSatisfied = false; p.outcome = "Stale"; p.reasons.push("StaleSourceChangedDuringAssessment"); }
    }
  } catch { reasons.push("CurrentSourceUnverifiedAfterAssessment"); }
  const requiredPathsSatisfied = visualCoverageValid && paths.length > 0 && paths.length === manifest?.value?.scenarios?.length && paths.every((p) => p.requiredPathSatisfied)
    && !reasons.some((x) => /ManifestScopeInvalid|ManifestOrContractInvalid|PlanContractDrift|ManifestSnapshotDrift/.test(x));
  const blockingBeforeReview = reasons.filter((x) => x !== "AwaitingRequiredReview" && !x.startsWith("AwaitingHumanApproval:"));
  const readyForReview = requiredPathsSatisfied && blockingBeforeReview.length === 0;
  const scopeAccepted = requiredPathsSatisfied && reasons.length === 0 && Object.values(gates).every((g) => g.satisfied);
  const result = { assessmentVersion: "I3-1.0.0", runId: run.runId, projectId: c.projectId, workspaceInstanceId: c.workspaceInstanceId,
    sourceVersion: current?.sourceVersion || null, planFingerprint: currentPlan || null, manifestSha256: run.integrated?.manifestSha256 || null,
    observedSourceVersionAfter, visualReviewRefs, visualContextProofs,
    executionCollected: bundles.length > 0 && bundles.every((b) => b.packet && !b.errors.length) && paths.length > 0 && paths.every((p) => p.executionCollected), requiredPathsSatisfied, scopeAccepted, readyForReview,
    outcome: completionOutcome(paths, reasons, scopeAccepted), paths, gates, reasons: [...new Set(reasons)], proofs,
    validationScope: "Declared requirements and collected producer observations; not whole-game or Canonical certification", executionEnabled: false };
  result.assessmentFingerprint = executionFingerprint(result); return result;
}

export async function assessProductionCompletion(options) {
  const { c, run } = await load(options, { readOnly: true, assessmentRead: true });
  if (!run.integrated) throw integratedFailure("IntegratedUnsupported", "Completion assessment requires an integrated run");
  const assessment = await assessCompletion(c, run, options);
  if (options.persist !== true) return assessment;
  return withSemanticWorkspaceLock(options, async () => {
    const fresh = await load(options, { readOnly: true, assessmentRead: true });
    if (fresh.run.revision !== run.revision) throw integratedFailure("RevisionConflict", "Pipeline changed during completion assessment");
    assertIntegratedClient(options.clientSupport, await getIntegratedContractSupport());
    if (fresh.run.completionAssessment?.assessmentFingerprint !== assessment.assessmentFingerprint) {
      const file = path.join(c.workspaceRoot, "workflow/pipelines", `${run.runId}-completion`, `${assessment.assessmentFingerprint}.json`);
      await writeImmutableArtifact(file, `${JSON.stringify(assessment, null, 2)}\n`);
      fresh.run.completionAssessment = { ...assessment, reportRef: file };
      fresh.run.events.push({ type: "CompletionAssessed", assessmentFingerprint: assessment.assessmentFingerprint, at: new Date().toISOString() });
      await save(c, fresh.run);
    }
    return fresh.run.completionAssessment;
  }, "production-pipeline");
}

function validateIntegratedLedger(run) {
  const state = run.integratedState, records = state.reservations;
  if (!Array.isArray(records) || new Set(records.map((r) => r.attemptId)).size !== records.length
    || (records.length > 0 && (!Number.isFinite(state.startedAtMs) || !Number.isFinite(state.deadlineAtMs) || !Number.isFinite(state.lastObservedAt)))) {
    throw integratedFailure("IntegratedLedgerInvalid", "Invalid persistent reservation ledger");
  }
  const attempts = run.stages.flatMap((s) => s.attempts || []).filter((a) => a.reservation);
  const first = records[0];
  if (first && (state.startedAtMs !== first.reservedAtMs || state.deadlineAtMs !== first.reservedAtMs + run.integrated.budget.maxExecutionWallMs
    || state.lastObservedAt < Math.max(...records.map((r) => r.reservedAtMs)))) throw integratedFailure("IntegratedLedgerInvalid", "Reservation deadline was reset");
  if (attempts.length !== records.length || records.some((r) => !run.stages.find((s) => s.id === r.stageId)?.attempts.some((a) => a.attemptId === r.attemptId
    && a.inputFingerprint === r.inputFingerprint && executionFingerprint(a.inputSnapshot) === a.inputFingerprint
    && executionFingerprint(a.reservation) === executionFingerprint(r)))) throw integratedFailure("IntegratedLedgerInvalid", "Reservation and attempt history disagree");
}

async function reserveProductionExecutionUnlocked(options) {
  const { c, run } = await load(options);
  if (!run.integrated) throw integratedFailure("IntegratedUnsupported", "Reservation requires an integrated plan; legacy actions are unchanged");
  if (!["Ready", "AwaitingValidation"].includes(run.status)) throw integratedFailure("IntegratedReservationBlocked", "Run cannot reserve in its current status");
  if (run.stages.some((s) => s.attempts.some((a) => ["Unknown", "PartiallyApplied"].includes(a.applicationStatus)))) throw integratedFailure("IntegratedReservationBlocked", "Unknown effects require reconciliation");
  const sourceVersion = version(await snapshot(c, options)), now = typeof options.now === "function" ? options.now() : Date.now();
  if (!Number.isFinite(now) || now < 0 || run.integratedState.lastObservedAt !== null && now < run.integratedState.lastObservedAt) throw integratedFailure("IntegratedClockInvalid", "Invalid or backwards clock");
  const active = run.integratedState.reservations.find((r) => r.status === "Reserved");
  if (active && active.sourceVersion !== sourceVersion) {
    active.status = "Invalidated";
    const old = run.stages.flatMap((s) => s.attempts).find((a) => a.attemptId === active.attemptId);
    old.phase = "Invalidated"; old.reservation = { ...active };
    run.events.push({ type: "ReservationSourceChanged", attemptId: active.attemptId, sourceVersion, at: new Date(now).toISOString() });
  }
  if (invalidateSourceStages(run, sourceVersion)) {
    run.integratedState.lastObservedAt = now;
    run.nextAction = { action: "pipeline-advance", reason: "Source changed; refresh existing semantic/graph gates before reserving" };
    await save(c, run);
    throw integratedFailure("IntegratedSourceChanged", "Source changed; existing semantic/graph gates must be revalidated");
  }
  const stage = run.stages.find((s) => s.id === options.stageId);
  const eligible = run.stages.find((s) => s.status !== "Succeeded");
  if (!stage || stage.id !== eligible?.id || !validation.has(stage.type) || !stage.dependsOn.every((id) => run.stages.find((s) => s.id === id)?.status === "Succeeded")) {
    throw integratedFailure("IntegratedReservationBlocked", "Reserve only the next dependency-ready external stage");
  }
  if (stage.type === "Release" && stage.requireGameReleaseSecurity === true)
    throw integratedFailure("IntegratedReleaseSecurityRequired", "I2 cannot certify distribution. Run the local staged-package gate under the standard Release workflow.");
  if (active && active.sourceVersion === sourceVersion && active.stageId === stage.id && active.expiresAtMs > now) {
    if (now < run.integratedState.lastObservedAt) throw integratedFailure("IntegratedClockInvalid", "Clock moved backwards");
    // Idempotent lost-response readback: no new attempt/counter/expiration window.
    run.integratedState.lastObservedAt = now;
    await save(c, run);
    return run;
  }
  const attempt = createExecutionAttempt({ runId: run.runId, stageId: stage.id, sourceVersion,
    input: { stage: stageContract(stage), integrated: run.integrated, manifest: run.integratedState.manifest.sha256,
      planFingerprint: run.integratedState.planFingerprint, requirementIds: run.requirementIds, acceptanceIds: run.acceptanceIds },
    policy: run.resolvedPolicy, projectId: c.projectId, workspaceInstanceId: c.workspaceInstanceId, startedAt: new Date(now).toISOString() });
  attempt.phase = "Reserved"; attempt.applicationStatus = "NotApplied";
  const stageBudget = { ...run.integrated.budget, maxStageMs: Math.min(stage.timeoutMs ?? run.integrated.budget.maxStageMs, run.integrated.budget.maxStageMs) };
  attempt.reservation = reserveIntegratedBudget(run.integratedState, stageBudget, { stageId: stage.id,
    attemptId: attempt.attemptId, sourceVersion, inputFingerprint: attempt.inputFingerprint, now });
  for (const prior of run.integratedState.reservations.slice(0, -1)) {
    const old = run.stages.flatMap((s) => s.attempts).find((a) => a.attemptId === prior.attemptId);
    old.phase = prior.status; old.reservation = { ...prior };
  }
  stage.attempts.push(attempt); stage.status = "AwaitingValidation"; run.status = "AwaitingValidation";
  run.nextAction = { action: "AwaitIntegratedExecutor", reason: "Reservation only; explicit I2 execution with a project-bound trusted adapter is required", executionEnabled: false };
  run.events.push({ type: "IntegratedBudgetReserved", attemptId: attempt.attemptId, stageId: stage.id, at: new Date(now).toISOString() });
  await save(c, run); return run;
}

export const reserveProductionExecution = (options) => withSemanticWorkspaceLock(options, () => reserveProductionExecutionUnlocked(options), "production-pipeline");

// I2 uses the existing production lease/lock. Targets are trusted host adapters,
// never executable objects supplied through a JSON automation request.
function executionAttempt(run, options) {
  const stage = options.attemptId ? run.stages.find((s) => s.attempts.some((a) => a.attemptId === options.attemptId)) : run.stages.find((s) => s.id === options.stageId);
  const attempt = options.attemptId ? stage?.attempts.find((a) => a.attemptId === options.attemptId) : stage?.attempts.at(-1);
  if (!attempt?.execution) throw integratedFailure("ExecutionNotFound", "No bound integrated execution");
  if (executionFingerprint(attempt.inputSnapshot) !== attempt.inputFingerprint
    || attempt.execution.identity.inputFingerprint !== attempt.inputFingerprint
    || attempt.execution.identity.attemptId !== attempt.attemptId) throw integratedFailure("ExecutionIdentityInvalid", "Original execution binding changed");
  return { stage, attempt };
}
function executionTarget(options, descriptor, ownership) {
  const target = options.integratedAdapters?.[descriptor.adapterId];
  if (!target || executionFingerprint(target.descriptor) !== executionFingerprint(descriptor)
    || !["request", "readback", "collect", "stop"].every((k) => typeof target[k] === "function")) throw integratedFailure("IntegratedAdapterUnavailable", "Original trusted target adapter is unavailable or changed; no fallback");
  if (!descriptor.ownershipProtocol) return target;
  if (descriptor.ownershipProtocol !== "1.0.0" || !descriptor.backendInstanceId
    || typeof target.acquireOwnership !== "function" || typeof target.releaseOwnership !== "function")
    throw integratedFailure("BackendOwnershipUnsupported", "Shared backend requires backend-enforced ownership; no fallback");
  return { ...target, ...Object.fromEntries(["request", "readback", "collect", "stop", "releaseOwnership"].map((key) => [key,
    (parameters) => target[key]({ ...parameters, ownership })])) };
}
function bindReservation(run, attempt, patch) {
  const record = run.integratedState.reservations.find((r) => r.attemptId === attempt.attemptId);
  if (!record) throw new Error("Execution reservation missing");
  Object.assign(record, patch); attempt.reservation = { ...record };
}
async function updateExecution(options, change) {
  return withSemanticWorkspaceLock({ ...options, expectedRevision: undefined }, async () => {
    const { c, run } = await load({ ...options, expectedRevision: undefined }, { safety: true });
    const { stage, attempt } = executionAttempt(run, options);
    const afterSave = await change({ c, run, stage, attempt }); await save(c, run);
    if (typeof afterSave === "function") await afterSave();
    return run;
  }, "production-pipeline");
}
export async function readProductionExecutionStatus(options) {
  const { c, run } = await load({ ...options, expectedRevision: undefined }, { readOnly: true, safety: true });
  const { stage, attempt } = executionAttempt(run, options);
  return { runId: run.runId, stageId: stage.id, attemptId: attempt.attemptId, status: run.status, revision: run.revision,
    execution: attempt.execution, applicationStatus: attempt.applicationStatus, validationOutcome: attempt.validationOutcome,
    reservation: attempt.reservation, lease: await optionalJson(leasePath(c)), acceptanceCurrentness: "NotAssessedSafetyStatus" };
}

async function executionRead(options, kind, deadline, fn, signal) {
  let last;
  while (true) {
    await updateExecution(options, ({ run, attempt }) => {
      const counts = attempt.execution.readCounts;
      if ((counts[kind] || 0) >= 1000) throw integratedFailure("ReadBudgetExceeded", `Status poll cap: ${kind}`);
      counts[kind] = (counts[kind] || 0) + 1;
    });
    try { return await boundedExecutionCall(fn, deadline, signal); }
    catch (error) {
      last = error;
      if (!["StartPending", "CollectionPending", "CollectionMissing", "TransientReadFailure"].includes(error.code)) throw error;
      if (!["StartPending", "CollectionPending"].includes(error.code)) {
        let exceeded;
        await updateExecution(options, ({ attempt }) => {
          const retries = attempt.execution.retryCounts ||= {};
          retries[kind] = (retries[kind] || 0) + 1;
          exceeded = retries[kind] > attempt.execution.policy.maxReadRetries;
        });
        if (exceeded) throw error;
      }
      if (Date.now() + 20 >= deadline) throw last;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
}
function requireReceipt(receipt, identity) {
  if (executionFingerprint(receipt?.identity ?? null) !== executionFingerprint(identity)) throw integratedFailure("CollectionInvalid", "Target receipt identity mismatch");
  return receipt;
}
async function recordStop(options, target, identity, deadline) {
  await boundedExecutionCall((signal) => target.stop({ identity, signal }), deadline);
  let last;
  let receipt;
  try {
    receipt = await executionRead(options, "stopReadback", deadline, async (signal) => {
      last = requireReceipt(await target.readback({ identity, signal }), identity);
      if (last.termination?.observed !== true || last.termination.executionQuiescent !== true) throw integratedFailure("CollectionPending", "Stop is not yet observed");
      return last;
    });
  } catch (error) { if (!last) throw error; receipt = last; }
  const { c } = await load(options, { readOnly: true, safety: true });
  const store = await executionArtifactStore(c, identity);
  await store.write(`stop-${randomUUID()}.json`, { identity, receipt, observedAt: new Date().toISOString() });
  await updateExecution(options, ({ attempt }) => { attempt.execution.stopReadback = receipt; });
  return receipt;
}
async function finalizeExecution(options, packet, commit, error) {
  return updateExecution(options, async ({ c, run, stage, attempt }) => {
    const execution = attempt.execution, termination = execution.stopReadback?.termination;
    const stopped = termination?.observed === true && termination?.executionQuiescent === true;
    attempt.applicationStatus = stopped && ["Applied", "NotApplied", "PartiallyApplied"].includes(termination.applicationStatus) ? termination.applicationStatus : "Unknown";
    if (packet && (packet.cleanup?.status !== "Passed" || packet.cleanup.restored !== true)) attempt.applicationStatus = "PartiallyApplied";
    execution.collectionStatus = commit ? "Collected" : error?.code === "CollectionInvalid" ? "Invalid" : "Missing";
    if (error) {
      execution.errors.push({ code: error.code || "ExecutionFailure", message: error.message, at: new Date().toISOString() });
      attempt.error = error.message;
      attempt.failureSignature = `${execution.descriptor.backendId}:${error.code || "ExecutionFailure"}`;
    }
    let fresh = false, observedSourceVersion = null;
    try {
      observedSourceVersion = version(await boundedExecutionCall(() => snapshot(c, options), execution.recollectionDeadlineAtMs || attempt.reservation.expiresAtMs));
      fresh = observedSourceVersion === execution.identity.sourceVersion
        && integratedPlanFingerprint(run) === execution.identity.planFingerprint
        && (await readIntegratedManifest(c, run)).sha256 === execution.identity.manifestSha256;
    } catch { /* A drifted acceptance contract cannot prevent safety readback. */ }
    execution.acceptanceCurrent = fresh;
    attempt.validationOutcome = "Inconclusive";
    if (!stopped || attempt.applicationStatus === "PartiallyApplied" || !commit && (execution.started || execution.stopReadback?.started === true)) {
      requireReconciliation(run, stage, "Execution stop/effects/result collection is not established");
    } else if (commit) {
      execution.commit = commit.commit;
      const result = packet.result;
      const passed = commit.reusable && fresh && passedStage(stage, result, execution.identity.sourceVersion);
      stage.result = { ...result, sourceStateVerified: fresh, sourceSnapshot: { before: execution.identity.sourceVersion, after: observedSourceVersion },
        evidenceRefs: [commit.commit.ref], integratedCollection: commit.commit };
      stage.sourceVersion = execution.identity.sourceVersion;
      const reported = result.outcome || result.status;
      attempt.validationOutcome = passed ? "Passed" : fresh && ["Failed", "Blocked", "Inconclusive"].includes(reported) ? reported : "Inconclusive";
      execution.failureClass = result.failureClass || (passed ? null : "ValidationUnconfirmed");
      if (!passed) attempt.failureSignature ||= `${execution.descriptor.backendId}:${result.failureClass || "ValidationUnconfirmed"}`;
      stage.status = run.cancelRequested ? "Cancelled" : passed ? "Succeeded" : "Failed";
      run.status = run.cancelRequested ? "Cancelled" : passed ? "Ready" : "Failed";
    } else {
      stage.status = run.cancelRequested ? "Cancelled" : "Failed"; run.status = stage.status;
    }
    attempt.phase = stage.status; attempt.finishedAt = new Date().toISOString();
    if (stage.status !== "NeedsReconciliation") delete run.nextAction;
    if (run.pauseRequested && run.status === "Ready") { run.previousStatus = "Ready"; run.status = "Paused"; delete run.pauseRequested; }
    bindReservation(run, attempt, { status: stage.status, executionStarted: execution.started === true });
    run.events.push({ type: "IntegratedExecutionFinished", attemptId: attempt.attemptId, collectionStatus: execution.collectionStatus,
      applicationStatus: attempt.applicationStatus, at: attempt.finishedAt });
    if (execution.ownership && stage.status !== "NeedsReconciliation") {
      try {
        const target = executionTarget(options, execution.descriptor, execution.ownership);
        const deadline = execution.recollectionDeadlineAtMs || attempt.reservation.expiresAtMs;
        const released = await boundedExecutionCall((signal) => target.releaseOwnership({ identity: execution.identity, signal }), deadline);
        if (released.executionQuiescent !== true || released.environmentRestored !== true) throw new Error("Backend ownership release not observed");
        const store = await executionArtifactStore(c, execution.identity);
        execution.ownershipRelease = await store.write("ownership-release.json", released);
        execution.ownershipState = "Released";
      } catch (failure) {
        execution.errors.push({ code: "BackendReleaseUnconfirmed", message: failure.message, at: new Date().toISOString() });
        attempt.validationOutcome = "Inconclusive";
        requireReconciliation(run, stage, "Backend ownership release/restoration unconfirmed");
        attempt.phase = stage.status; bindReservation(run, attempt, { status: stage.status });
      }
    }
    // Preserve a project lease until quiescence AND required result collection.
    if (stage.status !== "NeedsReconciliation") return () => releaseExecution(c, run.runId, attempt.attemptId);
  });
}

export async function executeProductionReservation(options) {
  if (options.executeIntegrated !== true || options.executeValidation !== true) throw integratedFailure("ExecutionNotAuthorized", "Explicit integrated and validation execution flags are required");
  const ticket = await withSemanticWorkspaceLock(options, async () => {
    const { c, run } = await load(options), stage = run.stages.find((s) => s.id === options.stageId), attempt = stage?.attempts.at(-1);
    if (!attempt || attempt.phase !== "Reserved" || !["Ready", "AwaitingValidation"].includes(run.status)
      || stage.id !== run.stages.find((s) => s.status !== "Succeeded")?.id) throw integratedFailure("ExecutionReservationUnavailable", "Reserve the next stage before execution; an executed attempt cannot be replayed");
    const now = Date.now(), record = attempt.reservation;
    if (now >= record.executionDeadlineAtMs || now < run.integratedState.lastObservedAt) throw integratedFailure("IntegratedBudgetExceeded", "Reserved execution window expired");
    if (version(await snapshot(c, options)) !== attempt.inputSnapshot.sourceVersion) throw integratedFailure("IntegratedSourceChanged", "Reserved source changed");
    const failures = stage.attempts.filter((a) => a.failureSignature);
    if (failures.some((a) => failures.filter((b) => b.failureSignature === a.failureSignature).length >= run.integrated.budget.maxSameFailure)) throw integratedFailure("RepeatedFailure", "Repeated failure cap reached; inspect cause before a new run");
    const target = options.integratedAdapters?.[options.adapterId];
    const descriptor = target?.descriptor;
    if (!descriptor || descriptor.adapterId !== options.adapterId || !descriptor.backendId || !descriptor.version
      || !/^[a-f0-9]{64}$/.test(descriptor.environmentHash || "") || path.resolve(await realpath(descriptor.projectPath || ".")) !== path.resolve(c.projectRoot)) throw integratedFailure("IntegratedAdapterUnavailable", "A project-bound trusted target descriptor is required");
    executionTarget(options, descriptor);
    const identity = { projectId: c.projectId, workspaceInstanceId: c.workspaceInstanceId, projectPath: c.projectRoot, runId: run.runId,
      stageId: stage.id, stageType: stage.type, attemptId: attempt.attemptId, inputFingerprint: attempt.inputFingerprint, sourceVersion: attempt.inputSnapshot.sourceVersion,
      planFingerprint: run.integratedState.planFingerprint, manifestSha256: run.integrated.manifestSha256,
      adapterId: descriptor.adapterId, backendId: descriptor.backendId, environmentHash: descriptor.environmentHash,
      ...(descriptor.ownershipProtocol ? { backendInstanceId: descriptor.backendInstanceId } : {}) };
    attempt.execution = { identity, descriptor: structuredClone(descriptor), policy: structuredClone(run.integrated.budget), requested: false, accepted: false, started: false,
      readCounts: {}, errors: [], collectionStatus: "Pending", runnerPid: process.pid };
    bindReservation(run, attempt, { status: "Executing" });
    const timeout = record.expiresAtMs - now;
    try { await reserveExecution(c, run, stage, attempt, timeout, options.beforeExecutionLeaseWrite); }
    catch (error) {
      if (attempt.phase === "Executing") {
        attempt.applicationStatus = "NotApplied"; attempt.phase = "LeaseFailed"; attempt.error = error.message;
        attempt.execution.leaseAcquisitionFailed = true;
        bindReservation(run, attempt, { status: "LeaseFailed" });
        stage.status = "Failed"; run.status = "Failed"; await save(c, run);
      }
      throw error;
    }
    return { c, run, stage, attempt, identity, target, deadline: record.executionDeadlineAtMs,
      cleanupDeadline: record.executionDeadlineAtMs + record.cleanupReserveMs,
      collectionDeadline: record.expiresAtMs - record.reportReserveMs };
  }, "production-pipeline");
  const owned = { ...options, expectedRevision: undefined, attemptId: ticket.identity.attemptId };
  const store = await executionArtifactStore(ticket.c, ticket.identity);
  const controller = new AbortController(); let pollBusy = false, packet, error, stop;
  const parentAbort = () => controller.abort();
  if (options.signal?.aborted) parentAbort(); else options.signal?.addEventListener("abort", parentAbort, { once: true });
  const poll = setInterval(async () => {
    if (pollBusy) return; pollBusy = true;
    try { const { run } = await load(owned, { safety: true, readOnly: true }); if (run.cancelRequested || run.pauseRequested) controller.abort(); }
    catch { controller.abort(); } finally { pollBusy = false; }
  }, 25);
  try {
    if (ticket.attempt.execution.descriptor.ownershipProtocol) {
      const ownership = await boundedExecutionCall((signal) => ticket.target.acquireOwnership({ identity: ticket.identity,
        expiresAtMs: ticket.attempt.reservation.executionDeadlineAtMs, signal }), ticket.deadline, controller.signal);
      if (ownership.backendInstanceId !== ticket.identity.backendInstanceId || ownership.attemptId !== ticket.identity.attemptId
        || ownership.workspaceInstanceId !== ticket.identity.workspaceInstanceId || !Number.isSafeInteger(ownership.generation)
        || ownership.generation < 1 || typeof ownership.token !== "string" || ownership.token.length < 16)
        throw integratedFailure("BackendOwnershipInvalid", "Backend did not establish original operation ownership");
      await store.write("ownership.json", ownership);
      await updateExecution(owned, ({ attempt }) => { attempt.execution.ownership = ownership; attempt.execution.ownershipState = "Owned"; });
      ticket.target = executionTarget(options, ticket.attempt.execution.descriptor, ownership);
    }
    await store.write("request.json", { identity: ticket.identity, descriptor: ticket.attempt.execution.descriptor, requestedAt: new Date().toISOString() });
    await updateExecution(owned, ({ attempt }) => { attempt.execution.requested = true; });
    const accepted = requireReceipt(await boundedExecutionCall((signal) => ticket.target.request({ identity: ticket.identity, stage: ticket.stage,
      signal, operationSignal: controller.signal, deadlineAtMs: ticket.deadline, cleanupDeadlineAtMs: ticket.cleanupDeadline }), ticket.deadline, controller.signal), ticket.identity);
    if (accepted.accepted !== true) throw integratedFailure("RequestRejected", "Execution request was not accepted");
    await store.write("accepted.json", accepted);
    await updateExecution(owned, ({ attempt }) => { attempt.execution.accepted = true; });
    const started = requireReceipt(await executionRead(owned, "start", ticket.deadline, async (signal) => {
      const receipt = await ticket.target.readback({ identity: ticket.identity, signal });
      if (receipt.started !== true) throw integratedFailure(receipt.termination?.observed ? "StartNotObserved" : "StartPending", "Actual execution start not observed");
      return receipt;
    }, controller.signal), ticket.identity);
    if (started.target?.operationId !== ticket.identity.attemptId || normalizeProjectPath(started.target?.projectPath || "") !== normalizeProjectPath(ticket.c.projectRoot)) throw integratedFailure("CollectionInvalid", "Started target does not match execution");
    await store.write("started.json", started);
    await updateExecution(owned, ({ run, attempt }) => { attempt.execution.started = true; attempt.execution.target = started.target; bindReservation(run, attempt, { executionStarted: true }); });
    packet = await executionRead(owned, "result", ticket.deadline, (signal) => ticket.target.collect({ identity: ticket.identity, signal }), controller.signal);
  } catch (failure) { error = failure; }
  finally {
    clearInterval(poll); options.signal?.removeEventListener("abort", parentAbort);
    try { stop = await recordStop(owned, ticket.target, ticket.identity, ticket.cleanupDeadline); }
    catch (failure) { error ||= failure; }
  }
  let commit;
  try {
    if (packet === undefined) throw error || integratedFailure("CollectionMissing", "No raw result");
    if (typeof packet === "string") packet = JSON.parse(packet);
    requireReceipt(packet, ticket.identity);
    if (!stop?.termination) throw integratedFailure("StopNotObserved", "Actual execution stop not established");
    packet = { ...packet, termination: { observed: stop.termination.observed, executionQuiescent: stop.termination.executionQuiescent,
      applicationStatus: stop.termination.applicationStatus } };
    commit = await boundedExecutionCall(() => commitExecutionPacket(ticket.c, ticket.identity, packet,
      { stageType: ticket.stage.type, spec: ticket.stage.spec, beforeCommit: options.beforeExecutionCommit }), ticket.collectionDeadline);
  } catch (failure) {
    error ||= failure;
    await retainCollectionFailure(ticket.c, ticket.identity, failure, packet).catch(() => {});
  }
  return finalizeExecution(owned, packet, commit, error);
}

// Safety controls bind to the original attempt, not a changed Plan/Manifest.
export async function stopProductionExecution(options) {
  let descriptor, identity, deadline;
  await updateExecution(options, ({ run, attempt }) => {
    const e = attempt.execution;
    if ((e.safetyCalls || 0) >= e.policy.maxReadRetries + 1) throw integratedFailure("ReadBudgetExceeded", "Safety readback call cap reached");
    e.safetyCalls = (e.safetyCalls || 0) + 1; run.cancelRequested = true;
    descriptor = e.descriptor; identity = e.identity;
    deadline = Date.now() + Math.min(attempt.reservation.cleanupReserveMs, 5000);
    requireReconciliation(run, run.stages.find((s) => s.attempts.includes(attempt)), "Stop requested; original operation readback required");
  });
  const status = await readProductionExecutionStatus(options);
  const target = executionTarget(options, descriptor, status.execution.ownership);
  await recordStop(options, target, identity, deadline);
  return readProductionExecutionStatus(options);
}

export async function collectProductionExecution(options) {
  const { c, run } = await load(options, { safety: true, readOnly: true });
  const { stage, attempt } = executionAttempt(run, options), identity = attempt.execution.identity;
  const owned = { ...options, expectedRevision: undefined, attemptId: attempt.attemptId };
  // Never race a live runner's collection; a crashed owner can be recovered.
  if (stage.status === "Executing" && liveLease(attempt)) throw integratedFailure("ExecutionBusy", "Runner still owns live execution lease");
  let packet, commit, error;
  try {
    try { const saved = await readExecutionCommit(c, identity, attempt.inputSnapshot.input.stage.spec); packet = saved.packet; commit = saved.receipt; }
    catch (missing) {
      if (missing.code !== "ENOENT") throw missing;
      const store = await executionArtifactStore(c, identity);
      try {
        packet = JSON.parse(await readFile(path.join(store.directory, "raw-result.json"), "utf8"));
        const stopped = attempt.execution.stopReadback?.termination;
        if (stopped?.observed !== true || stopped.executionQuiescent !== true
          || executionFingerprint(packet.termination) !== executionFingerprint({ observed: stopped.observed, executionQuiescent: stopped.executionQuiescent, applicationStatus: stopped.applicationStatus })) throw new Error("Cached result has no attributable stop proof");
        commit = await commitExecutionPacket(c, identity, packet, { stageType: stage.type, spec: attempt.inputSnapshot.input.stage.spec });
      } catch (cached) {
        if (cached.code !== "ENOENT") throw cached;
        const target = executionTarget(options, attempt.execution.descriptor, attempt.execution.ownership);
        let deadline;
        await updateExecution(owned, ({ attempt: current }) => {
          current.execution.recollectionDeadlineAtMs ??= Date.now() + Math.min(current.reservation.collectionReserveMs, 5000);
          deadline = current.execution.recollectionDeadlineAtMs;
        });
        const stop = await recordStop(owned, target, identity, deadline);
        packet = await executionRead(owned, "recollection", deadline, (signal) => target.collect({ identity, signal }));
        if (typeof packet === "string") packet = JSON.parse(packet);
        requireReceipt(packet, identity);
        packet = { ...packet, termination: { observed: stop.termination?.observed, executionQuiescent: stop.termination?.executionQuiescent,
          applicationStatus: stop.termination?.applicationStatus } };
        commit = await boundedExecutionCall(() => commitExecutionPacket(c, identity, packet, { stageType: stage.type, spec: attempt.inputSnapshot.input.stage.spec }), deadline);
      }
    }
  } catch (failure) { error = failure; await retainCollectionFailure(c, identity, failure, packet).catch(() => {}); }
  return finalizeExecution(owned, packet, commit, error);
}

async function outputHashes(c, stage) {
  const outputs = [];
  for (const output of stage.outputs || []) {
    const root = await realpath(output.root === "project" ? c.projectRoot : c.workspaceRoot);
    const file = await realpath(path.resolve(root, output.path)), rel = path.relative(root, file);
    if (rel.startsWith(`..${path.sep}`) || rel === ".." || path.isAbsolute(rel)) throw new Error("Output symlink escapes its declared root");
    const bytes = await readFile(file);
    if (!bytes.length) throw Object.assign(new Error(`Empty required output: ${output.path}`), { code: "EmptyOutput" });
    outputs.push({ ...output, sha256: digest(bytes), bytes: bytes.length });
  }
  return outputs;
}
async function snapshot(c, options) {
  return createSourceSnapshot((await (options.indexBuilder || buildProjectIndex)(c)).index);
}
const version = (s) => s.sourceVersion || s.hash || digest(JSON.stringify(s.files));

const leasePath = (c) => path.join(c.workspaceRoot, "state/production_execution_lease.json");
async function optionalJson(file) {
  try { return JSON.parse(await readFile(file, "utf8")); } catch (error) { if (error.code === "ENOENT") return null; throw error; }
}
function stageContract(stage) {
  const { status, attempts, result, sourceVersion, baselineOutputs, hostBaseline, executionEnvelope, reconciliationToken, reconciliationLease, ...contract } = stage;
  return contract;
}
function passedStage(stage, result, sourceVersion) {
  if (!result || typeof result !== "object") return false;
  return stage.type === "Compile" ? result.status === "Passed" && result.canEnterPlayMode === true
    : stage.type === "Playtest" ? result.outcome === "Passed" && result.runtimeVerified === true && (!stage.requirePlayerInput || result.playerInputVerified === true)
      : stage.type === "Release" ? result.decision === "Release Ready" &&
        (!stage.requireGameReleaseSecurity || (result.gameReleaseSecurity?.decision === "Passed" &&
          result.gameReleaseSecurity.sourceDigest === sourceVersion))
        : result.outcome === "Passed" && result.sourceVersion === sourceVersion;
}
async function releaseExecution(c, runId, attemptId) {
  const lease = await optionalJson(leasePath(c));
  if (lease?.runId === runId && lease.attemptId === attemptId) await unlink(leasePath(c));
}
async function reserveExecution(c, run, stage, attempt, timeoutOverride, beforeLeaseWrite) {
  const lease = await optionalJson(leasePath(c));
  if (lease) {
    const previous = safe(lease.runId) ? await optionalJson(path.join(c.workspaceRoot, "workflow/pipelines", `${lease.runId}.json`)) : null;
    const prior = decodeContextState(previous)?.stages?.flatMap((s) => s.attempts || []).find((a) => a.attemptId === lease.attemptId);
    if (!prior?.finishedAt || ["Unknown", "PartiallyApplied"].includes(prior.applicationStatus)) throw Object.assign(new Error("A project execution lease exists; inspect or reconcile its run before starting another external action"), { code: "ProjectExecutionBusy" });
    await releaseExecution(c, lease.runId, lease.attemptId);
  }
  const timeoutMs = timeoutOverride ?? stage.timeoutMs ?? 120000;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 300000) throw new Error("External stage timeoutMs must be 1–300000");
  attempt.phase = "Executing"; attempt.applicationStatus = "Unknown";
  attempt.lease = { pid: process.pid, workspaceInstanceId: c.workspaceInstanceId, expiresAt: new Date(Date.now() + timeoutMs).toISOString() };
  stage.status = "Executing"; run.status = "Executing";
  run.events.push({ type: "BeforeExternalEffect", stageId: stage.id, attemptId: attempt.attemptId, at: new Date().toISOString() });
  // The run itself is the durable before-effect checkpoint. No external handler starts before both writes finish.
  await save(c, run);
  await beforeLeaseWrite?.();
  await writeArtifact(leasePath(c), `${JSON.stringify({ runId: run.runId, stageId: stage.id, attemptId: attempt.attemptId, ...attempt.lease }, null, 2)}\n`);
  return timeoutMs;
}
function liveLease(attempt) {
  if (!attempt?.lease || Date.parse(attempt.lease.expiresAt) <= Date.now()) return false;
  try { process.kill(attempt.lease.pid, 0); return true; } catch (error) { return error.code !== "ESRCH"; }
}
function requireReconciliation(run, stage, reason) {
  stage.status = "NeedsReconciliation"; run.status = "NeedsReconciliation";
  run.nextAction = { action: "pipeline-reconcile", stageId: stage.id, reason, instructions: "Read current state using an attributable recovery adapter. Do not blindly replay unknown external effects." };
}

function invalidateSourceStages(run, sourceVersion) {
  let changed = false;
  for (const stage of run.stages) if (stage.status === "Succeeded" && (["Semantic", "Graph", "Review"].includes(stage.type) || validation.has(stage.type)) && stage.sourceVersion !== sourceVersion) {
    stage.status = "Pending"; stage.result = null; run.events.push({ type: "SourceChanged", stageId: stage.id, at: new Date().toISOString() });
    run.status = "Ready"; delete run.completedAt; changed = true;
  }
  return changed;
}

const prepareProductionAdvance = async (options) => {
  const { c, run } = await load(options);
  if (["Paused", "Cancelled"].includes(run.status)) return run;
  const interrupted = run.stages.find((s) => ["Executing", "Reconciling", "NeedsReconciliation"].includes(s.status));
  if (interrupted) {
    if (interrupted.status === "Executing" && liveLease(interrupted.attempts.at(-1))) return run;
    if (interrupted.status === "Reconciling" && liveLease({ lease: interrupted.reconciliationLease })) return run;
    requireReconciliation(run, interrupted, "Interrupted or expired external execution has unconfirmed effects");
    await save(c, run); return run;
  }
  // A changed source invalidates every completed validation and review, including on resume.
  const current = await snapshot(c, options), sourceVersion = version(current);
  invalidateSourceStages(run, sourceVersion);
  for (const stage of run.stages) {
    if (stage.status === "Succeeded") continue;
    if (stage.status === "Failed") { run.status = "Failed"; break; }
    if (!stage.dependsOn.every((id) => run.stages.find((s) => s.id === id)?.status === "Succeeded")) continue;
    if (host.has(stage.type)) {
      if (run.integrated && stage.type === "Review") {
        run.completionAssessment = await assessCompletion(c, run, options);
        if (!run.completionAssessment.readyForReview) {
          stage.status = "AwaitingValidation"; run.status = "AwaitingValidation";
          run.nextAction = { action: "pipeline-control", control: "assess", reason: "Required path/currentness/gate evidence is incomplete", assessmentFingerprint: run.completionAssessment.assessmentFingerprint };
          break;
        }
      }
      stage.status = "AwaitingAgent"; stage.requestId ||= `HOST-${randomUUID()}`;
      stage.hostBaseline ||= { sourceVersion, files: current.files };
      stage.baselineOutputs ||= await Promise.all((stage.outputs || []).map(async (output) => { try { return (await outputHashes(c, { outputs: [output] }))[0]; } catch (error) { if (["ENOENT", "EmptyOutput"].includes(error.code)) return { ...output, sha256: null }; throw error; } }));
      run.status = "AwaitingAgent";
      const acceptanceIds = stage.acceptanceIds || (run.acceptanceIds?.length ? run.acceptanceIds : run.task.acceptanceIds) || [];
      const task = { productionStage: { Design: "design", Implement: "implementation", Review: "validation" }[stage.type],
        ...run.task, ...stage.task, objective: stage.objective || run.objective, requirementIds: run.requirementIds, acceptanceIds };
      if (usingContract(run)) retainFloors(run, task);
      const requiredContext = usingContract(run) ? mandatoryContext(run, stage) : stage.requiredContext || run.task.requiredContext || [];
      const hostStart = tick();
      const specialistRouting = routeSpecialistTask({ task, policy: run.policy, budget: stage.specialistBudget || run.task.specialistBudget, impact: stage.impactReport });
      const sealRequired = beginRequiredReads(c, run, stage, task, sourceVersion, requiredContext, specialistRouting, readProfiles);
      const specialistWork = await Promise.all(specialistRouting.selected.map(async ({ profileId }) => {
        if (!acceptanceIds.length) return { profileId, status: "MissingCriticalContext", packet: null, nextAction: { type: "LoadRequiredSources", reason: "Specialist work requires acceptance IDs and actual intent/acceptance context" } };
        const prepared = await prepareSpecialistTask({ ...c, task, policy: run.policy, profileId,
          ...(usingContract(run) ? { impact: stage.impactReport } : {}), sourceVersion, requiredContext, budget: stage.specialistBudget || run.task.specialistBudget, contextBudget: stage.specialistContextBudget || run.task.specialistContextBudget });
        return { profileId, ...prepared };
      }));
      const specialistsRequired = stage.requireSpecialists === true || run.task.requireSpecialists === true;
      const sharedStart = tick();
      const contextPlan = await planTaskContext({ ...c, query: String(stage.contextQuery || run.objective).slice(0, 400),
        task, sourceVersion,
        requiredContext,
        budget: stage.contextBudget || run.task.contextBudget || { maxChars: 12000, maxResults: 8, hops: 1 } });
      if (sealRequired) await sealRequired();
      const context = contextPlan.context;
      note("shared", () => ({ status: contextPlan.status }), sharedStart);
      if (contextPlan.status !== "Ready") { stage.status = "AwaitingContext"; run.status = "AwaitingContext"; }
      if (specialistsRequired && (specialistRouting.status !== "Ready" || specialistWork.some((entry) => entry.status !== "Ready"))) { stage.status = "AwaitingContext"; run.status = "AwaitingContext"; }
      const workingOutputs = await Promise.all((stage.outputs || []).map(async (output) => {
        let currentOutput;
        try { [currentOutput] = await outputHashes(c, { outputs: [output] }); }
        catch (error) {
          if (!["ENOENT", "EmptyOutput"].includes(error.code)) throw error;
          return { ...output, status: error.code === "ENOENT" ? "Missing" : "UnsubmittedEmpty" };
        }
        const baseline = stage.baselineOutputs.find((entry) => entry.root === output.root && entry.path === output.path);
        return { ...currentOutput, status: currentOutput.sha256 === baseline?.sha256 ? "Unchanged" : "UnsubmittedChange" };
      }));
      const completed = run.stages.filter((entry) => entry.status === "Succeeded");
      const baselineFiles = stage.hostBaseline.files;
      const changedSources = [...new Set([...Object.keys(baselineFiles), ...Object.keys(current.files)])]
        .filter((file) => baselineFiles[file] !== current.files[file]);
      const previousContext = run.agentRequest?.requestId === stage.requestId ? run.agentRequest.contextPlan : null;
      run.agentRequest = { requestId: stage.requestId, stageId: stage.id, role: stage.type, objective: run.objective,
        instructions: stage.instructions || "Produce the required artifacts and submit their hashes, requirement IDs and evidence. Runtime claims require separate validation stages.",
        requirementIds: run.requirementIds, acceptanceIds, outputs: stage.outputs, workId: run.workId, policy: run.resolvedPolicy, context,
        specialistRouting, specialistWork, specialistsRequired,
        continuation: {
          sourceVersion, baselineSourceVersion: stage.hostBaseline.sourceVersion, workingOutputs,
          changedSources: changedSources.slice(0, 100), changedSourceCount: changedSources.length, hostUsage: "Unknown",
          interruptions: run.events.filter((event) => event.type === "host-interrupted" && event.requestId === stage.requestId),
          previousGuidance: previousContext?.sourceVersions?.filter(({ ref }) => ref.startsWith("guidance:")).map((entry) => ({
            ...entry, reason: previousContext.selectionReasons.find(({ ref }) => ref === entry.ref)?.reason ?? null
          })) || [],
          completedStages: completed.map(({ id, type, sourceVersion, result }) => ({
            id, type, sourceVersion, outputs: result?.outputs || [], specialistResults: result?.specialistResults || []
          })),
          validationStages: run.stages.filter((entry) => validation.has(entry.type)).map(({ id, status, sourceVersion, attempts }) => ({
            id, status, sourceVersion, lastAttempt: attempts.at(-1)?.validationOutcome ?? "NotChecked"
          })),
          executionPolicy: run.resolvedPolicy,
          instructions: "Resume from the current files and accepted stage outputs. Review unsubmitted edits as work in progress. Submit only after completing the current stage."
        },
        independentReview: { required: stage.type === "Review" && (stage.requireIndependentReview === true || run.requireIndependentReview === true), recommended: specialistRouting.independentReviewRequired,
          permissions: ["Read", "SubmitFinding"], ownerAcceptanceSeparate: true, requiredModes: ["ContextSeparated", "Human"],
          submitField: "independentReviewId", nextAction: "Prepare/run a source-bound independent review and submit its stored ID; JSON attestation cannot establish separation" },
        expectedRevision: run.revision + 1, contextPlan };
      if (usingContract(run)) {
        const obligations = buildObligations(run, stage, specialistRouting);
        run.agentRequest.obligations = obligations;
        if (missingPreparation(obligations, specialistRouting, specialistWork)) stage.status = run.status = "AwaitingContext";
      }
      // Count repeated references actually assigned; do not serialize or hash a second host packet.
      note("host-prepared", () => ({ profiles: specialistWork.length, ready: specialistWork.filter(x => x.packet).length,
        reviewRequired: Number(run.agentRequest.independentReview.required),
        duplicatedSlots: Number(run.agentRequest.context === contextPlan.context) +
          specialistWork.filter(x => x.packet && x.packet.context === x.contextPlan.context).length }), hostStart);
      break;
    }
    if (validation.has(stage.type) && (run.integrated || options.executeValidation !== true)) {
      stage.status = "AwaitingValidation"; run.status = "AwaitingValidation";
      if (run.integrated) run.nextAction = { action: "AwaitIntegratedExecutor", executionEnabled: false, reason: "Explicit I2 execution and a trusted adapter are required; no legacy execution fallback" };
      break;
    }
    const attempt = createExecutionAttempt({ runId: run.runId, stageId: stage.id, sourceVersion,
      input: { stage: stageContract(stage), requirementIds: run.requirementIds, task: run.task }, policy: run.resolvedPolicy,
      projectId: c.projectId, workspaceInstanceId: c.workspaceInstanceId });
    attempt.applicationStatus = "NotApplied"; stage.attempts.push(attempt);
    try {
      let result;
      if (stage.type === "Semantic") {
        result = await finishSemanticWork({ ...c, workId: run.workId, indexBuilder: options.indexBuilder });
        if (!result.complete) { stage.status = "AwaitingAgent"; stage.result = result; run.status = "AwaitingAgent"; run.agentRequest = { stageId: stage.id, role: "Semantic", workId: run.workId, missingJobs: result.missingJobs }; break; }
      } else if (stage.type === "Graph") {
        const graph = JSON.parse(await readFile(path.join(c.workspaceRoot, "state/production_state_graph.json"), "utf8"));
        const missing = run.requirementIds.filter((id) => !graph.nodes?.some((n) => n.id === id && n.type === "Requirement"));
        if (missing.length) throw new Error(`Design handoff has no graph requirements: ${missing.join(", ")}`);
        result = await syncProductionGraph({ ...c, indexBuilder: options.indexBuilder });
        if (result.warnings.some((w) => ["MissingRequirement", "MissingSemanticAssociation", "StaleSemanticLink"].includes(w.code))) throw new Error("Graph associations need current source and design IDs; inspect production_index_sync.json");
      }
      else {
        const handler = options.handlers?.[stage.type]; if (!handler) throw new Error(`No configured ${stage.type} handler`);
        const timeoutMs = await reserveExecution(c, run, stage, attempt);
        return { execution: { c, run, stage, attempt, sourceSnapshot: current, sourceVersion, timeoutMs, handler } };
      }
      if (validation.has(stage.type)) attempt.validationOutcome = "Passed";
      attempt.applicationStatus = "Applied";
      stage.status = "Succeeded"; stage.result = result; stage.sourceVersion = sourceVersion; run.status = "Ready";
    } catch (error) { stage.status = "Failed"; attempt.error = error.message; run.status = "Failed";
      if (attempt.phase === "Executing") requireReconciliation(run, stage, error.message);
      if (validation.has(stage.type) && attempt.validationOutcome === "NotChecked") attempt.validationOutcome = "Inconclusive";
    }
    finally { attempt.finishedAt = new Date().toISOString(); }
    if (stage.status === "Failed") break;
  }
  if (run.stages.every((s) => s.status === "Succeeded")) {
    if (run.integrated) run.completionAssessment = await assessCompletion(c, run, options);
    if (!run.integrated || run.completionAssessment.scopeAccepted) { run.status = "Complete"; run.completedAt = new Date().toISOString(); }
    else { run.status = "AwaitingValidation"; run.nextAction = { action: "pipeline-control", control: "assess", reason: "Scope acceptance requires current required paths and existing review/approval gates" }; }
  }
  await save(c, run); return run;
};

export async function advanceProductionPipeline(options) {
  let currentOptions = options;
  // External handlers run outside the workspace lock; each reservation/finalization is atomic and lease checked.
  for (let step = 0; step < 100; step++) {
    const prepared = await withSemanticWorkspaceLock(currentOptions, () => prepareProductionAdvance(currentOptions), "production-pipeline");
    if (!prepared.execution) {
      if (prepared.integrated && options.executeIntegrated === true && options.executeValidation === true) {
        const stage = prepared.stages.find((s) => s.status !== "Succeeded");
        if (stage?.status === "AwaitingValidation" && validation.has(stage.type)) return executeProductionReservation({ ...options, stageId: stage.id });
      }
      return prepared;
    }
    const ticket = prepared.execution;
    const controller = new AbortController(); let timer, result, failure;
    try {
      result = await Promise.race([
        ticket.handler({ ...ticket.c, stage: ticket.stage, run: ticket.run, sourceSnapshot: ticket.sourceSnapshot, attempt: ticket.attempt, signal: controller.signal }),
        new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("External execution timed out; effects require reconciliation")); }, ticket.timeoutMs); })
      ]);
    } catch (error) { note("error", { status: "Failed" }); failure = error; }
    finally { clearTimeout(timer); }
    const fresh = { ...options, expectedRevision: undefined, submission: undefined };
    const run = await withSemanticWorkspaceLock(fresh, async () => {
      const { c, run } = await load(fresh), stage = run.stages.find((s) => s.id === ticket.stage.id), attempt = stage?.attempts.at(-1);
      if (stage?.status !== "Executing" || attempt?.attemptId !== ticket.attempt.attemptId) return run;
      const after = version(await snapshot(c, options));
      attempt.finishedAt = new Date().toISOString(); attempt.phase = "Finished";
      if (failure) {
        attempt.error = failure.message; attempt.validationOutcome = "Inconclusive";
        attempt.applicationStatus = failure.applicationStatus === "NotApplied" ? "NotApplied" : "Unknown";
        if (attempt.applicationStatus === "Unknown") requireReconciliation(run, stage, failure.message);
        else { stage.status = "Failed"; if (run.status !== "Cancelled") run.status = "Failed"; }
      } else {
        stage.result = result;
        attempt.applicationStatus = result?.cleanup && result.cleanup.status !== "Passed" ? "PartiallyApplied" : "Applied";
        const passed = passedStage(stage, result, ticket.sourceVersion) && after === ticket.sourceVersion;
        const reported = result?.outcome || result?.status;
        attempt.validationOutcome = passed ? "Passed" : ["Failed", "Blocked", "Inconclusive"].includes(reported) ? reported : "Inconclusive";
        if (attempt.applicationStatus === "PartiallyApplied") requireReconciliation(run, stage, "External execution cleanup was not confirmed");
        else if (run.status === "Cancelled") stage.status = "Cancelled";
        else { stage.status = passed ? "Succeeded" : "Failed"; stage.sourceVersion = ticket.sourceVersion; run.status = passed ? "Ready" : "Failed";
          if (!passed) attempt.error = after !== ticket.sourceVersion ? "Source changed during validation" : `${stage.type} did not pass`;
        }
      }
      if (run.pauseRequested && run.status === "Ready") { delete run.pauseRequested; run.previousStatus = "Ready"; run.status = "Paused"; }
      run.events.push({ type: "ExternalEffectFinished", stageId: stage.id, attemptId: attempt.attemptId, applicationStatus: attempt.applicationStatus, at: attempt.finishedAt });
      await save(c, run);
      if (!["Unknown", "PartiallyApplied"].includes(attempt.applicationStatus)) await releaseExecution(c, run.runId, attempt.attemptId);
      return run;
    }, "production-pipeline");
    if (run.status !== "Ready") return run;
    currentOptions = fresh;
  }
  throw new Error("Pipeline exceeded bounded stage advancement");
}

export const submitProductionStage = (options) => withSemanticWorkspaceLock(options, async () => {
  const { c, run } = await load(options), stage = run.stages.find((s) => s.id === options.stageId);
  if (hasLegacyGuidance(run.agentRequest)) throw new Error("Advance the pipeline to refresh its legacy host packet before submission.");
  if (run.integrated && stage?.type === "Review") {
    run.completionAssessment = await assessCompletion(c, run, options);
    if (!run.completionAssessment.readyForReview) throw integratedFailure("IntegratedExecutionUnavailable", "I3 required path/currentness/compile evidence is incomplete");
  }
  if (run.status !== "AwaitingAgent" || !stage || !host.has(stage.type) || stage.status !== "AwaitingAgent") throw new Error("No matching host stage is awaiting submission");
  const submission = structuredClone(options.submission);
  if (submission?.requestId !== stage.requestId || !submission.summary?.trim() || !run.requirementIds.every((id) => submission.requirementIds?.includes(id))) throw new Error("Submission must match request, summary and requirements");
  const outputs = await outputHashes(c, stage);
  if (!outputs.every((item) => submission.outputs?.some((s) => s.root === item.root && s.path === item.path && s.sha256 === item.sha256))) throw new Error("Submit exact current hashes for all expected outputs");
  if (stage.type !== "Review" && outputs.every((item) => stage.baselineOutputs.find((b) => b.root === item.root && b.path === item.path)?.sha256 === item.sha256)) throw new Error("Host stage produced no artifact change");
  if (stage.type === "Review" && (!Array.isArray(submission.evidenceRefs) || !submission.evidenceRefs.length)) throw new Error("Review requires evidence references");
  const specialistResults = submission.specialistResults || [];
  if (!Array.isArray(specialistResults)) throw new Error("specialistResults must be an array");
  const preparedWork = run.agentRequest?.specialistWork || [];
  if (new Set(specialistResults.map((r) => r.profileId)).size !== specialistResults.length) throw new Error("Duplicate specialist profile results");
  for (const result of specialistResults) {
    const packet = preparedWork.find((p) => p.profileId === result.profileId)?.packet;
    if (!packet) throw new Error("Specialist result has no ready prepared packet");
    const assessment = validateSpecialistResult({ packet, result });
    if (!assessment.valid) throw new Error(assessment.errors.join("; "));
  }
  if (run.agentRequest?.specialistsRequired && preparedWork.some((p) => !specialistResults.some((r) => r.profileId === p.profileId))) throw new Error("Required specialist contracts need validated results");
  if (usingContract(run)) await checkExperimentalSubmission({c, run, stage, submission,
    sourceVersion: version(await snapshot(c, options)), expectedRevision: options.expectedRevision ?? submission.expectedRevision});
  if (stage.type === "Review") {
    const checks = {}, successful = run.stages.filter((s) => s.status === "Succeeded");
    const proof = (s) => ({ status: "Passed", proofRef: `${run.runId}/${s.id}`, sourceMatches: s.sourceVersion === versionForReview });
    const versionForReview = version(await snapshot(c, options));
    if (stage.requireIndependentReview === true || run.requireIndependentReview === true) {
      if (typeof submission.independentReviewId !== "string") throw new Error("A stored independentReviewId is required; submission attestations cannot establish independence");
      const review = await readIndependentReview({ ...c, reviewId: submission.independentReviewId });
      const acceptanceIds = stage.acceptanceIds || (run.acceptanceIds?.length ? run.acceptanceIds : run.task.acceptanceIds) || [];
      if (!["ReviewSubmitted", "FindingsSubmitted"].includes(review.status) || review.verdict === "Inconclusive" || review.sourceVersion !== versionForReview
        || !run.requirementIds.every((id) => review.requirementIds.includes(id)) || !acceptanceIds.every((id) => review.acceptanceIds.includes(id))) throw new Error("Independent review must be completed for current source and matching REQ/AC scope");
      if (review.contextSeparation !== "HostAttested" || !["ContextSeparated", "Human"].includes(review.reviewMode) || review.judgmentIndependence !== "NotEstablished") throw new Error("Independent review needs trusted host-attested context separation; Self/Unknown/declared claims cannot satisfy the gate");
      if (run.integrated) {
        const closure = await completionReviewModules(c, run, options, versionForReview);
        const unresolved = review.findings.filter((f) => ["Critical", "High"].includes(f.severity) && !closure.findings.has(f.findingId)).map((f) => f.findingId);
        if (unresolved.length) {
          if (!run.events.some((e) => e.type === "RequiredReviewFindingBlocked" && e.reviewId === review.reviewId && e.sourceVersion === versionForReview)) {
            run.events.push({ type: "RequiredReviewFindingBlocked", reviewId: review.reviewId, sourceVersion: versionForReview, findingIds: unresolved, at: new Date().toISOString() }); await save(c, run);
          }
          throw Object.assign(new Error("Required independent findings remain unresolved; use existing review-modules task/revalidation closure"), { code: "RequiredFindingUnresolved", currentRevision: run.revision });
        }
      }
      const subjects = review.subjectSnapshot.subjects;
      for (const s of run.stages.filter((s) => ["Design", "Implement"].includes(s.type) && s.status === "Succeeded")) for (const output of s.result.outputs) {
        if (!subjects.some((entry) => entry.ref === `${output.root}:${output.path}` && entry.sha256 === output.sha256)) throw new Error("Independent review must cover the actual Design/Implement subject artifacts");
      }
      for (const entry of review.contextManifest.provided) {
        const match = /^(project|workspace):(.+)$/.exec(entry.ref);
        if (!match || path.isAbsolute(match[2]) || match[2].split(/[\\/]/).includes("..")) throw new Error("Invalid independent review context ref");
        if ((await outputHashes(c, { outputs: [{ root: match[1], path: match[2] }] }))[0].sha256 !== entry.sha256) throw new Error("Independent review context changed after review");
      }
      // This records review provenance only. Existing policy/owner acceptance below remains mandatory.
      submission.independentReviewEvidence = { reviewId: review.reviewId, packetHash: review.packetHash, sourceVersion: review.sourceVersion, reviewMode: review.reviewMode, contextSeparation: review.contextSeparation, verdict: review.verdict, findingIds: review.findings.map((f) => f.findingId), ownerDecision: review.ownerDecision };
    }
    for (const s of successful) {
      if (s.type === "Compile") checks.Compile = proof(s);
      if (s.type === "Playtest") {
        checks.RuntimeState = proof(s);
        if (s.result.playerInputVerified) checks.PlayerInput = { ...proof(s), route: s.result.inputRoutes?.[0] || s.result.provenance?.inputRoute,
          productionInputObserved: true, effectObserved: true, mutationAuditPassed: s.result.measuredMutations?.length === 0 && s.result.cleanup?.status === "Passed" };
      }
      if (s.type === "Visual") checks.VisualObservation = { ...proof(s), expectedVerdictDisclosed: false, observerRef: s.result.observerId || s.result.requestId };
    }
    checks.DocumentReview = { status: "Passed", proofRef: outputs[0].path, sourceMatches: true };
    const policyEvidence = { artifacts: submission.artifacts, reviews: submission.reviews, checks };
    const assessment = evaluateWorkflowEvidence(run.resolvedPolicy, policyEvidence);
    if (!assessment.passed) throw new Error(assessment.missing.join("; "));
    if (run.integrated) {
      const closure = await completionReviewModules(c, run, options, versionForReview);
      if (run.resolvedPolicy.requiredReviews.some((name) => !closure.modules.has(name))) throw new Error("Required reviews need current Completed review-modules records with revalidated findings");
    }
    const refs = [...Object.values(submission.artifacts || {}).flat(), ...Object.values(submission.reviews || {}).map((r) => r.recordRef)];
    for (const ref of refs) {
      const match = /^(project|workspace):(.+)$/.exec(ref || "");
      if (!match || path.isAbsolute(match[2]) || match[2].split(/[\\/]/).includes("..")) throw new Error("Review proof refs must be project:<relative path> or workspace:<relative path>");
      await outputHashes(c, { outputs: [{ root: match[1], path: match[2] }] });
    }
    if (run.integrated) {
      const refs = [...new Set([...submission.evidenceRefs, ...Object.values(submission.artifacts || {}).flat(), ...Object.values(submission.reviews || {}).map((r) => r.recordRef), ...(submission.findingReviewRefs || []), ...(run.completionAssessment?.visualContextProofs || []).map((x) => x.ref)])];
      if (submission.independentReviewEvidence) refs.push(`workspace:reviews/independent/${submission.independentReviewId}.json`);
      submission.completionProofSnapshot = await Promise.all(refs.map((ref) => completionArtifact(c, ref, null, { json: false })));
    }
  }
  stage.result = { ...submission, outputs, provenance: "CodexHostAuthored" }; stage.status = "Succeeded";
  stage.sourceVersion = version(await snapshot(c, options));
  if (usingContract(run) && stage.sourceVersion !== run.agentRequest.continuation.sourceVersion)
    throw Object.assign(new Error("Refresh the request after a source change"), {code:"ExperimentalSourceChanged"});
  run.status = "Ready"; delete run.agentRequest;
  if (run.integrated && stage.type === "Review") run.completionAssessment = await assessCompletion(c, run, options);
  await save(c, run); return run;
}, "production-pipeline");

export const controlProductionPipeline = (options) => {
  if (options.control === "assess") return assessProductionCompletion(options);
  if (options.control === "execute") return executeProductionReservation(options);
  if (options.control === "collect") return collectProductionExecution(options);
  if (options.control === "stop") return stopProductionExecution(options);
  return withSemanticWorkspaceLock(options, async () => {
  if (options.control === "reserve") return reserveProductionExecutionUnlocked(options);
  const { c, run } = await load(options, { safety: options.control === "cancel" });
  if (options.control === "host-interrupted") {
    const stage = run.stages.find((entry) => entry.id === options.stageId);
    const causes = ["HostUsageLimit", "ModelCallInterrupted", "ElapsedBudgetExceeded", "HostProcessExited", "ResponseLost", "Unknown"];
    if (stage?.status !== "AwaitingAgent" || stage.requestId !== options.requestId || !causes.includes(options.cause))
      throw new Error("Host interruption needs the current unsubmitted host request and an explicit cause.");
    if (!run.events.some((event) => event.type === options.control && event.requestId === stage.requestId && event.cause === options.cause)) {
      run.events.push({ type: options.control, stageId: stage.id, requestId: stage.requestId,
        cause: options.cause, provenance: "Reported", at: new Date().toISOString() });
      await save(c, run);
      note("host-interrupted", { status: "Reported" });
    }
    return run;
  }
  if (options.control === "pause" && run.status === "Executing") run.pauseRequested = true;
  else if (options.control === "pause" && !["Complete", "Cancelled", "Reconciling"].includes(run.status)) { run.previousStatus = run.status; run.status = "Paused"; }
  else if (options.control === "resume" && run.status === "Paused") run.status = run.previousStatus || "Ready";
  else if (options.control === "cancel" && run.status !== "Complete") { run.cancelRequested = true; run.status = "Cancelled"; }
  else if (options.control === "retry" && run.status === "Failed") {
    for (const s of run.stages.filter((s) => s.status === "Failed")) {
      if (["Unknown", "PartiallyApplied"].includes(s.attempts.at(-1)?.applicationStatus)) throw new Error("Unknown external effects require reconciliation before retry");
      s.status = "Pending";
    }
    run.status = "Ready";
  }
  else throw new Error("Invalid pipeline control for its current status");
  run.events.push({ type: options.control, at: new Date().toISOString() }); await save(c, run);
  note(run.events.at(-1).type);
  return run;
}, "production-pipeline");
};

export async function reconcileProductionStage(options) {
  const inspection = await load({ ...options, expectedRevision: undefined }, { readOnly: true, safety: true });
  if (inspection.run.stages.find((s) => s.id === options.stageId)?.attempts.at(-1)?.execution) return collectProductionExecution(options);
  const reservation = await withSemanticWorkspaceLock(options, async () => {
    const { c, run } = await load(options), stage = run.stages.find((s) => s.id === options.stageId);
    if (!stage || !["NeedsReconciliation", "Executing"].includes(stage.status)) throw new Error("Stage does not require reconciliation");
    const attempt = stage.attempts.at(-1);
    if (stage.status === "Executing" && liveLease(attempt)) throw new Error("External stage still owns a live execution lease");
    const handler = options.recoveryHandlers?.[stage.type];
    if (typeof handler !== "function") throw new Error(`No trusted ${stage.type} readback adapter. Configure recoveryHandlers; JSON success claims cannot reconcile external effects`);
    const token = `RECONCILE-${randomUUID()}`;
    stage.status = "Reconciling"; stage.reconciliationToken = token; run.status = "Reconciling";
    stage.reconciliationLease = { pid: process.pid, workspaceInstanceId: c.workspaceInstanceId, expiresAt: new Date(Date.now() + (options.recoveryTimeoutMs ?? 120000)).toISOString() };
    run.events.push({ type: "RecoveryReadbackStarted", stageId: stage.id, attemptId: attempt.attemptId, at: new Date().toISOString() });
    await save(c, run);
    return { c, run, stage, attempt, token, handler, sourceSnapshot: await snapshot(c, options) };
  }, "production-pipeline");
  let readback, error, timer;
  const controller = new AbortController();
  try {
    readback = await Promise.race([
      reservation.handler({ ...reservation.c, run: reservation.run, stage: reservation.stage, attempt: reservation.attempt, sourceSnapshot: reservation.sourceSnapshot, signal: controller.signal }),
      new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("Recovery readback timed out")); }, options.recoveryTimeoutMs ?? 120000); })
    ]);
  } catch (failure) { error = failure; }
  finally { clearTimeout(timer); }
  const fresh = { ...options, expectedRevision: undefined, submission: undefined };
  return withSemanticWorkspaceLock(fresh, async () => {
    const { c, run } = await load(fresh), stage = run.stages.find((s) => s.id === reservation.stage.id), attempt = stage?.attempts.at(-1);
    if (stage?.reconciliationToken !== reservation.token || attempt?.attemptId !== reservation.attempt.attemptId) throw new Error("Recovery reservation changed before readback completion");
    delete stage.reconciliationToken;
    delete stage.reconciliationLease;
    const currentVersion = version(await snapshot(c, options));
    const proofValid = readback?.attemptId === attempt.attemptId && readback.inputFingerprint === attempt.inputFingerprint
      && readback.sourceVersion === currentVersion && Array.isArray(readback.evidenceRefs) && readback.evidenceRefs.length > 0
      && readback.evidenceRefs.every((ref) => typeof ref === "string" && ref.trim())
      && Number.isFinite(Date.parse(readback.observedAt)) && Date.parse(readback.observedAt) >= Date.parse(attempt.startedAt) && Date.parse(readback.observedAt) <= Date.now() + 1000;
    // A timed-out adapter may ignore AbortSignal. Readback must establish it can no longer mutate
    // the target before a known-state result permits replay or reuse.
    const quiescent = !["NotApplied", "Applied"].includes(readback?.applicationStatus) || readback.executionQuiescent === true;
    const applicationStatus = proofValid && quiescent && ["NotApplied", "Applied", "PartiallyApplied", "Unknown"].includes(readback.applicationStatus) ? readback.applicationStatus : "Unknown";
    attempt.reconciliations ||= [];
    attempt.reconciliations.push({ observedAt: new Date().toISOString(), applicationStatus, proof: proofValid ? readback : null,
      error: error?.message || (proofValid ? null : "Readback did not establish current, attributable effect state") });
    attempt.applicationStatus = applicationStatus;
    if (applicationStatus === "NotApplied") {
      stage.status = run.cancelRequested ? "Cancelled" : "Pending"; stage.result = null;
      run.status = run.cancelRequested ? "Cancelled" : "Ready"; delete run.nextAction;
    } else if (applicationStatus === "Applied" && readback.result && currentVersion === attempt.inputSnapshot.sourceVersion) {
      stage.result = readback.result;
      const passed = passedStage(stage, readback.result, currentVersion);
      const cleanupConfirmed = !readback.result.cleanup || readback.result.cleanup.status === "Passed";
      if (!cleanupConfirmed) requireReconciliation(run, stage, "Readback result still has unconfirmed cleanup");
      else {
        attempt.validationOutcome = passed ? "Passed" : "Inconclusive";
        stage.sourceVersion = currentVersion; stage.status = run.cancelRequested ? "Cancelled" : passed ? "Succeeded" : "Failed";
        run.status = run.cancelRequested ? "Cancelled" : passed ? "Ready" : "Failed"; delete run.nextAction;
      }
    } else requireReconciliation(run, stage, "Readback has not established clean replay or a reusable measured result");
    attempt.finishedAt = new Date().toISOString();
    run.events.push({ type: "RecoveryReadbackFinished", stageId: stage.id, attemptId: attempt.attemptId, applicationStatus, at: attempt.finishedAt });
    await save(c, run);
    if (!["NeedsReconciliation", "Reconciling"].includes(stage.status)) await releaseExecution(c, run.runId, attempt.attemptId);
    return run;
  }, "production-pipeline");
}
