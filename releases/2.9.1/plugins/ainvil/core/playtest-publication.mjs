import path from "node:path";
import { mkdir, realpath, readFile } from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";
import { semanticWorkspace } from "./semantic-lifecycle.mjs";
import { writeArtifact, writeImmutableArtifact } from "./artifact-io.mjs";
import { executionFingerprint } from "./execution-contract.mjs";
import { evaluatePlaytestPredicate, validatePlaytestSpec } from "./playtest-harness.mjs";
import { assessEvidenceCurrentness } from "./evidence-lifecycle.mjs";

export async function executionArtifactStore(c, identity, { create = true } = {}) {
  if (!/^ATTEMPT-[a-f0-9-]+$/.test(identity.attemptId)) throw new Error("Invalid execution artifact identity");
  const root = await realpath(c.workspaceRoot);
  let directory = root;
  for (const part of ["playtests", "attempts", identity.attemptId]) {
    const next = path.join(directory, part);
    try { const resolved = await realpath(next); if (!resolved.startsWith(`${root}${path.sep}`)) throw new Error("Execution artifact path escapes workspace"); }
    catch (error) { if (error.code !== "ENOENT" || !create) throw error; }
    if (create) await mkdir(next, { recursive: true }); directory = await realpath(next);
  }
  const write = async (name, value) => {
    if (!create) throw new Error("Read-only execution artifact store");
    if (!/^[a-z0-9_-]+\.json$/.test(name)) throw new Error("Invalid execution artifact name");
    const bytes = `${JSON.stringify(value, null, 2)}\n`, file = path.join(directory, name);
    if (Buffer.byteLength(bytes) > 16 * 1024 * 1024) throw Object.assign(new Error("Execution artifact exceeds 16 MiB"), { code: "ArtifactTooLarge" });
    await writeImmutableArtifact(file, bytes);
    return { ref: file, sha256: createHash("sha256").update(bytes).digest("hex") };
  };
  return { directory, write };
}

export function validateExecutionPacket(packet, identity) {
  const errors = [];
  if (!packet || typeof packet !== "object" || executionFingerprint(packet.identity ?? null) !== executionFingerprint(identity)) errors.push("Execution identity mismatch");
  if (packet?.started !== true || packet?.requestAccepted !== true) errors.push("Actual start and acceptance evidence required");
  if (!packet?.target || packet.target.operationId !== identity.attemptId || normalizeProjectPath(packet.target.projectPath) !== normalizeProjectPath(identity.projectPath)) errors.push("Execution target mismatch");
  if (typeof packet?.termination?.observed !== "boolean" || typeof packet?.termination?.executionQuiescent !== "boolean") errors.push("Termination observation missing");
  if (!["Applied", "NotApplied", "PartiallyApplied", "Unknown"].includes(packet?.termination?.applicationStatus)) errors.push("Effect readback missing");
  if (!packet?.result || typeof packet.result !== "object" || !Array.isArray(packet.trace) || !packet.preflight || !packet.cleanup || !packet.raw) errors.push("Required raw/preflight/trace/result/cleanup missing");
  return errors;
}

