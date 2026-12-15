// REQ-AINVIL2-EXEC-001: additive optimistic concurrency; legacy callers remain supported.
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

// I1 is a reservation/contract feature, NOT an integrated gameplay executor.
export const integratedContractVersion = "1.0.0";
export const integratedBudgetDefaults = Object.freeze({ maxAttemptsPerOperation: 2, maxTotalAttempts: 4,
  maxSameFailure: 2, maxReadRetries: 2, maxExecutionWallMs: 480000, maxStageMs: 180000,
  cleanupReserveMs: 20000, collectionReserveMs: 10000, reportReserveMs: 5000 });
const integratedError = (code, message) => Object.assign(new Error(message), { code });
const positiveInteger = (v, max) => Number.isSafeInteger(v) && v > 0 && v <= max;

export function validateIntegratedContract(value) {
  const errors = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) return ["integrated must be an object"];
  if (value.contractVersion !== integratedContractVersion) errors.push("Unsupported integrated.contractVersion");
  if (typeof value.planVersion !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(value.planVersion)) errors.push("Invalid integrated.planVersion");
  if (typeof value.manifestRef !== "string" || !/^workspace:[A-Za-z0-9_./-]+$/.test(value.manifestRef)
    || value.manifestRef.slice(10).split("/").some((s) => !s || s === "." || s === "..")) errors.push("Manifest must be a safe workspace reference");
  if (!/^[a-f0-9]{64}$/.test(value.manifestSha256 || "")) errors.push("Manifest SHA256 is required");
  for (const key of Object.keys(value)) if (!["contractVersion", "planVersion", "manifestRef", "manifestSha256", "budget"].includes(key)) errors.push(`Unknown integrated field: ${key}`);
  const budget = value.budget;
  if (!budget || typeof budget !== "object" || Array.isArray(budget)) return [...errors, "Explicit integrated budget is required"];
  for (const key of Object.keys(budget)) if (!Object.hasOwn(integratedBudgetDefaults, key)) errors.push(`Unknown budget field: ${key}`);
  for (const key of Object.keys(integratedBudgetDefaults)) {
    const maximum = key.endsWith("Ms") ? (key === "maxExecutionWallMs" ? 3600000 : 300000) : 100;
    if (key === "maxReadRetries") { if (!Number.isSafeInteger(budget[key]) || budget[key] < 0 || budget[key] > 10) errors.push(`Invalid budget ${key}`); }
    else if (!positiveInteger(budget[key], maximum)) errors.push(`Invalid budget ${key}`);
  }
  const reserves = budget.cleanupReserveMs + budget.collectionReserveMs + budget.reportReserveMs;
  if (!(reserves < budget.maxStageMs && budget.maxStageMs <= budget.maxExecutionWallMs)) errors.push("Stage/wall budget must leave cleanup, collection and report reserves");
  if (budget.maxAttemptsPerOperation > budget.maxTotalAttempts) errors.push("Operation cap exceeds total attempt cap");
  return errors;
}

// A source-on-disk fingerprint, not a loaded-process or publisher attestation.
export async function getIntegratedContractSupport() {
  const files = ["./execution-contract.mjs", "./production-pipeline.mjs", "./capability-registry.mjs",
    "./phase2-context.mjs", "./context-planner.mjs", "./specialist-router.mjs",
    "./artifact-io.mjs", "./playtest-publication.mjs", "./playtest-harness.mjs", "./playtest-unity-adapter.mjs", "./unity-compile-gate.mjs",
    "../schemas/production_pipeline.schema.json", "../schemas/integrated_execution.schema.json",
    "../unity-package/Packages/com.codex.unity-bridge/Editor/CodexUnityBridgeOwnership.cs",
    "../unity-package/Packages/com.codex.unity-bridge/Editor/CodexUnityBridgeServer.cs", "./visual-review.mjs", "./evidence-lifecycle.mjs",
    "./phase2-policy.mjs", "./workflow-policy.mjs", "./model-led.mjs", "./phase3-context.mjs", "./phase3-catalog.json", "./phase3-host.mjs", "./phase3-entry.mjs", "./phase4-session.mjs", "./phase4-tools.mjs", "./phase4-runtime.mjs", "./product-design.mjs", "./product-unity.mjs", "./design-analysis.mjs", "../mcp-server/platform-server.mjs",
    "../schemas/required_scenario_manifest.schema.json", "../schemas/playtest_spec.schema.json"];
  const hashes = await Promise.all(files.map(async (file) => [file, createHash("sha256").update(await readFile(new URL(file, import.meta.url))).digest("hex")]));
  return { contractVersion: integratedContractVersion, implementationFingerprint: executionFingerprint(hashes),
    fingerprintScope: "Contract source files on disk; not runtime attestation", phase: "I0/I1",
    reservationSupported: true, executionEnabled: false, clientAcknowledgementRequired: true,
    executionLifecycle: { version: "1.0.0", trustedAdapters: true, phase: "I2", defaultBackendCertified: false,
      sharedBackend: { ownershipProtocol: "1.0.0", enforcementRequired: "Backend command dispatch", expiryTransfersOwnership: false,
        certification: "Uncertified", originalOperationReadbackSeparate: true },
      visualCapture: { version: "I4-1.0.0", backend: "UnityCamera.RenderTexture", scope: "Built-in pipeline, explicit owned post-measurement capture", defaultBackendCertified: false, automaticCapture: false },
      visualRenderers: { supported: ["UnityCamera.RenderTexture", "UnityURP.StandardRequest"], urpRequiresExplicitRequest: true, hdrpSupported: false, certification: "Uncertified" },
      completionAssessment: { version: "I3-1.0.0", deterministicEvidenceAggregation: true, newExecutionRequired: false,
        currentEnvironmentReadbackRequired: true, pathCoverageIsNotScopeAcceptance: true,
        supportedSessionBoundaries: ["SaveReloadSameBackendEnvironment"], legacyI2TraceIntervalsSupported: true } } };
}

