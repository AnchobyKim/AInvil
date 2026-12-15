import { createHash, randomUUID } from "node:crypto";
import { boundedExecutionCall, executionFingerprint } from "./execution-contract.mjs";

const inputRoutes = new Set(["VirtualDevice", "InputAction", "PhysicalDevice"]);
const operators = new Set(["equals", "notEquals", "gt", "gte", "lt", "lte", "changed", "deltaGte", "deltaEquals"]);

export const stagedChecks = Object.freeze({
  UI: Object.freeze(["attached","deviceEnabled","updateMode","ticking","frame","delivery","consumption","effect"]),
  Gameplay: Object.freeze(["attached","deviceEnabled","updateMode","ticking","time","physics","delivery","consumption","effect"])
});

function validateStaged(spec, errors) {
  const ui = spec.uiPreflight;
  if (ui === undefined) return;
  if (!ui || spec.track !== "PlayerInput" || spec.setup?.length || spec.steps?.length < 2 ||
      ui.afterStep !== spec.steps?.[0]?.id || !ui.afterStep)
    errors.push("Staged preflight requires UI then Gameplay after the first measured transition");
  for (const [profile, contract] of [["UI",ui],["Gameplay",spec.preflight]]) {
    const checks = contract?.requiredChecks;
    if (contract?.profile !== profile || !Array.isArray(checks) || checks.length !== stagedChecks[profile].length ||
        !stagedChecks[profile].every(id=>checks.includes(id)) || !contract.expectedUpdateMode)
      errors.push("Invalid staged preflight profile or required checks: " + profile);
  }
  if (!ui?.canary?.restoreObservations?.length || !ui.canary.close ||
      !ui.canary.restoreObservations.every(id=>spec.observations?.some(o=>o.name===id)))
    errors.push("UI preflight requires a measured close and explicit restoration observations");
  for (const action of [ui?.canary, ui?.canary?.close]) {
    if (action?.action?.type !== "deviceAction") { errors.push("UI canary requires a measured device action"); continue; }
    errors.push(...validatePlaytestSpec({...spec,uiPreflight:undefined,preflight:undefined,
      steps:[{...action,id:"ui-canary"}]}));
  }
}