function executionPacketReusable(packet, stageType, spec) {
  const preflightPassed = packet.preflight.status === "Passed" && packet.preflight.restoration?.status === "Passed"
    || stageType !== "Playtest" && packet.preflight.status === "NotApplicable";
  let stagedProof = true;
  if (spec?.uiPreflight) {
    const trace = packet.trace;
    const phases = packet.preflight.phases;
    const matchesReceipt = (entry, profile) => phases?.[profile] && entry.result &&
      executionFingerprint(entry.result) === executionFingerprint(phases[profile]);
    const sequence = [
      e=>e.type==="preflight" && matchesReceipt(e,"UI"),
      e=>e.type==="post-preflight-baseline",
      e=>e.stepId===spec.uiPreflight.afterStep && e.type==="action",
      e=>e.stepId===spec.uiPreflight.afterStep && e.type==="observation" && e.effectsPassed && e.consumptionPassed,
      e=>e.type==="gameplay-preflight" && matchesReceipt(e,"Gameplay"),
      e=>e.type==="post-gameplay-preflight-baseline",
      e=>e.stepId===spec.steps[1].id && e.type==="action"
    ];
    let index=-1;
    stagedProof=sequence.every(match=>{
      index=trace.findIndex((e,i)=>i>index && e.attemptId===packet.identity.attemptId && match(e));
      return index>=0;
    }) && [spec.uiPreflight,spec.preflight].every(contract=>{
      const receipt=phases?.[contract.profile];
      return receipt?.status==="Passed" && receipt.restoration?.status==="Passed" &&
        contract.requiredChecks.every(id=>receipt.checks?.[id]===true);
    }) && packet.result.preflight && executionFingerprint(packet.preflight)===executionFingerprint(packet.result.preflight);
  }
  const runtimeProof = stageType !== "Playtest" || spec && spec.preflight?.requiredChecks?.length > 0
    && spec.preflight.requiredChecks.every((id) => packet.preflight.checks?.[id] === true)
    && playtestStepCoverage(packet.result, spec).complete
    && executionFingerprint(packet.trace) === executionFingerprint(packet.result.trace)
    && packet.result.runtimeVerified === true
    && (spec.track !== "PlayerInput" || packet.result.playerInputVerified === true && packet.result.measuredMutations?.length === 0
      && packet.result.inputRoutes?.length > 0 && packet.result.inputRoutes.every((r) => ["VirtualDevice", "PhysicalDevice", "InputAction"].includes(r)));
  return !!(packet.termination.observed && packet.termination.executionQuiescent && packet.termination.applicationStatus === "Applied"
    && packet.cleanup.status === "Passed" && packet.cleanup.restored === true && preflightPassed
    && runtimeProof && stagedProof);
}

export async function commitExecutionPacket(c, identity, packet, { stageType, spec, beforeCommit } = {}) {
  const errors = validateExecutionPacket(packet, identity);
  if (errors.length) throw Object.assign(new Error(errors.join("; ")), { code: "CollectionInvalid" });
  const store = await executionArtifactStore(c, identity);
  const artifacts = {};
  for (const [name, value] of Object.entries({ identity, "raw-result": packet, preflight: packet.preflight, trace: packet.trace,
    cleanup: packet.cleanup, termination: packet.termination })) artifacts[name] = await store.write(`${name}.json`, value);
  // Read the durable request/start receipts rather than regenerating timestamps.
  for (const name of ["request", "accepted", "started"]) {
    const file = path.join(store.directory, `${name}.json`), bytes = await readFile(file), receipt = JSON.parse(bytes);
    if (executionFingerprint(receipt.identity) !== executionFingerprint(identity)) throw Object.assign(new Error("Receipt identity mismatch"), { code: "CollectionInvalid" });
    if (name === "started" && (receipt.started !== true || executionFingerprint(receipt.target) !== executionFingerprint(packet.target))) throw Object.assign(new Error("Started target and result target disagree"), { code: "CollectionInvalid" });
    artifacts[name] = { ref: file, sha256: createHash("sha256").update(bytes).digest("hex") };
  }
  const reusable = executionPacketReusable(packet, stageType, spec);
  const receipt = { schemaVersion: "1.0.0", identity, collectionStatus: "Collected", artifacts, reusable,
    meaning: "Artifact integrity and lifecycle receipt; not whole-feature acceptance" };
  await beforeCommit?.();
  const commit = await store.write("commit.json", receipt);
  return { ...receipt, commit };
}

export async function readExecutionCommit(c, identity, spec) {
  const store = await executionArtifactStore(c, identity, { create: false });
  const file = path.join(store.directory, "commit.json");
  const bytes = await readFile(file), receipt = JSON.parse(bytes);
  if (executionFingerprint(receipt.identity) !== executionFingerprint(identity) || receipt.collectionStatus !== "Collected") throw new Error("Invalid execution commit");
  for (const entry of Object.values(receipt.artifacts)) {
    if (path.dirname(entry.ref) !== store.directory || path.dirname(await realpath(entry.ref)) !== store.directory
      || createHash("sha256").update(await readFile(entry.ref)).digest("hex") !== entry.sha256) throw new Error("Execution commit artifact drift");
  }
  const packet = JSON.parse(await readFile(receipt.artifacts["raw-result"].ref, "utf8"));
  if (validateExecutionPacket(packet, identity).length || receipt.reusable !== executionPacketReusable(packet, identity.stageType, spec)) throw new Error("Invalid committed packet or reusable verdict");
  for (const name of ["identity", "raw-result", "request", "accepted", "started", "preflight", "trace", "cleanup", "termination"]) if (!receipt.artifacts[name]) throw new Error("Required commit artifact missing");
  return { receipt: { ...receipt, commit: { ref: file, sha256: createHash("sha256").update(bytes).digest("hex") } }, packet };
}