export async function boundedExecutionCall(fn, deadlineAtMs, signal) {
  if (!Number.isFinite(deadlineAtMs) || Date.now() >= deadlineAtMs) throw Object.assign(new Error("Execution phase deadline exhausted before call"), { code: "ExecutionTimeout" });
  const controller = new AbortController(); let timer;
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort(); else signal?.addEventListener("abort", abort, { once: true });
  try {
    return await Promise.race([Promise.resolve().then(() => { controller.signal.throwIfAborted(); return fn(controller.signal); }),
      new Promise((_, reject) => {
        const fail = () => reject(Object.assign(new Error("Execution cancelled"), { code: "ExecutionCancelled" }));
        if (controller.signal.aborted) fail(); else controller.signal.addEventListener("abort", fail, { once: true });
        timer = setTimeout(() => { reject(Object.assign(new Error("Execution phase deadline exhausted"), { code: "ExecutionTimeout" })); controller.abort(); }, Math.max(0, deadlineAtMs - Date.now()));
      })]);
  } finally { clearTimeout(timer); signal?.removeEventListener("abort", abort); }
}

// Clients must call this BEFORE sending a strict request to an old/unknown server.
export function assertIntegratedSupport(support, expectedVersion = integratedContractVersion) {
  if (!support || support.contractVersion !== expectedVersion || expectedVersion !== integratedContractVersion
    || support.reservationSupported !== true || !/^[a-f0-9]{64}$/.test(support.implementationFingerprint || "")) {
    throw integratedError("IntegratedUnsupported", "Server does not advertise the requested integrated contract; legacy fallback is forbidden");
  }
  return { contractVersion: expectedVersion, implementationFingerprint: support.implementationFingerprint };
}

export function assertIntegratedClient(clientSupport, serverSupport) {
  const expected = assertIntegratedSupport(serverSupport);
  if (clientSupport?.contractVersion !== expected.contractVersion || clientSupport?.implementationFingerprint !== expected.implementationFingerprint) {
    throw integratedError("IntegratedClientUnsupported", "Explicit current integrated client acknowledgement is required");
  }
}

export function assertIntegratedPipelineResponse(run, contract) {
  if (!run?.integrated || executionFingerprint(run.integrated) !== executionFingerprint(contract) || !run.integratedState) {
    throw integratedError("IntegratedDowngrade", "Server did not persist the integrated contract; do not advance this run");
  }
  return run;
}