export function validatePlaytestSpec(spec) {
  const errors = [];
  if (spec?.visualCapture && (!Number.isInteger(spec.visualCapture.width) || !Number.isInteger(spec.visualCapture.height)
    || spec.visualCapture.width < 32 || spec.visualCapture.height < 32 || spec.visualCapture.width > 2048 || spec.visualCapture.height > 2048
    || !spec.visualCapture.scenePath || !spec.visualCapture.cameraPath)) errors.push("Visual capture requires explicit scene, camera and bounded viewport");
  for (const key of ["scenarioId", "requirementIds", "acceptanceIds", "observations", "steps"]) {
    if (!spec?.[key] || Array.isArray(spec[key]) && !spec[key].length) errors.push(`Missing ${key}.`);
  }
  if (spec?.schemaVersion !== "1.0.0") errors.push("Unsupported schemaVersion.");
  if (!["RuntimeState", "PlayerInput"].includes(spec?.track)) errors.push("track must be RuntimeState or PlayerInput.");
  const names = new Set();
  for (const observation of spec?.observations || []) {
    if (!observation.name || names.has(observation.name)) errors.push("Observation names must be unique and non-empty.");
    names.add(observation.name);
    if (!["ProductionInput", "Gameplay", "Presentation", "Diagnostic"].includes(observation.role)) errors.push(`Invalid role: ${observation.name}.`);
  }
  const ids = new Set();
  for (const step of spec?.steps || []) {
    if (!step.id || ids.has(step.id)) errors.push("Step IDs must be unique and non-empty.");
    ids.add(step.id);
    if (step.action?.releaseCommand!==undefined && (step.action.type!=="deviceAction" ||
        typeof step.action.releaseCommand!=="string" || !step.action.releaseCommand.length || step.action.releaseCommand.length>100 ||
        typeof step.action.pressWitness!=="string" || !step.action.pressWitness.length))
      errors.push("Paired device action requires release command and press witness");
    if (!step.action?.type) errors.push(`Missing action: ${step.id}.`);
    if (step.action?.type === "keyHold" && (typeof step.action.key !== "string" || !/^[a-z0-9]{1,32}$/i.test(step.action.key)
      || !Number.isSafeInteger(step.action.ms) || step.action.ms < 1 || step.action.ms > 1000))
      errors.push(`Timed key holds require a key and 1–1000 ms: ${step.id}.`);
    if (!step.effects?.length) errors.push(`Missing effect assertions: ${step.id}.`);
    if (spec.track === "PlayerInput" && !step.consumption?.length) errors.push(`Missing consumption assertions: ${step.id}.`);
    for (const predicate of [...step.effects || [], ...step.consumption || []]) {
      if (!names.has(predicate.observation) || !operators.has(predicate.operator)) errors.push(`Invalid predicate in ${step.id}.`);
      if (predicate.operator !== "changed" && typeof predicate.value === "undefined") errors.push(`Predicate value is required in ${step.id}.`);
    }
    if (spec.track === "PlayerInput") {
      if (step.action.type === "invoke" || step.action.type === "uiEvent") errors.push(`Direct mutation/event cannot satisfy PlayerInput: ${step.id}.`);
      if ((step.effects || []).some((p) => spec.observations.find((o) => o.name === p.observation)?.role !== "Gameplay")) errors.push(`PlayerInput effects must observe Gameplay: ${step.id}.`);
      if ((step.consumption || []).some((p) => spec.observations.find((o) => o.name === p.observation)?.role !== "ProductionInput")) errors.push(`Consumption must observe ProductionInput: ${step.id}.`);
      if ((step.consumption || []).some((p) => p.operator !== "changed" && !(["deltaGte", "deltaEquals"].includes(p.operator) && typeof p.value === "number" && p.value > 0))) errors.push(`Consumption must establish a new positive input witness: ${step.id}.`);
      if ([...step.effects || [], ...step.consumption || []].some((p) => spec.observations.find((o) => o.name === p.observation)?.probe?.type === "textValue")) errors.push(`UI text cannot be the production input/effect witness: ${step.id}.`);
      const effectNames = new Set((step.effects || []).map((p) => p.observation));
      if ((step.consumption || []).some((p) => effectNames.has(p.observation))) errors.push(`Consumption and effect probes must be independent: ${step.id}.`);
    }
  }
  if (spec?.visualRequired && !spec.visualAssertions?.length) errors.push("Visual acceptance requires visualAssertions.");
  for (const [key, fallback] of [["timeoutMs", 30000], ["pollMs", 50], ["stallMs", 5000]]) {
    const value = spec?.[key] ?? fallback;
    if (!Number.isFinite(value) || value <= 0 || value > 300000) errors.push(`Invalid ${key}.`);
  }
  if (spec) validateStaged(spec, errors);
  return errors;
}

export function evaluatePlaytestPredicate(predicate, before, after) {
  const a = before[predicate.observation], b = after[predicate.observation];
  if (a === undefined || b === undefined) return false;
  switch (predicate.operator) {
    case "equals": return Object.is(b, predicate.value);
    case "notEquals": return !Object.is(b, predicate.value);
    case "changed": return JSON.stringify(a) !== JSON.stringify(b);
    case "gt": return typeof b === "number" && b > predicate.value;
    case "gte": return typeof b === "number" && b >= predicate.value;
    case "lt": return typeof b === "number" && b < predicate.value;
    case "lte": return typeof b === "number" && b <= predicate.value;
    case "deltaGte": return typeof a === "number" && typeof b === "number" && b - a >= predicate.value;
    case "deltaEquals": return typeof a === "number" && typeof b === "number" && b - a === predicate.value;
    default: return false;
  }
}