export async function retainCollectionFailure(c, identity, error, raw) {
  const store = await executionArtifactStore(c, identity);
  let rawText;
  try { rawText = typeof raw === "string" ? raw : JSON.stringify(raw); } catch { rawText = "[unserializable result]"; }
  return store.write(`collection-failure-${randomUUID()}.json`, { identity, code: error.code || "CollectionMissing", message: error.message,
    // Bounded raw output; never turn incomplete JSON into a terminal result.
    raw: rawText?.slice(0, 65536) ?? null, observedAt: new Date().toISOString() });
}
import { ingestPlaytestKnowledge } from "./playtest-knowledge.mjs";
import { normalizeProjectPath } from "./validation-coverage.mjs";

// Publish the harness result in the existing release/graph evidence format without
// turning the legacy structural coverage assessment into a player-input certificate.
export function playtestStepCoverage(report, spec) {
  const observed = spec.steps.map((step) => ({ step, trace: report.trace?.findLast((entry) => entry.type === "observation" && entry.stepId === step.id) }));
  const complete = observed.every(({ step, trace }) => report.completedSteps?.includes(step.id) && trace?.effectsPassed === true && (spec.track !== "PlayerInput" || trace.consumptionPassed === true));
  return { observed, complete };
}

// I3 adds an assessment; the original I2 commit/reusable verdict is never rewritten.
export function requiredScenarioSegments(scenario) {
  return scenario.segments || [{ segmentId: "single", stageId: scenario.stageId, phaseIds: scenario.phaseIds }];
}

export function validateRequiredScenarioManifest(manifest, plan, { completeScope = false } = {}) {
  const errors = [], paths = new Set(), covered = new Map();
  if (manifest?.schemaVersion !== "1.0.0" || !Array.isArray(manifest.scenarios) || !manifest.scenarios.length || manifest.scenarios.length > 100) return ["Required manifest needs 1–100 versioned scenarios"];
  const safeId = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(v);
  const ids = (v) => Array.isArray(v) && v.length > 0 && new Set(v).size === v.length;
  for (const s of manifest.scenarios) {
    if (completeScope && Object.keys(s).some((key) => !["pathId", "scenarioId", "stageId", "requirementIds", "acceptanceIds", "phaseIds", "owner", "reason", "segments", "allowedInputRoutes", "visualRequired", "visualStageId", "humanApprovalRequired", "approvalRef", "mandatory", "metadata"].includes(key))) errors.push("Unsupported required-path constraint field");
    if (!safeId(s.pathId) || paths.has(s.pathId) || !ids(s.requirementIds) || !ids(s.acceptanceIds) || !ids(s.phaseIds)
      || typeof s.owner !== "string" || !s.owner.trim() || typeof s.reason !== "string" || !s.reason.trim() || s.mandatory === false) { errors.push("Required path scope is invalid, duplicate or excluded"); continue; }
    paths.add(s.pathId);
    const segments = requiredScenarioSegments(s), stageIds = new Set(), segmentIds = new Set();
    if (!Array.isArray(segments) || !segments.length || segments.length > 30 || s.segments && segments.length < 2) { errors.push(`${s.pathId}: invalid segments`); continue; }
    if (segments[0].stageId !== s.stageId || executionFingerprint(segments.flatMap((x) => x.phaseIds || [])) !== executionFingerprint(s.phaseIds)) errors.push(`${s.pathId}: segment phases differ from sealed path`);
    for (const [i, segment] of segments.entries()) {
      if (completeScope && Object.keys(segment).some((key) => !["segmentId", "stageId", "phaseIds", "boundary"].includes(key))) errors.push(`${s.pathId}: unsupported segment constraint`);
      const stage = plan.stages?.find((x) => x.id === segment.stageId && x.type === "Playtest"), spec = stage?.spec;
      if (!safeId(segment.segmentId) || segmentIds.has(segment.segmentId) || stageIds.has(segment.stageId) || !ids(segment.phaseIds)
        || !spec || spec.scenarioId !== s.scenarioId || validatePlaytestSpec(spec).length
        || s.requirementIds.some((id) => !plan.requirementIds?.includes(id) || !spec.requirementIds.includes(id))
        || s.acceptanceIds.some((id) => !(plan.acceptanceIds || plan.task?.acceptanceIds || []).includes(id) || !spec.acceptanceIds.includes(id))) {
        errors.push(`${s.pathId}: segment stage/REQ/AC/spec mismatch`); continue;
      }
      segmentIds.add(segment.segmentId); stageIds.add(segment.stageId);
      const indexes = segment.phaseIds.map((id) => spec.steps.findIndex((step) => step.id === id));
      if (indexes.some((v, n) => v < 0 || n > 0 && v <= indexes[n - 1])) errors.push(`${s.pathId}: required phase order differs from spec`);
      const phases = covered.get(stage.id) || new Set(); segment.phaseIds.forEach((id) => phases.add(id)); covered.set(stage.id, phases);
      if (s.allowedInputRoutes && (!ids(s.allowedInputRoutes) || s.allowedInputRoutes.some((r) => !["VirtualDevice", "PhysicalDevice", "InputAction"].includes(r)))) errors.push(`${s.pathId}: invalid production input routes`);
      if (i > 0) {
        const b = segment.boundary;
        if (completeScope && b && Object.keys(b).some((key) => !["kind", "checkpointId", "fromSegmentId", "savePhaseId", "restorePhaseId", "saveHashObservation", "restoreHashObservation"].includes(key))) errors.push(`${s.pathId}: unsupported session transition`);
        if (b?.kind !== "SaveReload" || !safeId(b.checkpointId) || b.fromSegmentId !== segments[i - 1].segmentId
          || !segments[i - 1].phaseIds.includes(b.savePhaseId) || !segment.phaseIds.includes(b.restorePhaseId)
          || typeof b.saveHashObservation !== "string" || typeof b.restoreHashObservation !== "string"
          || !spec.observations.some((o) => o.name === b.restoreHashObservation && o.role === "Gameplay")) errors.push(`${s.pathId}: declared SaveReload boundary required`);
      } else if (segment.boundary) errors.push(`${s.pathId}: first segment cannot inherit another execution`);
    }
    if (s.humanApprovalRequired !== undefined && typeof s.humanApprovalRequired !== "boolean") errors.push(`${s.pathId}: invalid human gate`);
    if (s.visualRequired !== undefined && typeof s.visualRequired !== "boolean") errors.push(`${s.pathId}: invalid visual gate`);
  }
  if (completeScope) for (const stage of (plan.stages || []).filter((x) => x.type === "Playtest")) {
    if (stage.spec.steps.some((step) => !covered.get(stage.id)?.has(step.id))) errors.push(`${stage.id}: approved stage phases omitted from required manifest`);
  }
  return errors;
}