// Called only under the existing production workspace lock. A reservation consumes
// an attempt even if it expires; resume/source changes cannot refund that history.
export function reserveIntegratedBudget(state, policy, { stageId, attemptId, sourceVersion, inputFingerprint, now }) {
  if (!Number.isFinite(now) || now < 0) throw integratedError("IntegratedClockInvalid", "Invalid reservation clock");
  if (state.lastObservedAt !== null && now < state.lastObservedAt) throw integratedError("IntegratedClockInvalid", "Clock moved backwards; reservation refused");
  const records = state.reservations;
  const active = records.find((r) => r.status === "Reserved" && r.expiresAtMs > now);
  if (active) throw integratedError("IntegratedReservationBusy", "An integrated reservation is already active");
  const deadline = state.deadlineAtMs ?? now + policy.maxExecutionWallMs;
  const reserves = policy.cleanupReserveMs + policy.collectionReserveMs + policy.reportReserveMs;
  const expiresAtMs = Math.min(deadline, now + policy.maxStageMs);
  if (records.length >= policy.maxTotalAttempts || records.filter((r) => r.stageId === stageId).length >= policy.maxAttemptsPerOperation
    || expiresAtMs - now <= reserves) throw integratedError("IntegratedBudgetExceeded", "Attempt or execution budget exhausted; no reservation made");
  for (const r of records) if (r.status === "Reserved") r.status = "Expired";
  state.startedAtMs ??= now; state.deadlineAtMs = deadline; state.lastObservedAt = now;
  const record = { attemptId, stageId, sourceVersion, inputFingerprint, reservedAtMs: now, expiresAtMs,
    executionDeadlineAtMs: expiresAtMs - reserves, cleanupReserveMs: policy.cleanupReserveMs,
    collectionReserveMs: policy.collectionReserveMs, reportReserveMs: policy.reportReserveMs,
    status: "Reserved", executionStarted: false };
  records.push(record);
  return record;
}

export function executionRevision(record) {
  const revision = record.revision ?? 0;
  if (!Number.isSafeInteger(revision) || revision < 0) throw new Error("Invalid execution revision");
  return revision;
}

export function assertExecutionRevision(record, expectedRevision) {
  const actual = executionRevision(record);
  if (expectedRevision === undefined) return actual;
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision !== actual) {
    const error = new Error(`Execution revision conflict: expected ${expectedRevision}, current ${actual}`);
    error.code = "RevisionConflict";
    error.expectedRevision = expectedRevision;
    error.currentRevision = actual;
    throw error;
  }
  return actual;
}

export function executionFingerprint(value) {
  const canonical = (item) => Array.isArray(item) ? item.map(canonical) : item !== null && typeof item === "object"
    ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, canonical(item[key])])) : item;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}

export function createExecutionAttempt({ runId, stageId, sourceVersion, input = {}, policy = {}, projectId = null, workspaceInstanceId = null, startedAt = new Date().toISOString() }) {
  if (![runId, stageId, sourceVersion].every((s) => typeof s === "string" && s.length > 0)) throw new Error("Attempt requires run, stage and source version");
  return {
    attemptId: `ATTEMPT-${randomUUID()}`,
    idempotencyKey: executionFingerprint({ runId, stageId, sourceVersion, input, policy, projectId, workspaceInstanceId }),
    inputFingerprint: executionFingerprint({ sourceVersion, input, policy, projectId, workspaceInstanceId }),
    inputSnapshot: { sourceVersion, input: structuredClone(input), policy: structuredClone(policy), projectId, workspaceInstanceId }, startedAt,
    // Identity is not an exactly-once guarantee or proof that external effects occurred.
    applicationStatus: "Unknown", validationOutcome: "NotChecked"
  };
}

export function createExecutionEnvelope({ projectId = null, workspaceInstanceId = null, runId = null, stageId = null,
  attemptId = null, taskId = null, requirementIds = [], acceptanceIds = [], inputSnapshot = null,
  executionStatus = "Unknown", applicationStatus = "Unknown", validationOutcome = "NotChecked",
  artifactRefs = [], evidenceRefs = [], error = null } = {}) {
  if (!["Planned", "Running", "Succeeded", "Failed", "Blocked", "Cancelled", "Unknown"].includes(executionStatus)
    || !["NotApplied", "Applied", "PartiallyApplied", "Unknown"].includes(applicationStatus)
    || !["Passed", "Failed", "Blocked", "Inconclusive", "NotChecked"].includes(validationOutcome)) throw new Error("Invalid common execution/application/validation outcome");
  for (const [name, values] of Object.entries({ requirementIds, acceptanceIds, artifactRefs, evidenceRefs })) {
    if (!Array.isArray(values) || values.some((value) => typeof value !== "string" || !value)) throw new Error(`Invalid execution ${name}`);
  }
  return { schemaVersion: "1.0.0", projectId, workspaceInstanceId, runId, stageId, attemptId, taskId,
    requirementIds: [...new Set(requirementIds)], acceptanceIds: [...new Set(acceptanceIds)], inputSnapshot,
    executionStatus, applicationStatus, validationOutcome, artifactRefs, evidenceRefs, error };
}