// REQ-AINVIL-PLAY-001..004. The caller supplies the adapter; this runner has no model/API dependency.
export async function runPlaytest(spec, adapter, options = {}) {
  const errors = validatePlaytestSpec(spec);
  if (errors.length) throw new Error(errors.join("\n"));
  const now = options.now || Date.now;
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const started = now();
  const monotonicStart = performance.now();
  const deadline = Math.min(started + (spec.timeoutMs ?? 30000), options.deadlineAtMs ?? Infinity);
  const trace = [];
  let tracePhase = "Preflight", measurementId;
  let droppedTraceEntries = 0;
  const recordTrace = (entry) => {
    if (trace.length >= (options.maxTraceEntries ?? 2000)) { trace.shift(); droppedTraceEntries++; }
    trace.push(options.integrated ? { ...entry, phase: tracePhase,
      ...(measurementId ? { measurementId } : {}), ...(options.executionIdentity ? { attemptId: options.executionIdentity.attemptId } : {}) } : entry);
  };
  const completed = [];
  const specHash = createHash("sha256").update(JSON.stringify(spec)).digest("hex");
  const report = {
    schemaVersion: "1.0.0", scenarioId: spec.scenarioId, specHash,
    requirementIds: spec.requirementIds, acceptanceIds: spec.acceptanceIds,
    startedAt: new Date(started).toISOString(), finishedAt: null,
    track: spec.track, outcome: "Inconclusive", failureClass: null,
    inputRoutes: [], playerInputVerified: false, runtimeVerified: false,
    setupMutations: [], measuredMutations: [], trace, completedSteps: completed,
    continuation: null, cleanup: { attempted: false, status: "NotRun" },
    provenance: null, limitations: ["Probe roles are explicitly authored contracts; validate their instrumentation against production code.", "Virtual devices are engine inputs, not physical hardware."]
  };
  const bounded = async (fn, label, cleanup = false) => {
    if (options.integrated) {
      const phaseDeadline = cleanup ? options.cleanupDeadlineAtMs : deadline;
      return boundedExecutionCall(fn, phaseDeadline, cleanup ? undefined : options.signal);
    }
    const remaining = cleanup ? (options.cleanupTimeoutMs ?? 3000) : deadline - now();
    if (remaining <= 0) throw Object.assign(new Error(`Timeout: ${label}`), { failureClass: "Timeout" });
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([Promise.resolve().then(() => fn(controller.signal)), new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(Object.assign(new Error(`Timeout: ${label}`), { failureClass: "Timeout" })); }, remaining);
      })]);
    } finally { clearTimeout(timer); }
  };
  const observe = () => bounded((signal) => adapter.observe(spec.observations, { signal }), "observe");
  const stopForObservation = (status) => {
    if (!status) return false;
    report.observationStatus = status;
    if (!["GameplayDefeat", "UnexpectedTerminal", "ObservationMismatch", "ObservationFailed"].includes(status.kind)) return false;
    report.failureClass = status.kind;
    report.reason = status.reason;
    if (status.kind === "GameplayDefeat") report.outcome = "Failed";
    return true;
  };
  try {
    if (spec.uiPreflight && (!options.integrated || adapter.stagedPreflight !== true))
      throw new Error("Integrated adapter with staged preflight capability required");
    report.provenance = await bounded((signal) => adapter.begin(spec, { signal }), "begin");
    if (!report.provenance?.projectPath || !report.provenance?.playMode || report.provenance?.compileVerified !== true) {
      throw Object.assign(new Error("Adapter must establish project identity, clean compile and Play Mode."), { failureClass: "EnvironmentBlocked" });
    }
    if (options.integrated) {
      if (options.continuation) throw new Error("Integrated measurements require a fresh post-preflight baseline");
      if (typeof adapter.preflight !== "function" || !spec.preflight?.requiredChecks?.length) throw Object.assign(new Error("Authored preflight contract and capable adapter required"), { failureClass: "HarnessFailure" });
      const first = spec.uiPreflight ?? spec.preflight;
      const receipt = await bounded(signal=>adapter.preflight(first,{signal}), "preflight");
      report.preflight = spec.uiPreflight ? {status:"Deferred", phases:{UI:receipt}} : receipt;
      recordTrace({type:"preflight",result:receipt});
      if (receipt.status !== "Passed" || receipt.restoration?.status !== "Passed" ||
          first.requiredChecks.some(id=>receipt.checks?.[id] !== true))
        throw Object.assign(new Error("Preflight environment/consumer/effect or restoration not established"), { failureClass:"HarnessFailure" });

    }
    if (options.continuation) {
      if (options.continuation.specHash !== specHash || options.continuation.projectPath !== report.provenance.projectPath
        || options.continuation.sessionId !== report.provenance.sessionId || !report.provenance.sessionId) throw new Error("Continuation must match specification, project and live session.");
      for (const id of options.continuation.completedSteps || []) {
        if (!spec.steps.some((step) => step.id === id)) throw new Error(`Unknown continuation step: ${id}`);
        completed.push(id);
      }
    } else {
      for (const action of spec.setup || []) {
        if (!action.reason) throw new Error("Setup mutation must state a reason.");
        report.setupMutations.push({ action, result: await bounded((signal) => adapter.setup(action, { signal }), "setup") });
      }
    }
    if (options.integrated) {
      measurementId = randomUUID(); tracePhase = "Measurement";
      report.measurement = { measurementId, attemptId: options.executionIdentity?.attemptId || null,
        scenarioId: spec.scenarioId, sessionId: report.provenance.sessionId };
      report.measurementBaseline = await observe();
      recordTrace({ type: "post-preflight-baseline", values: report.measurementBaseline });
    }
    // Start measurements after setup so setup cannot manufacture a measured delta.
    for (const step of spec.steps) {
      if (completed.includes(step.id)) continue;
      if (spec.uiPreflight && step === spec.steps[1]) {
        if (!completed.includes(spec.uiPreflight.afterStep)) throw new Error("Missing measured transition");
        tracePhase = "Preflight";
        const receipt = await bounded(signal=>adapter.preflight(spec.preflight,{signal}), "gameplay preflight");
        report.preflight.phases.Gameplay = receipt;
        recordTrace({type:"gameplay-preflight",result:receipt});
        if (receipt.status !== "Passed" || receipt.restoration?.status !== "Passed" ||
            spec.preflight.requiredChecks.some(id=>receipt.checks?.[id] !== true)) {
          report.preflight.status = "Failed";
          throw new Error("Gameplay preflight failed after measured transition");
        }
        tracePhase = "Measurement";
        report.gameplayBaseline = await observe();
        recordTrace({type:"post-gameplay-preflight-baseline",values:report.gameplayBaseline});
        Object.assign(report.preflight,{status:"Passed",checks:receipt.checks,restoration:receipt.restoration});
      }
      const before = await observe();
      const beforeStatus = adapter.classifyObservation?.({ step, after: before, goalSatisfied: false });
      if (stopForObservation(beforeStatus)) {
        recordTrace({ type: "terminal-before-action", stepId: step.id, before, observationStatus: beforeStatus,
          elapsedMs: now() - started, monotonicElapsedMs: performance.now() - monotonicStart });
        return report;
      }
      const action = await bounded((signal) => adapter.act(step.action, { signal }), `action ${step.id}`);
      const route = action?.route || "Unknown";
      if (!report.inputRoutes.includes(route)) report.inputRoutes.push(route);
      recordTrace({ type: "action", stepId: step.id, before, action, elapsedMs: now() - started });
      if (action?.mutatedState) report.measuredMutations.push({ stepId: step.id, action: step.action });
      if (spec.track === "PlayerInput" && (!inputRoutes.has(route) || action?.mutatedState || action?.accepted !== true)) {
        throw Object.assign(new Error("Input route was not accepted or bypassed gameplay."), { failureClass: "HarnessFailure" });
      }
      const stepStarted = now();
      let lastChanged = now(), last = JSON.stringify(before);
      while (true) {
        const after = await observe();
        const effectsPassed = step.effects.every((p) => evaluatePlaytestPredicate(p, before, after));
        const consumptionPassed = (step.consumption || []).every((p) => evaluatePlaytestPredicate(p, before, after));
        const goalSatisfied = effectsPassed && consumptionPassed;
        const status = adapter.classifyObservation?.({ step, after, goalSatisfied });
        recordTrace({ type: "observation", stepId: step.id, after, effectsPassed, consumptionPassed, elapsedMs: now() - started,
          ...(status ? { observationStatus: status, monotonicElapsedMs: performance.now() - monotonicStart } : {}) });
        if (stopForObservation(status)) return report;
        if (goalSatisfied && status?.kind !== "Unverified") { completed.push(step.id); break; }
        const current = JSON.stringify(after);
        if (current !== last) { lastChanged = now(); last = current; }
        if (now() - stepStarted >= (step.timeoutMs ?? spec.stallMs ?? 5000) || now() - lastChanged >= (spec.stallMs ?? 5000)) {
          report.failureClass = status && now() - stepStarted >= (step.timeoutMs ?? spec.stallMs ?? 5000) ? "Timeout" : "HarnessStalled";
          report.reason = `Could not establish ${step.id}; this does not prove the game is broken.`;
          return report;
        }
        await bounded(() => sleep(spec.pollMs ?? 50), "poll wait");
      }
    }
    if (spec.visualCapture) {
      if (!options.integrated || typeof adapter.captureVisual !== "function") throw new Error("Explicit native capture adapter unavailable; no mock fallback");
      const before = await bounded((signal) => adapter.observe(spec.observations, { signal }), "capture isolation baseline");
      report.visualCapture = await bounded((signal) => adapter.captureVisual({ ...spec.visualCapture, measurementId: report.measurement.measurementId }, { signal }), "native visual capture");
      const after = await bounded((signal) => adapter.observe(spec.observations, { signal }), "capture isolation readback");
      report.captureIsolation = { before, after, unchanged: JSON.stringify(before) === JSON.stringify(after) };
      if (!report.captureIsolation.unchanged) throw new Error("Capture changed observed production state; measured evidence cannot be promoted");
    }
    if (spec.visualRequired) {
      if (!options.visualReviewer) { report.failureClass = "VisualNotReviewed"; report.reason = "Visual acceptance requires an independent observation."; return report; }
      const observation = await bounded((signal) => options.visualReviewer({ adapter, signal }), "visual review");
      report.visualObservation = observation;
      if (observation?.outcome !== "Observed" || !observation?.artifactPaths?.length) { report.failureClass = "VisualNotReviewed"; return report; }
      if (!spec.visualAssertions.every((p) => evaluatePlaytestPredicate(p, observation.beforeValues || observation.values || {}, observation.values || {}))) {
        report.outcome = "Failed"; report.failureClass = "VisualContradiction"; report.reason = "Independent observation contradicted the authored visual criterion."; return report;
      }
    }
    report.outcome = "Passed";
    report.runtimeVerified = true;
    report.playerInputVerified = spec.track === "PlayerInput";
  } catch (error) {
    report.failureClass = error.failureClass || (error.code === "ExecutionTimeout" ? "Timeout" : "HarnessFailure");
    report.reason = error.message;
    report.outcome = error.failureClass === "EnvironmentBlocked" ? "Blocked" : "Inconclusive";
  } finally {
    if (report.provenance && typeof adapter.collectDiagnostics === "function") {
      try {
        const traceDeadline = Math.min(deadline, Date.now() + 1200);
        report.diagnostics = { status: "Collected", data: await boundedExecutionCall(
          (signal) => adapter.collectDiagnostics({ signal }), traceDeadline, options.signal) };
      } catch (error) {
        report.diagnostics = { status: "Unavailable", reason: error.message };
      }
    }
    report.cleanup.attempted = true;
    try {
      const restored = await bounded((signal) => adapter.cleanup({ signal }), "cleanup", true);
      if (options.integrated && (restored?.status !== "Passed" || restored.restored !== true)) throw new Error("Environment restoration readback missing");
      report.cleanup.status = "Passed"; if (options.integrated) { report.cleanup.restored = true; report.cleanup.readback = restored; }
    }
    catch (error) { report.cleanup.status = "Failed"; report.cleanup.reason = error.message; if (report.outcome === "Passed") report.outcome = "Inconclusive"; report.playerInputVerified = false; report.runtimeVerified = false; }
    report.finishedAt = new Date(now()).toISOString();
    report.droppedTraceEntries = droppedTraceEntries;
    if (report.outcome !== "Passed") report.continuation = { specHash, projectPath: report.provenance?.projectPath,
      sessionId: report.provenance?.sessionId, completedSteps: [...completed] };
  }
  return report;
}