export function assessRequiredPhaseTrace({ packet, spec, phaseIds, allowedInputRoutes }) {
  const report = packet.result, trace = packet.trace || [], errors = [], phases = [];
  if (validatePlaytestSpec(spec).length) errors.push("InvalidScenarioSpec");
  if (report.specHash !== createHash("sha256").update(JSON.stringify(spec)).digest("hex")) errors.push("ScenarioSpecHashMismatch");
  if (report.droppedTraceEntries) errors.push("TruncatedMeasurementTrace");
  const baselineIndexes = trace.flatMap((t, i) => t.type === "post-preflight-baseline" ? [i] : []);
  if (baselineIndexes.length !== 1 || !report.measurementBaseline || report.continuation) errors.push("FreshMeasurementIntervalMissing");
  let cursor = baselineIndexes[0] ?? trace.length, lastElapsed = -Infinity;
  const measurementId = report.measurement?.measurementId;
  if (report.measurement && (report.measurement.attemptId !== packet.identity.attemptId || report.measurement.sessionId !== report.provenance?.sessionId || report.measurement.scenarioId !== report.scenarioId)) errors.push("MeasurementIdentityMismatch");
  if (executionFingerprint(report.trace) !== executionFingerprint(trace)) errors.push("MixedTrace");
  for (const [i, entry] of trace.entries()) {
    if (i > cursor && entry.type === "preflight") errors.push("CanaryInMeasurement");
    if (entry.attemptId && entry.attemptId !== packet.identity.attemptId || entry.sessionId && entry.sessionId !== packet.target.sessionId
      || entry.scenarioId && entry.scenarioId !== spec.scenarioId) errors.push("ForeignTraceIdentity");
    if (i > cursor && entry.type !== "preflight") {
      if (!["action", "observation"].includes(entry.type)) errors.push("UnexpectedMeasuredOperation");
      if (entry.phase && entry.phase !== "Measurement" || measurementId && entry.measurementId !== measurementId) errors.push("ForeignMeasurementInterval");
      if (entry.elapsedMs !== undefined) { if (!Number.isFinite(entry.elapsedMs) || entry.elapsedMs < lastElapsed) errors.push("TraceTimeReversed"); lastElapsed = entry.elapsedMs; }
    }
  }
  const actions = trace.slice(cursor + 1).filter((t) => t.type === "action").map((t) => t.stepId);
  const expected = spec.steps.map((s) => s.id);
  if (executionFingerprint(actions) !== executionFingerprint(expected)) errors.push("MeasuredPhaseOrderMismatch");
  const coverage = playtestStepCoverage(report, spec);
  for (const phaseId of phaseIds) {
    const step = spec.steps.find((s) => s.id === phaseId), reasons = []; let acceptedObservation;
    const actionIndex = trace.findIndex((t, i) => i > cursor && t.type === "action" && t.stepId === phaseId);
    const nextAction = trace.findIndex((t, i) => i > actionIndex && t.type === "action");
    const end = nextAction < 0 ? trace.length : nextAction;
    const action = trace[actionIndex];
    const observations = actionIndex < 0 ? [] : trace.slice(actionIndex + 1, end).filter((t) => t.type === "observation" && t.stepId === phaseId);
    const routes = allowedInputRoutes || ["VirtualDevice", "PhysicalDevice", "InputAction"];
    if (!step || actionIndex < 0 || !report.completedSteps?.includes(phaseId)) reasons.push("PhaseNotExecuted");
    if (spec.track !== "PlayerInput" || !routes.includes(action?.action?.route) || action?.action?.accepted !== true || action?.action?.mutatedState || report.measuredMutations?.length) reasons.push("ProductionInputNotEstablished");
    if (step) {
      if (!step.consumption?.length || step.consumption.some((p) => spec.observations.find((o) => o.name === p.observation)?.role !== "ProductionInput")) reasons.push("ProductionConsumerMissing");
      if (!step.effects?.length || step.effects.some((p) => spec.observations.find((o) => o.name === p.observation)?.role !== "Gameplay")) reasons.push("IndependentEffectMissing");
      const observed = observations.find((o) => o.effectsPassed === true && o.consumptionPassed === true
        && step.consumption?.every((p) => evaluatePlaytestPredicate(p, action.before, o.after)) && step.effects.every((p) => evaluatePlaytestPredicate(p, action.before, o.after)));
      if (!observed) reasons.push("ConsumptionOrAcceptanceEffectNotObserved");
      acceptedObservation = observed;
      if (!coverage.observed.find((o) => o.step.id === phaseId)?.trace) reasons.push("StepCoverageMissing");
    }
    phases.push({ phaseId, outcome: reasons.length ? "Unverified" : "Satisfied", reasons, attemptId: packet.identity.attemptId,
      sessionId: packet.target.sessionId, measurementId: measurementId || "ImplicitI2TraceInterval", traceActionIndex: actionIndex,
      traceObservationIndex: acceptedObservation ? trace.indexOf(acceptedObservation) : null, inputRoute: action?.action?.route || null,
      requirementIds: spec.requirementIds, acceptanceIds: step?.acceptanceIds || spec.acceptanceIds });
  }
  if (report.runtimeVerified !== true || report.playerInputVerified !== true || report.scenarioId !== spec.scenarioId || report.track !== spec.track
    || report.provenance?.sessionId !== packet.target.sessionId || !packet.target.sessionId) errors.push("RuntimeScenarioSessionNotVerified");
  return { phases, errors: [...new Set(errors)], satisfied: !errors.length && phases.every((p) => p.outcome === "Satisfied"),
    measurementAssurance: measurementId ? "ExplicitMeasurementIdentity" : "CollectorBoundI2TraceInterval" };
}

export function assessRequiredPath({ scenario, bundles, currentSnapshot, currentEnvironments = {}, manifestSha256, planFingerprint, projectId, workspaceInstanceId }) {
  const reasons = [], segments = []; let executionCollected = true;
  for (const segment of requiredScenarioSegments(scenario)) {
    const bundle = bundles.find((b) => b.stageId === segment.stageId);
    if (!bundle?.packet || bundle.errors?.length) { executionCollected = false; reasons.push(...(bundle?.errors || ["CollectionMissing"])); segments.push({ segmentId: segment.segmentId, outcome: "Unverified", phases: [] }); continue; }
    const { packet, identity, spec } = bundle;
    if (bundle.scopeStale) reasons.push("StaleScenarioSpec");
    if (packet.result.outcome === "Passed" && (bundle.receipt?.reusable !== true || bundle.originalValidationOutcome !== "Passed" || bundle.stageStatus !== "Succeeded")) reasons.push("OriginalValidationNotPassed");
    if (scenario.scenarioId !== spec.scenarioId || scenario.requirementIds.some((id) => !spec.requirementIds.includes(id) || !packet.result.requirementIds?.includes(id))
      || scenario.acceptanceIds.some((id) => !spec.acceptanceIds.includes(id) || !packet.result.acceptanceIds?.includes(id))) reasons.push("ExecutionScopeMismatch");
    const observedEnvironment = currentEnvironments[identity.adapterId];
    const currentEnvironment = observedEnvironment ? { backendId: observedEnvironment.backendId, adapterId: observedEnvironment.adapterId,
      backendInstanceId: observedEnvironment.backendInstanceId || null, environmentHash: observedEnvironment.environmentHash, adapterVersion: observedEnvironment.adapterVersion } : null;
    const environmentSnapshot = { backendId: identity.backendId, adapterId: identity.adapterId, backendInstanceId: identity.backendInstanceId || null, environmentHash: identity.environmentHash, adapterVersion: bundle.adapterVersion };
    const freshness = assessEvidenceCurrentness({ evidence: { sourceVersion: identity.sourceVersion, projectId: identity.projectId, workspaceInstanceId: identity.workspaceInstanceId, environmentSnapshot }, currentSnapshot, projectId, workspaceInstanceId, environmentSnapshot: currentEnvironment });
    if (identity.projectId !== projectId || identity.workspaceInstanceId !== workspaceInstanceId || identity.stageId !== segment.stageId) reasons.push("ExecutionScopeMismatch");
    if (identity.manifestSha256 !== manifestSha256 || identity.planFingerprint !== planFingerprint || !freshness.sourceApplicable) reasons.push("StaleSourcePlanManifest");
    if (freshness.environmentFreshness !== "Current") reasons.push(currentEnvironment ? "StaleEnvironment" : "EnvironmentUnverified");
    if (!bundle.safetyVerified) reasons.push("TerminationRestorationOrOwnershipUnverified");
    const measured = assessRequiredPhaseTrace({ packet, spec, phaseIds: segment.phaseIds, allowedInputRoutes: scenario.allowedInputRoutes });
    reasons.push(...measured.errors);
    if (!measured.satisfied) reasons.push("RequiredPhaseEvidenceMissing");
    if (packet.result.outcome !== "Passed" || bundle.cancelled) reasons.push(bundle.cancelled ? "ExecutionCancelled" : packet.result.outcome === "Failed" ? "ExecutionFailed" : packet.result.outcome === "Blocked" ? "EnvironmentBlocked" : "ExecutionUnverified");
    segments.push({ segmentId: segment.segmentId, stageId: segment.stageId, attemptId: identity.attemptId, sessionId: packet.target.sessionId,
      outcome: measured.satisfied ? "Satisfied" : "Unverified", phases: measured.phases, freshness, measurementAssurance: measured.measurementAssurance,
      originalOutcome: packet.result.outcome, originalValidationOutcome: bundle.originalValidationOutcome, commit: bundle.commit });
  }
  const unique = [...new Set(reasons)];
  const outcome = unique.includes("ExecutionFailed") ? "Failed" : unique.includes("ExecutionCancelled") ? "Cancelled"
    : unique.some((r) => r.startsWith("Stale")) ? "Stale" : unique.includes("EnvironmentBlocked") ? "Blocked"
      : unique.length ? segments.some((s) => s.outcome === "Satisfied") ? "Partial" : "Unverified" : "Satisfied";
  return { pathId: scenario.pathId, scenarioId: scenario.scenarioId, requirementIds: scenario.requirementIds, acceptanceIds: scenario.acceptanceIds,
    executionCollected, outcome, reasons: unique, segments, requiredPathSatisfied: outcome === "Satisfied" };
}