// Thin lifecycle adapter around the existing runner, not a second scheduler.
export function createPlaytestExecutionTarget({ descriptor, spec, adapter }) {
  const jobs = new Map();
  const find = (identity) => {
    const job = jobs.get(identity.attemptId);
    if (!job || executionFingerprint(job.identity) !== executionFingerprint(identity)) throw Object.assign(new Error("Original playtest job unavailable"), { code: "ExecutionUnknown" });
    return job;
  };
  return {
    descriptor,
    ...(descriptor.ownershipProtocol ? {
      acquireOwnership: (context) => adapter.acquireOwnership(context),
      releaseOwnership: (context) => adapter.releaseOwnership(context)
    } : {}),
    async request({ identity, deadlineAtMs, operationSignal, cleanupDeadlineAtMs, ownership }) {
      if (jobs.has(identity.attemptId)) return { identity, accepted: true };
      const controller = new AbortController(), job = { identity, controller, started: false, done: false, target: null, report: null };
      const cancel = () => controller.abort();
      if (operationSignal?.aborted) cancel(); else operationSignal?.addEventListener("abort", cancel, { once: true });
      jobs.set(identity.attemptId, job);
      const bind = (context) => ({ ...context, identity, ownership });
      const wrapped = { ...adapter,
        ...Object.fromEntries(["preflight", "act", "observe", "setup", "captureVisual"].filter((key) => typeof adapter[key] === "function")
          .map((key) => [key, (value, context) => adapter[key](value, bind(context))])),
        ...(typeof adapter.collectDiagnostics === "function" ? { collectDiagnostics: (context) => adapter.collectDiagnostics(bind(context)) } : {}),
        cleanup: (context) => adapter.cleanup(bind(context)), async begin(value, context) {
        const provenance = await adapter.begin(value, { ...bind(context), deadlineAtMs });
        job.target = { projectPath: provenance.projectPath, operationId: identity.attemptId, sessionId: provenance.sessionId };
        job.started = true; return provenance;
      } };
      job.promise = runPlaytest(spec, wrapped, { integrated: true, executionIdentity: identity, signal: controller.signal, deadlineAtMs, cleanupDeadlineAtMs })
        .then(async (report) => {
          job.report = report;
          if (descriptor.ownershipProtocol) {
            const packet = { identity, requestAccepted: true, started: job.started, target: job.target,
              termination: { observed: false, executionQuiescent: false, applicationStatus: "Unknown" },
              preflight: report.preflight || { status: "Failed" }, trace: report.trace, cleanup: report.cleanup, result: report, raw: { report } };
            await adapter.publishExecutionResult(packet, { identity, ownership });
          }
        }).catch((error) => { job.error = error.message; })
        .finally(() => { job.done = true; operationSignal?.removeEventListener("abort", cancel); });
      return { identity, accepted: true };
    },
    async stop({ identity, signal, ownership }) {
      const job = jobs.get(identity.attemptId);
      if (job) { find(identity); job.controller.abort(); }
      else if (!descriptor.ownershipProtocol) find(identity);
      if (typeof adapter.stopExecution !== "function") return;
      await adapter.stopExecution({ identity, signal, ownership });
    },
    async readback({ identity, signal, ownership }) {
      const job = jobs.get(identity.attemptId);
      if (!job && descriptor.ownershipProtocol) {
        const external = await adapter.readbackExecution({ identity, signal, ownership });
        return { identity, started: external.started === true, target: external.target,
          termination: { observed: external.executionQuiescent === true, executionQuiescent: external.executionQuiescent === true, applicationStatus: external.applicationStatus } };
      }
      find(identity);
      const external = typeof adapter.readbackExecution === "function" ? await adapter.readbackExecution({ identity, signal, ownership }) : null;
      return { identity, started: job.started, target: job.target,
        termination: { observed: job.done && external?.executionQuiescent === true,
          executionQuiescent: job.done && external?.executionQuiescent === true,
          applicationStatus: job.started ? "Applied" : external?.applicationStatus || "Unknown" } };
    },
    async collect({ identity, signal, ownership }) {
      if (!jobs.has(identity.attemptId) && descriptor.ownershipProtocol) return adapter.collectExecution({ identity, signal, ownership });
      const job = find(identity); await job.promise;
      if (job.error) throw Object.assign(new Error(job.error), { code: "CollectionMissing" });
      if (!job.report) throw Object.assign(new Error(job.error || "No raw playtest result"), { code: "CollectionMissing" });
      const report = job.report;
      return { identity, requestAccepted: true, started: job.started, target: job.target,
        termination: { observed: job.done, executionQuiescent: false, applicationStatus: "Unknown" },
        preflight: report.preflight || { status: "Failed" }, trace: report.trace, cleanup: report.cleanup, result: report,
        raw: { report, limitations: ["Virtual inputs are not OS hardware input", "Probe truth depends on authored instrumentation"] } };
    }
  };
}