export function playtestValidationEvidence(report, spec, { projectRoot, reportPath, classification = "Operational" }) {
  const { observed, complete } = playtestStepCoverage(report, spec);
  const passed = report.outcome === "Passed" && report.runtimeVerified === true && report.sourceStateVerified === true
    && report.cleanup?.status === "Passed" && complete && (spec.track !== "PlayerInput" || report.playerInputVerified === true && report.measuredMutations?.length === 0)
    && (spec.track !== "PlayerInput" || report.inputRoutes?.length > 0 && report.inputRoutes.every((route) => ["VirtualDevice", "PhysicalDevice", "InputAction"].includes(route)))
    && normalizeProjectPath(report.provenance?.projectPath) === normalizeProjectPath(projectRoot);
  const status = passed ? "Passed" : report.outcome === "Failed" ? "Failed" : "Blocked";
  const checks = [
    { checkId: "harness.play_mode_enter", type: "PlayMode", target: "unity_enter_play_mode", status: report.provenance?.playMode ? "Passed" : "Blocked" },
    ...observed.map(({ step, trace }) => ({ checkId: `harness.assertions.${step.id}`, type: "PlayMode", target: "production_observation", status: trace?.effectsPassed && (spec.track !== "PlayerInput" || trace?.consumptionPassed) ? "Passed" : "Blocked" })),
    { checkId: "harness.cleanup", type: "PlayMode", target: "input_release_and_cleanup", status: report.cleanup?.status === "Passed" ? "Passed" : "Blocked" },
    { checkId: "harness.source", type: "Static", target: "source_snapshot", status: report.sourceStateVerified ? "Passed" : "Blocked" }
  ];
  for (const route of report.inputRoutes || []) {
    const target = { DirectMethod: "unity_invoke_component_method", UiEvent: "unity_click_ui_button", EditorEvent: "unity_send_key_event", VirtualDevice: "virtual_input_device", PhysicalDevice: "physical_input_device", InputAction: "production_input_action" }[route] || "unknown_input";
    checks.push({ checkId: `harness.route.${route}`, type: "Input", target, status: passed ? "Passed" : "Blocked" });
  }
  return { schemaVersion: "1.0.0", evidenceId: `EVID-playtest-${String(spec.scenarioId).replace(/[^A-Za-z0-9_-]/g, "_")}`, source: "UnityBridge", classification,
    scenarioId: spec.scenarioId, validationLevel: report.provenance?.playMode ? "Runtime Tested" : "Environment Blocked", status,
    failureClass: passed ? "None" : "Unknown", acceptanceIds: spec.acceptanceIds, requirementIds: spec.requirementIds,
    unityProjectPath: report.provenance?.projectPath || projectRoot, unityTargets: spec.observations.map((o) => o.probe?.target).filter(Boolean), checks,
    assertions: observed.map(({ step, trace }) => ({ id: step.id, result: trace?.effectsPassed && (spec.track !== "PlayerInput" || trace?.consumptionPassed) ? "Passed" : "Failed" })),
    playModeAttempted: Boolean(report.provenance?.playMode), playModeStatus: { entered: report.provenance?.playMode ? "Passed" : "NotRun" },
    sourceSnapshot: report.sourceSnapshot, observations: { playtestReportPath: reportPath, track: report.track, inputRoutes: report.inputRoutes,
      playerInputVerified: report.playerInputVerified, sourceStateVerified: report.sourceStateVerified },
    startedAt: report.startedAt, finishedAt: report.finishedAt,
    remainingGaps: [...(report.limitations || []), ...(!complete ? ["Complete evaluated step trace is unavailable; release evidence remains blocked."] : [])],
    nextActions: passed ? [] : ["Inspect the raw playtest report and rerun the affected acceptance checks."] };
}

export async function publishPlaytestEvidence(options) {
  const c = await semanticWorkspace(options), { report, spec, snapshot } = options;
  const name = String(spec.scenarioId).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 100);
  const reportPath = path.join(c.workspaceRoot, "playtests", `${name}-latest.json`);
  const evidence = playtestValidationEvidence(report, spec, { projectRoot: c.projectRoot, reportPath, classification: options.classification });
  await writeArtifact(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  const evidencePath = path.join(c.workspaceRoot, "validation/evidence", `EVID-playtest-${name}-latest.json`);
  await writeArtifact(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
  const knowledge = report.provenance?.projectPath ? await ingestPlaytestKnowledge({ ...c, report, spec, snapshot })
    : { retained: false, reason: "No project-bound runtime provenance; blocked raw report and evidence retained." };
  return { reportPath, evidencePath, evidence, knowledge };
}
