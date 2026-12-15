import path from "node:path";
import { readFile, realpath } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { writeArtifact, writeImmutableArtifact } from "./artifact-io.mjs";
import { executionFingerprint as fingerprint } from "./execution-contract.mjs";
import { runGoalPlaytest, validateGoalPlaytestSpec } from "./goal-playtest.mjs";
import { evaluatePlaytestPredicate } from "./playtest-harness.mjs";
import { withSemanticWorkspaceLock } from "./semantic-lifecycle.mjs";
import { confirmDiscoveryFrameDelivery, createVisualReview, readDiscoveryVisualFrame, readVisualFrame } from "./visual-review.mjs";
import { routeSpecialistTask } from "./specialist-router.mjs";
import { selectProductionGuidance } from "./production-guidance.mjs";
import { diagnoseDiscoveryTurn, draftDiagnosticHypotheses, rankDiagnosticOptions, summarizeDiagnosticHypotheses, validateDiagnosticOptions } from "./discovery-diagnostics.mjs";
import { contentRoleErrors, contentRoleReview } from "./content-pipeline.mjs";

const ticketTtlMs = 30000;
const episodeTtlMs = 120000;
const maxSteps = 8;
const maxMacroActions = 12;
const maxActions = maxSteps * maxMacroActions;
const maxReplays = 2;
const gate = (message, failureClass) => Object.assign(new Error(message), { failureClass });
const supportedRoutes = new Set(["VirtualDevice", "InputAction", "PhysicalDevice"]);
const readOnlyProbes = new Set(["debugStateJson", "textValue", "objectActive", "objectExists", "componentExists", "activeScene", "editorLogErrors"]);
const diagnosticGetters = new Set(["GetDebugStateJson", "GetDebugState", "GetInputDebugState"]);
const screenUnavailable = "Unavailable: no trusted render adapter";
const inputStages = ["received", "consumed", "applied"];
const keyPattern = /^[a-z0-9]{1,32}$/i;
const observationModes = new Set(["StateOnly", "ScreenOnly", "Combined"]);
const screenStatus = status => ["Ready", "FindingCandidate", "GoalObserved"].includes(status) ? "Ready" : status;
const screenChoices = episode => episode.spec.options.map((option, index) => ({
  id: `control-${index + 1}`, defaults: option.actions, composition: option.composition ?? null
}));
const publicScreen = ({ requestId, frameId, sha256, width, height, captureKind }) => ({ requestId, frameId, sha256, width, height, captureKind });
const issueKinds = new Set(["Input", "Collision", "Progression", "Rules", "SaveState", "Balance", "Difficulty", "Readability", "GameFeel", "Visual", "Animation", "Other"]);
const observedIdentity = (spec, state) => spec.stateIdentity
  ? spec.stateIdentity.map(name => state[name])
  : state;

export function chooseNovelAction(episode, ticket) {
  const transitions = episode.turns.filter(turn => turn.inputStatus === "Applied"
    && turn.sourceUnchanged && turn.effect && turn.decision);
  const visits = new Map();
  for (const turn of transitions) {
    const after = fingerprint(observedIdentity(episode.spec, turn.effect.after));
    visits.set(after, (visits.get(after) ?? 0) + 1);
  }
  const ranked = ticket.choices.map((choice, index) => {
    const global = transitions.filter(turn => turn.decision.optionId === choice.id);
    const local = global.filter(turn => fingerprint(observedIdentity(episode.spec, turn.effect.before)) === ticket.stateHash);
    const failed = local.filter(turn => turn.effect.observed === false);
    const unchanged = local.filter(turn => fingerprint(observedIdentity(episode.spec, turn.effect.after)) === ticket.stateHash);
    const revisits = local.reduce((count, turn) => count
      + (visits.get(fingerprint(observedIdentity(episode.spec, turn.effect.after))) ?? 0), 0);
    return { id: choice.id, index, failed: failed.length, unchanged: unchanged.length, local: local.length, revisits, global: global.length };
  });
  ranked.sort((a, b) => a.failed - b.failed || a.unchanged - b.unchanged || a.local - b.local
    || a.revisits - b.revisits || a.global - b.global || a.index - b.index);
  return ranked[0]?.id;
}

// The controller chooses among existing policies. It does not infer hidden state or certify a diagnosis.
function chooseAdaptiveAction(episode, ticket, remainingMs) {
  const remainingTurns = maxSteps - episode.turns.length;
  const last = episode.lastTurn;
  const ranking = episode.spec.diagnostic
    ? rankDiagnosticOptions(episode.spec, ticket.choices, episode.turns, ticket.stateHash, "Cautious") : [];
  const goal = [...ranking].sort((a, b) => b.goalContribution - a.goalContribution || a.index - b.index)[0];
  const probe = ranking.find(entry => entry.risk <= 1 && entry.distinguishedPairs > 0
    && entry.attempts === 0 && remainingMs > entry.costMs + 2000);
  const lastSignal = last?.diagnosis?.signal;
  const mismatch = ["Effect", "RuleGuard", "Application", "Consumption"].includes(lastSignal);
  const discriminated = last?.decision?.adaptive?.purpose === "Discriminate" &&
    last.diagnosis?.supportingPredictions.length > 0 && last.diagnosis?.conflictingPredictions.length > 0;
  const recent = episode.turns.slice(-2);
  const stalled = recent.length === 2 && recent.every(turn =>
    turn.diagnosticStateHash === ticket.stateHash &&
    fingerprint(observedIdentity(episode.spec, turn.effect.after)) === ticket.stateHash);
  const decision = { remainingTurns, remainingMs, lastSignal: lastSignal ?? null };
  if (probe && mismatch && !discriminated && remainingTurns > 1)
    return { ...decision, optionId: probe.id, selectedPolicy: "DiagnosticCautious", purpose: "Discriminate",
      reason: "A current mismatch has an untried low-risk probe and budget remains to return to the goal.", probe };
  if (stalled && !discriminated && remainingTurns > 1)
    return { ...decision, optionId: chooseNovelAction(episode, ticket), selectedPolicy: "Novelty", purpose: "Explore",
      reason: "Two recent actions returned to the same observed state." };
  return { ...decision, optionId: goal?.id ?? ticket.choices[0]?.id, selectedPolicy: "LocalPolicy",
    purpose: discriminated ? "ReturnToGoal" : "Progress",
    reason: discriminated ? "The observation distinguished predictions. Continuing the goal leaves replication open."
      : mismatch ? "No affordable untried low-risk probe was selected." : "Continue the authored goal priority." };
}

function validateInputPolicy(value) {
  if (!value || !Array.isArray(value.keys) || !value.keys.length || value.keys.length > 16 || value.keys.some(key => typeof key !== "string" || !keyPattern.test(key) || key !== key.toLowerCase())
    || new Set(value.keys).size !== value.keys.length || !Number.isInteger(value.maxConcurrentKeys) || value.maxConcurrentKeys < 1
    || value.maxConcurrentKeys > Math.min(4, value.keys.length) || !Number.isInteger(value.maxWaitMs) || value.maxWaitMs < 1 || value.maxWaitMs > 1000
    || value.allowWaitOnly !== undefined && typeof value.allowWaitOnly !== "boolean")
    throw new Error("Discovery composition requires game-owned keys, 1–4 simultaneous keys, and a wait budget of 1–1000 ms.");
}

function validateActions(actions, policy) {
  const held = new Set();
  let wait = 0;
  if (!Array.isArray(actions) || !actions.length || actions.length > maxMacroActions) throw new Error(`Discovery options allow 1–${maxMacroActions} actions.`);
  for (const action of actions) {
    if (action?.type === "wait") {
      if (Object.keys(action).length !== 2 || !Number.isInteger(action.ms) || action.ms < 1 || (wait += action.ms) > (policy?.maxWaitMs ?? 1000))
        throw new Error("Discovery macro exceeds its wait budget.");
      continue;
    }
    if (!action || Object.keys(action).length !== 2 || !["keyDown", "keyUp"].includes(action.type) || typeof action.key !== "string" || !keyPattern.test(action.key))
      throw new Error("Discovery uses bounded normal keyboard input and waits.");
    const key = action.key.toLowerCase();
    if (policy && !policy.keys.includes(key)) throw new Error("Discovery macro uses a key outside the offered option.");
    if (action.type === "keyDown" && !held.has(key)) {
      held.add(key);
      if (held.size > (policy?.maxConcurrentKeys ?? 4)) throw new Error("Discovery macro exceeds simultaneous key budget.");
    } else if (action.type === "keyUp" && held.has(key)) held.delete(key);
    else throw new Error("Discovery keyboard transitions must be balanced.");
  }
  if (held.size || !policy?.allowWaitOnly && !actions.some(action => action.type === "keyDown")) throw new Error("Discovery options must press and release their own keys.");
  return actions.map(action => action.type === "wait" ? action : { ...action, key: action.key.toLowerCase() });
}

function validateSpec(spec) {
  const errors = validateGoalPlaytestSpec(spec);
  if (errors.length) throw new Error(errors.join("; "));
  if (spec.mode !== "Exploratory" || spec.setup?.length || spec.options.length > 16 || spec.observations.length > 24)
    throw new Error("Discovery requires Exploratory mode, no setup, at most 16 options and 24 observations.");
  if (spec.observations.some(({ probe }) => !readOnlyProbes.has(probe?.type)
    || probe.type === "debugStateJson" && probe.methodName !== undefined && !diagnosticGetters.has(probe.methodName)))
    throw new Error("Discovery observations require supported read-only probes and standard diagnostic getters.");
  const names = new Set(spec.observations.map(({ name }) => name));
  if (spec.stateIdentity !== undefined && (!Array.isArray(spec.stateIdentity) || !spec.stateIdentity.length
    || spec.stateIdentity.some(name => !names.has(name)) || new Set(spec.stateIdentity).size !== spec.stateIdentity.length))
    throw new Error("Discovery state identity must name distinct stable observations.");
  if (spec.coverage !== undefined && (!names.has(spec.coverage.observation) || !Array.isArray(spec.coverage.regions)
    || spec.coverage.regions.length > 32 || spec.coverage.regions.some(region => typeof region !== "string" || !region || region.length > 100)
    || new Set(spec.coverage.regions).size !== spec.coverage.regions.length)) throw new Error("Discovery coverage requires a named observation and bounded unique region labels.");
  validateDiagnosticOptions(spec);
  for (const option of spec.options) {
    if (option.inputEvidence !== undefined && inputStages.some(stage => {
      const predicate = option.inputEvidence?.[stage];
      const observation = spec.observations.find(({ name }) => name === predicate?.observation);
      return observation?.role !== "ProductionInput" || predicate.operator !== "deltaGte"
        || !Number.isSafeInteger(predicate.value) || predicate.value < 1;
    })) throw new Error("Discovery input evidence requires positive deltas for received, consumed and applied production input.");
    if (option.composition !== undefined) validateInputPolicy(option.composition);
    validateActions(option.actions, option.composition);
  }
}

function telemetry(report) {
  return report.trace.filter(event => ["Decision", "Action", "Effect", "ProductFailure", "GoalReached", "Replan", "Error"].includes(event.type));
}

function matched(report) {
  const actions = report.trace.filter(event => event.type === "Action" && event.action.type !== "wait");
  return report.cleanup.status === "Passed" && report.measuredMutations.length === 0 && report.droppedTraceEntries === 0
    && actions.length > 0 && actions.every(action => action.accepted && supportedRoutes.has(action.route));
}

function inputOutcome(report, effect) {
  if (!effect) return report.failureClass === "InputDeliveryFailure" ? "InputDeliveryFailure" : "ObservationUnavailable";
  if (!matched(report)) return "InputOrCleanupUnconfirmed";
  if (!effect.input) return "InputInstrumentationMissing";
  if (!effect.input.received) return "InputDeliveryUnconfirmed";
  if (!effect.input.consumed) return "InputConsumptionUnconfirmed";
  if (!effect.input.applied) return "InputApplicationUnconfirmed";
  return "Applied";
}

function explorationSummary(episode, state) {
  if (episode.observationMode === "ScreenOnly") return { attempts: episode.turns.map((turn, index) => ({
    turn: index + 1, actions: turn.trace.filter(event => event.type === "Action").map(event => event.action)
  })) };
  const attempts = episode.turns.map((turn, index) => ({ turn: index + 1, optionId: turn.decision.optionId,
    actions: turn.trace.filter(event => event.type === "Action").map(event => event.action),
    chooser: turn.decision.chooser, expectedEffectObserved: turn.effect.observed,
    inputStatus: turn.inputStatus, frame: turn.decision.screen?.frameId ?? null,
    ...(episode.observationMode !== "ScreenOnly" ? { state: observedIdentity(episode.spec, turn.effect.after) } : {}) }));
  const observedStates = new Set([state, ...episode.turns.flatMap(({ effect }) => [effect.before, effect.after])].map(item => fingerprint(observedIdentity(episode.spec, item))));
  const coverage = episode.spec.coverage;
  const regions = coverage ? new Set([state, ...episode.turns.flatMap(({ effect }) => [effect.before, effect.after])].map(item => item[coverage.observation])) : null;
  return { attempts, missedEffects: attempts.filter(attempt => !attempt.expectedEffectObserved).length,
    ...(episode.observationMode !== "ScreenOnly" ? { distinctObservedStates: observedStates.size, ...(regions ? {
      visitedRegions: coverage.regions.filter(region => regions.has(region)), unvisitedRegions: coverage.regions.filter(region => !regions.has(region))
    } : {}) } : {}) };
}

async function captureTurnScreen(episode, options, sessionId, now, adapter, context) {
  const { scenePath, cameraPath, width, height, projection, renderPipeline } = episode.autoCapture;
  const { identity, ownership } = context;
  const expected = { scenePath, cameraPath, width, height, projection, renderPipeline, viewport: [0, 0, 1, 1], measurementId: `DISC-${randomUUID()}` };
  const captureStartedAt = new Date(now()).toISOString();
  const render = await adapter.captureVisual(expected, context);
  const captureFinishedAt = new Date(now()).toISOString();
  const { requestId } = await createVisualReview({ projectRoot: options.projectRoot, workspaceRoot: options.workspaceRoot,
    sourceVersion: episode.sourceVersion, frames: [render.image.ref], frameKind: "ActualUnityRender",
    questions: [{ id: "visible", prompt: "Describe the visible game and the result of the previous input, if shown." }],
    criteria: [{ observation: "visible", operator: "changed" }] });
  return { frame: { requestId, frameId: "frame-0" },
    nativeCapture: { identity, ownership: { generation: ownership.generation }, expected, render, sessionId, captureStartedAt, captureFinishedAt } };
}

async function turnScreen(episode, options, sessionId, now, nativeCapture) {
  if (episode.observationMode === "StateOnly" || !episode.observationMode) return screenUnavailable;
  const frame = options.frame;
  if (typeof frame?.requestId !== "string" || typeof frame?.frameId !== "string") throw gate("A visual-frame receipt is required for this observation mode.", "FrameUnavailable");
  let screen;
  try { screen = await readDiscoveryVisualFrame({ projectRoot: options.projectRoot, workspaceRoot: options.workspaceRoot,
    requestId: frame.requestId, frameId: frame.frameId, nativeCapture }); }
  catch (error) { throw gate(error.message, "FrameUnavailable"); }
  const sealedAge = now() - Date.parse(screen.sealedAt);
  const captureAge = screen.capturedAt ? now() - Date.parse(screen.capturedAt) : sealedAge;
  if (screen.sourceVersion !== episode.sourceVersion || screen.sessionId && screen.sessionId !== sessionId || !Number.isFinite(sealedAge)
    || !Number.isFinite(captureAge) || captureAge < 0 || captureAge > ticketTtlMs
    || sealedAge < 0 || sealedAge > ticketTtlMs || screen.originAssurance !== "ExecutionBound" && !episode.allowSealedOnly)
    throw gate("Discovery frame source, capture freshness or Play Mode provenance is incompatible.", "StaleFrame");
  const previous = episode.turns.map(({ decision }) => decision.screen).filter(value => value?.requestId);
  if (previous.some(value => value.requestId === screen.requestId && value.frameId === screen.frameId
    || Number.isInteger(value.unityFrame) && Number.isInteger(screen.unityFrame) && screen.unityFrame <= value.unityFrame))
    throw gate("A later turn requires new frame evidence.", "StaleFrame");
  return { ...screen, observationAlignment: "NotSynchronized", observedSessionId: sessionId,
    limitations: ["The selected world observations and the sealed image were measured separately.",
      ...(screen.captureKind === "OffscreenCameraRender" ? ["Camera render can differ from Game View presentation and HUD."] : [])] };
}

function requiredText(value, description, max = 800) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(`Supply ${description} up to ${max} characters.`);
  return value.trim();
}

async function issueProposal(options, episode) {
  const proposal = options.proposal;
  if (episode.status === "Applying" || !issueKinds.has(proposal?.kind) || !Number.isInteger(proposal.turn) || episode.proposals?.length >= 8)
    throw new Error("Discovery issue needs a valid category, completed turn and remaining proposal budget.");
  const turn = episode.turns[proposal.turn - 1];
  if (!turn || turn.inputStatus !== "Applied" || !turn.sourceUnchanged) throw new Error("Issue proposal requires a current-source turn with observed normal input application.");
  const screenPhase = proposal.screenPhase ?? "BeforeAction";
  const screen = screenPhase === "AfterAction" ? turn.nextObservation?.screen : turn.decision.screen;
  if (!["World", "Screen", "Combined"].includes(proposal.basis)
    || proposal.basis !== "Screen" && episode.observationMode === "ScreenOnly"
    || proposal.basis !== "World" && (!["BeforeAction", "AfterAction"].includes(screenPhase) || !screen?.sha256 || proposal.frameHash !== screen.sha256))
    throw new Error("Issue basis requires evidence visible to the host for the nominated turn.");
  if (proposal.basis !== "World") {
    if (screenPhase === "BeforeAction" && turn.decision.screenUse !== "PngDeliveredAndHashAcknowledged")
      throw new Error("Before-action issue evidence needs a host-acknowledged PNG delivery.");
    if (screenPhase === "AfterAction") await confirmDiscoveryFrameDelivery({
      projectRoot: options.projectRoot, workspaceRoot: options.workspaceRoot, ...screen,
      discoveryToken: turn.nextObservation.token, deliveryToken: proposal.frameDeliveryToken
    });
  }
  return { id: `ISSUE-${randomUUID()}`, status: "ProposedNeedsTriage", proposal: {
    kind: proposal.kind, basis: proposal.basis, turn: proposal.turn, screenPhase: proposal.basis === "World" ? null : screenPhase,
    title: requiredText(proposal.title, "a title", 180),
    observed: requiredText(proposal.observed, "the observed problem"), gameRule: requiredText(proposal.gameRule, "the relevant game rule"),
    expected: requiredText(proposal.expected, "the expected normal result"), reproduction: requiredText(proposal.reproduction, "reproduction conditions"),
    refutation: requiredText(proposal.refutation, "a distinguishing refutation condition"),
    reasoning: requiredText(proposal.reasoning ?? proposal.gameRule, "the reason for the proposal"),
    uncertainty: requiredText(proposal.uncertainty ?? "Unspecified by the host", "the remaining uncertainty")
  }, normalActions: turn.trace.filter(event => event.type === "Action").map(({ action, route }) => ({ action, route })),
  decisionSource: turn.decision.chooser, physicalInputApplication: turn.inputStatus,
  evidence: { screen: proposal.basis === "World" ? null : screen, before: turn.effect.before, after: turn.effect.after },
  independentReviewRequired: true, confirmedDefect: false };
}

function sessionOf(provenance) {
  if (typeof provenance?.sessionId !== "string" || !provenance.sessionId || provenance.playMode !== true)
    throw gate("Discovery needs an already-running Play Mode session with a normal input driver.", "EnvironmentBlocked");
  return provenance.sessionId;
}

async function runTurn(spec, adapter, callback, turns, resolveActions, identity) {
  let provenance, ownership;
  const scoped = context => identity && ownership ? { ...context, identity, ownership } : context;
  const routedAdapter = {
    async begin(value, context) {
      if (identity) ownership = await adapter.acquireOwnership({ ...context, identity, expiresAtMs: Date.now() + 25000 });
      provenance = await adapter.begin(value, scoped(context));
      sessionOf(provenance);
      return provenance;
    },
    async observe(probes, context) {
      const values = await adapter.observe(probes, scoped(context));
      if (JSON.stringify(values).length > 12000) throw gate("Discovery observation exceeds 12000 characters.", "BudgetExceeded");
      return values;
    },
    ...(adapter.legalOptions ? { legalOptions: (...args) => adapter.legalOptions(...args) } : {}),
    async act(action, context) {
      if (action.type === "wait") {
        await delay(action.ms, undefined, { signal: context.signal });
        return { accepted: true, route: "TimedWait", mutatedState: false };
      }
      return adapter.act(action, scoped(context));
    },
    async cleanup(context) {
      const result = await adapter.cleanup(scoped(context));
      if (ownership) await adapter.releaseOwnership({ identity, ownership, signal: context.signal });
      return result;
    }
  };
  return runGoalPlaytest({ ...spec, maxSteps: turns, maxActions, maxDecisionCalls: turns,
    timeoutMs: Math.min(spec.timeoutMs ?? 20000, 20000), effectTimeoutMs: Math.min(spec.effectTimeoutMs ?? 1000, 3000),
    maxReplans: maxSteps, maxTraceEntries: 180, options: spec.options.map(option => ({
      ...option, effectTimeoutMs: Math.min(option.effectTimeoutMs ?? spec.effectTimeoutMs ?? 1000, 3000)
    })) }, routedAdapter,
    { chooseSingleOption: true, inputFailureClass: "InputDeliveryFailure", plannedSteps: turns, resolveActions,
      observeInput: (option, before, after) => {
        if (!option.inputEvidence) return undefined;
        const [received, consumption, application] = inputStages.map(stage => evaluatePlaytestPredicate(option.inputEvidence[stage], before, after));
        return { received, consumed: received && consumption, applied: received && consumption && application };
      },
      choose: ({ state, options }, context) => callback({ state, options, sessionId: sessionOf(provenance), context: scoped(context) }) });
}

export async function discoveryAction(action, options, dependencies) {
  const result = await executeDiscoveryAction(action, options, dependencies);
  if (action !== "discovery-step" || options.observeNext !== true || !["Ready", "FindingCandidate"].includes(result.status)) return result;
  // A completed step is durable even if the following observation or its response fails.
  try {
    const next = await executeDiscoveryAction("discovery-observe",
      { ...options, resumeExploration: true, frame: undefined }, dependencies);
    return { ...result, next };
  } catch {
    return { ...result, next: { episodeId: result.episodeId, status: "ObservationUnavailable" } };
  }
}

async function executeDiscoveryAction(action, options, { snapshot, createAdapter, now = Date.now }) {
  return withSemanticWorkspaceLock(options, async () => {
    const { workspaceRoot, projectId, workspaceInstanceId } = options;
    const newEpisode = action === "discovery-observe" && options.episodeId === undefined;
    const id = newEpisode ? randomUUID() : options.episodeId;
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)) throw new Error("Supply a Discovery episode ID.");
    const file = path.join(workspaceRoot, "playtests", "discovery-" + id + ".json");
    const seal = (episode) => writeArtifact(file, JSON.stringify({ ...episode, recordHash: fingerprint(episode) }, null, 2) + "\n");
    let episode;
    if (!newEpisode) {
      const directory = await realpath(path.dirname(file));
      const physicalFile = await realpath(file);
      if (path.relative(directory, physicalFile) !== path.basename(file))
        throw new Error("Discovery episode path escapes its workspace.");
      const { recordHash, ...record } = JSON.parse(await readFile(physicalFile, "utf8"));
      if (recordHash !== fingerprint(record) || record.schemaVersion !== "1.0.0") throw new Error("Discovery record integrity mismatch.");
      episode = record;
      if (episode.id !== id || episode.projectRoot !== options.projectRoot || episode.projectId !== projectId || episode.workspaceInstanceId !== workspaceInstanceId)
        throw new Error("Discovery episode belongs to a different project or workspace.");
    }
    const unverified = { playerInputVerified: false, releaseEvidencePublished: false, remoteModelCalls: 0 };
    const screenOnly = (newEpisode ? options.observationMode : episode.observationMode) === "ScreenOnly";
    if (action === "discovery-status") return screenOnly ? { episodeId: id, status: screenStatus(episode.status),
      history: explorationSummary(episode) } : { ...episode, ...unverified };
    if (action === "discovery-propose") {
      if ((await snapshot()).sourceVersion !== episode.sourceVersion) throw new Error("Discovery source changed. Reobserve before proposing an issue.");
      const issue = await issueProposal(options, episode);
      const kind = issue.proposal.kind;
      const visual = ["Visual", "Readability", "Animation"].includes(kind);
      const role = options.proposal.contentRole;
      if (role !== undefined && (!visual || !issue.evidence.screen || contentRoleErrors(role).length))
        throw new Error("Content roles require a visual issue, acknowledged frame and complete role contract.");
      const problemType = ({
        Visual: "visual-hierarchy", Readability: "visual-hierarchy", Animation: "feedback-timing",
        GameFeel: "feedback-timing", Progression: "mechanism-bottleneck", Balance: "strategy-balance",
        Rules: "state-transition", Input: "input-effect", Collision: "input-effect"
      })[kind];
      const observedCapabilities = ["normal-input", ...(issue.evidence.screen ? ["frame-capture"] : []),
        ...(screenOnly || !issue.evidence.after ? [] : ["state-witness"])];
      const task = { owner: "Input", risk: "low", dependency: "low", impact: "unknown", uncertainty: "high",
        observedProblems: true, requiresInput: ["Input", "Collision", "GameFeel"].includes(kind),
        changesRules: ["Rules", "SaveState", "Balance", "Difficulty", "Progression"].includes(kind),
        changesFeedback: visual || kind === "GameFeel", productionStage: visual ? "content" : kind === "GameFeel" ? "validation" : "implementation",
        problemType, observedCapabilities, observationMode: episode.observationMode, strategyComparison: true };
      const routing = routeSpecialistTask({ task });
      const guidance = await selectProductionGuidance({ projectRoot: options.projectRoot, task,
        query: [kind, visual ? "art direction asset production" : "", issue.proposal.title, issue.proposal.observed, issue.proposal.gameRule].join(" ") });
      const followUp = { routing, guidance: guidance.selected.map(({ ref, reason, sourceHash }) => ({ ref, reason, sourceHash })),
        ...(problemType ? { contextTask: task, evidenceGaps: guidance.omitted.filter(entry => entry.reason.startsWith("Confirm applicability:")) } : {}),
        ...(role ? { gameplayContent: { ...contentRoleReview(role), baselineFrameHash: issue.evidence.screen.sha256,
          alternatives: ["Asset changes", "Camera, light or UI changes", "Rules or signal timing changes"] } } : {}),
        nextActions: visual ? ["visual-observe", "content-candidates", "improvement-update"]
          : kind === "GameFeel" ? ["context-plan", "content-role-compare", "improvement-update"]
            : kind === "Progression" || kind === "Balance" ? ["context-plan", "design-mechanism-review", "improvement-update"] : ["improvement-update"] };
      const receipt = { ...issue, projectRoot: options.projectRoot, sourceVersion: episode.sourceVersion,
        requirementIds: episode.requirementIds, episodeId: id, followUp, ...unverified };
      const artifactName = `playtests/discovery-${id}-${issue.id}.json`;
      const evidenceRef = `workspace:${artifactName}`;
      await writeImmutableArtifact(path.join(workspaceRoot, artifactName), JSON.stringify(receipt, null, 2) + "\n");
      (episode.proposals ??= []).push({ id: issue.id, turn: issue.proposal.turn, evidenceRef });
      await seal(episode);
      if (screenOnly) return { id: issue.id, status: issue.status, evidenceRef };
      return { ...receipt, evidenceRef, improvementObservation: {
        sourceVersion: receipt.sourceVersion, producer: "AInvil Discovery", summary: "Observations supporting a proposed issue pending independent triage",
        facts: ["normalActions", "evidence.screen", "evidence.before", "evidence.after"].map(field => ({ name: field, evidenceRef, path: field }))
      } };
    }
    if (action === "discovery-diagnosis-plan") {
      if (screenOnly) throw new Error("ScreenOnly evaluator evidence cannot enter the acting context.");
      if (episode.sourceVersion !== (await snapshot()).sourceVersion) throw new Error("Discovery source no longer matches.");
      const index = options.turn ?? episode.turns.length;
      if (!Number.isInteger(index) || index < 1 || index > episode.turns.length) throw new Error("A recorded turn is required.");
      const plan = draftDiagnosticHypotheses(episode.spec, episode.turns[index - 1], options.additionalHypotheses);
      return { ...plan, turn: index, episodeId: id, sourceVersion: episode.sourceVersion, ...unverified };
    }
    if (action === "discovery-regression-draft") {
      if (screenOnly) throw new Error("ScreenOnly evaluator evidence is maintained in the episode record.");
      if (!episode.finding || !episode.replays.some(replay => replay.reproduced)) throw new Error("A fresh-session reproduction is required.");
      const receipt = {
        kind: "AcceptanceScenarioDraft", track: "PlayerInput", status: "NeedsAuthoringAndIndependentValidation",
        projectRoot: options.projectRoot, sourceVersion: episode.sourceVersion, episodeId: id, scenarioId: episode.spec.scenarioId + "-discovery-regression",
        requirementIds: episode.spec.requirementIds, acceptanceIds: episode.spec.acceptanceIds, observations: episode.spec.observations,
        steps: episode.turns.slice(0, episode.finding.step).map(turn => ({ optionId: turn.decision.optionId,
          actions: turn.trace.filter(event => event.type === "Action").map(event => event.action),
          expectedEffects: episode.spec.options.find(option => option.id === turn.decision.optionId).effects,
          observedBefore: turn.effect.before, observedAfter: turn.effect.after, consumption: [] })),
        finding: episode.finding, reproduction: episode.replays.map(replay => replay.reproduced),
        independentReproductionTargetMet: episode.finding.reproduced >= maxReplays, screen: screenUnavailable,
        nextAction: "Author a PlayerInput PlaytestSpec using independent production consumption and intended gameplay effect predicates. Review timed sequences before admission.",
        ...unverified
      };
      const artifactName = `playtests/discovery-${id}-regression-${fingerprint(receipt)}.json`;
      const evidenceRef = `workspace:${artifactName}`;
      await writeImmutableArtifact(path.join(workspaceRoot, artifactName), JSON.stringify(receipt, null, 2) + "\n");
      return { ...receipt, evidenceRef, improvementObservation: {
        sourceVersion: receipt.sourceVersion, producer: "AInvil Discovery", summary: "Observed effect mismatch during a normal input replay",
        facts: [{ name: "Fresh-session reproductions", evidenceRef, path: "finding.reproduced" }]
      } };
    }
    if (options.executeValidation !== true) return { status: "AwaitingValidation", applied: false, ...unverified };
    validateSpec(newEpisode ? options.spec : episode.spec);
    const before = await snapshot();
    if (newEpisode) {
      const validationOptions = options.validationOptions || {};
      const inputDriver = validationOptions.inputDriver;
      const observationMode = options.observationMode ?? "StateOnly";
      if (!observationModes.has(observationMode)) throw new Error("Discovery observation mode must be StateOnly, ScreenOnly or Combined.");
      const autoCapture = options.autoCapture ?? null;
      if (autoCapture && (observationMode === "StateOnly" || options.frame || !autoCapture.backendInstanceId || !autoCapture.backendId
        || !autoCapture.scenePath || !autoCapture.cameraPath
        || ![autoCapture.width, autoCapture.height].every(value => Number.isInteger(value) && value >= 32 && value <= 1920)
        || !["Orthographic", "Perspective"].includes(autoCapture.projection)))
        throw new Error("Automatic Discovery capture requires a visual mode and a bounded Unity camera and backend contract.");
      if (screenOnly && (options.spec.failurePredicates?.length || options.spec.options.some(option => option.when?.length)))
        throw new Error("ScreenOnly requires a static player control set without internal-state conditions.");
      const backend = autoCapture ?? validationOptions.backendOwnership;
      if (backend && (typeof backend.backendId !== "string" || typeof backend.backendInstanceId !== "string"
        || !backend.backendId || !backend.backendInstanceId)) throw new Error("Supply the selected Unity backend identities.");
      const url = new URL(validationOptions.unityUrl ?? process.env.UNITY_BRIDGE_URL ?? "http://127.0.0.1:17777/rpc");
      if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/rpc" || url.username || url.password || url.search || url.hash)
        throw new Error("Discovery requires a local Unity RPC endpoint.");
      episode = { schemaVersion: "1.0.0", id, projectRoot: options.projectRoot, projectId, workspaceInstanceId,
        requirementIds: options.spec.requirementIds, spec: options.spec,
        driver: typeof inputDriver?.targetPath === "string" ? { targetPath: inputDriver.targetPath } : null,
        unityUrl: url.href, sourceVersion: before.sourceVersion, startedAt: now(), status: "Ready",
        observationMode, allowSealedOnly: options.allowSealedOnly === true,
        autoCapture, captureAttempts: 0, backend: backend ? { backendId: backend.backendId, backendInstanceId: backend.backendInstanceId } : null,
        ticket: null, turns: [], replays: [], finding: null, proposals: [] };
    }
    if (before.sourceVersion !== episode.sourceVersion) throw new Error("Discovery source changed. Start a new episode.");
    if (!newEpisode && action !== "discovery-replay" && now() - episode.startedAt > episodeTtlMs) throw new Error("Discovery episode expired.");
    if (episode.status === "Applying") throw new Error("Earlier Discovery input has unconfirmed effects. Inspect and reset before creating a new episode.");
    const adapter = createAdapter({ unityUrl: episode.unityUrl, inputDriver: episode.driver, enterPlayMode: false, exitPlayMode: false, sourceVersion: before.sourceVersion,
      workspaceRoot, backendOwnership: episode.backend });
    const identity = episode.backend ? { ...episode.backend, runId: id, stageId: action, attemptId: `ATTEMPT-${randomUUID()}`,
      projectPath: options.projectRoot, projectId, workspaceInstanceId, sourceVersion: before.sourceVersion } : undefined;
    const turnSpec = screenOnly ? { ...episode.spec, goal: [{ observation: episode.spec.observations[0].name, operator: "changed" }] } : episode.spec;
    const loadOptions = (choices) => {
      const selected = choices.filter(choice => episode.turns.filter(turn => turn.decision?.optionId === choice.id).length <
        (episode.spec.options.find(option => option.id === choice.id)?.maxAttempts ?? 3));
      if (!selected.length) throw gate("Discovery option attempt budget exhausted.", "BudgetExceeded");
      return selected.map(choice => {
        const authored = episode.spec.options.find(option => option.id === choice.id);
        return { id: choice.id, label: choice.label, composition: authored.composition ?? null, defaults: authored.actions,
          ...(episode.observationMode !== "ScreenOnly" ? { effects: choice.effects } : {}) };
      });
    };
    if (action === "discovery-observe") {
      const continuing = episode.status === "FindingCandidate" && (screenOnly || options.resumeExploration === true)
        || screenOnly && episode.status === "GoalObserved";
      if (!continuing && !["Ready", "AwaitingHostChoice"].includes(episode.status)) throw new Error("Discovery episode is terminal; explicitly resume exploration after a finding.");
      if (episode.turns.length >= maxSteps) throw new Error("Discovery turn budget exhausted.");
      if (episode.autoCapture && options.frame) throw new Error("This episode automatically captures the current Unity frame.");
      let packet;
      const result = await runTurn(turnSpec, adapter, async ({ state, options: choices, sessionId, context }) => {
        if (episode.sessionId && sessionId !== episode.sessionId) throw gate("Play Mode session changed.", "StaleObservation");
        const worldObservedAt = now();
        let auto;
        if (episode.autoCapture) {
          if (episode.captureAttempts >= maxSteps) throw gate("Discovery capture budget exhausted.", "BudgetExceeded");
          episode.captureAttempts++;
          await seal(episode);
          try { auto = await captureTurnScreen(episode, options, sessionId, now, adapter, context); }
          catch (error) { throw gate(error.message, "NativeCaptureFailed"); }
        }
        const screen = await turnScreen(episode, auto ? { ...options, frame: auto.frame } : options, sessionId, now, auto?.nativeCapture);
        if (auto) Object.assign(screen, { frameSupply: "Automatic", worldObservedAt: new Date(worldObservedAt).toISOString(),
          captureOffsetMs: [Date.parse(auto.nativeCapture.captureStartedAt) - worldObservedAt, Date.parse(auto.nativeCapture.captureFinishedAt) - worldObservedAt] });
        const offered = screenOnly ? screenChoices(episode).filter((_, index) =>
          episode.turns.filter(turn => turn.decision.optionId === episode.spec.options[index].id).length < (episode.spec.options[index].maxAttempts ?? 3))
          : loadOptions(choices);
        if (!offered.length) throw gate("Discovery option attempt budget exhausted.", "BudgetExceeded");
        packet = { token: randomUUID(), createdAt: now(), stateHash: fingerprint(observedIdentity(episode.spec, state)), choices: offered, sessionId,
          step: episode.turns.length + 1, maxSteps, screen, observationMode: episode.observationMode ?? "StateOnly", history: explorationSummary(episode, state),
          ...(auto ? { nativeCapture: auto.nativeCapture } : {}),
          ...(episode.observationMode !== "ScreenOnly" ? { state, goal: episode.spec.goal } : {}) };
        throw gate("The host must choose an offered option.", "AwaitingHostChoice");
      }, 1, undefined, identity);
      const after = await snapshot();
      const ready = result.failureClass === "AwaitingHostChoice" && packet && after.sourceVersion === episode.sourceVersion
        && result.cleanup.status === "Passed";
      episode.ticket = ready ? packet : null;
      if (ready && !episode.sessionId) { episode.sessionId = packet.sessionId; episode.initialStateHash = packet.stateHash; }
      const retryableFrame = ["FrameUnavailable", "StaleFrame"].includes(result.failureClass) && after.sourceVersion === episode.sourceVersion
        && result.cleanup.status === "Passed";
      episode.status = ready ? "AwaitingHostChoice" : retryableFrame ? "Ready" : "Stopped";
      episode.lastObservation = { outcome: result.outcome, failureClass: result.failureClass, failureReason: result.failureReason ?? null,
        trace: telemetry(result), cleanup: result.cleanup, sourceUnchanged: after.sourceVersion === episode.sourceVersion };
      if (result.goalReached && after.sourceVersion === episode.sourceVersion && result.cleanup.status === "Passed") episode.status = "GoalObserved";
      const previousTurn = episode.turns.at(-1);
      if (ready && previousTurn && typeof packet.screen === "object" && !previousTurn.nextObservation)
        previousTurn.nextObservation = { screen: packet.screen, stateHash: packet.stateHash, token: packet.token };
      await seal(episode);
      const { nativeCapture: _capture, ...publicTicket } = episode.ticket || {};
      const ticket = !ready ? null : screenOnly ? { token: packet.token, step: packet.step, maxSteps, choices: packet.choices,
        history: packet.history, screen: publicScreen(packet.screen), observationMode: "ScreenOnly" } : publicTicket;
      const frameDelivery = ready && episode.autoCapture ? await readVisualFrame({ ...options, ...packet.screen, discoveryToken: packet.token }) : undefined;
      return { episodeId: id, status: screenOnly ? screenStatus(episode.status) : episode.status, ticket, frameDelivery,
        observation: screenOnly ? (ready ? undefined : { failureClass: "ObservationUnavailable" }) : episode.lastObservation,
        nextAction: frameDelivery ? "Inspect the supplied PNG and send discovery-step with the offered option, frame hash and delivery token." : ready ? typeof episode.ticket.screen === "object"
          ? "Call visual-frame with discoveryToken set to the current ticket token. Submit frameHash and the returned deliveryToken as frameDeliveryToken with discovery-step."
          : "Choose one offered option and send discovery-step with episodeId, token and optionId." : null, ...unverified };
    }
    if (action === "discovery-step") {
      const ticket = episode.ticket;
      if (episode.status !== "AwaitingHostChoice" || !ticket || ticket.token !== options.token || now() - ticket.createdAt > ticketTtlMs)
        throw new Error("Discovery ticket is missing, stale or consumed.");
      const policy = options.policy ?? "HostSelection";
      if (!["HostSelection", "LocalPolicy", "Novelty", "Diagnostic", "DiagnosticCautious", "Adaptive", "Fallback"].includes(policy)) throw new Error("Unknown Discovery selection policy.");
      if (["Novelty", "Diagnostic", "DiagnosticCautious", "Adaptive"].includes(policy) && episode.observationMode !== "StateOnly")
        throw new Error(`${policy} policy requires a StateOnly discovery episode.`);
      if (policy === "Fallback" && !["HostUnavailable", "HostTimeout", "HostInvalidChoice"].includes(options.fallbackReason))
        throw new Error("Fallback needs an explicit host limitation.");
      const ranked = ["Diagnostic", "DiagnosticCautious"].includes(policy)
        ? rankDiagnosticOptions(episode.spec, ticket.choices, episode.turns, ticket.stateHash, policy === "DiagnosticCautious" ? "Cautious" : "Standard") : null;
      if (ranked && options.stopWhenNoDiagnosticValue === true && !ranked.some(option => option.distinguishedPairs || option.goalContribution)) {
        episode.ticket = null;
        episode.status = "Stopped";
        const atState = episode.turns.filter(turn => turn.diagnosticStateHash === ticket.stateHash);
        episode.diagnosticSummary = summarizeDiagnosticHypotheses(episode.spec.diagnostic.hypotheses, atState);
        await seal(episode);
        return { episodeId: id, status: episode.status, diagnosticSummary: episode.diagnosticSummary,
          nextAction: "Obtain a new distinguishing observation or reproduce the current evidence independently.", ...unverified };
      }
      const adaptive = policy === "Adaptive" ? chooseAdaptiveAction(episode, ticket, episodeTtlMs - (now() - episode.startedAt)) : null;
      const publicId = policy === "HostSelection" ? options.optionId
        : policy === "Novelty" ? chooseNovelAction(episode, ticket) : adaptive ? adaptive.optionId : ranked ? ranked[0]?.id : ticket.choices[0]?.id;
      if (!ticket.choices.some(choice => choice.id === publicId)) throw new Error("Option was not offered by this Discovery ticket.");
      const optionId = screenOnly ? episode.spec.options[screenChoices(episode).findIndex(choice => choice.id === publicId)].id : publicId;
      const chosen = episode.spec.options.find(option => option.id === optionId);
      if (options.actions !== undefined && (policy !== "HostSelection" || !chosen.composition)) throw new Error("This offered option does not allow host input composition.");
      const actions = options.actions === undefined ? chosen.actions : validateActions(options.actions, chosen.composition);
      if (ticket.screen?.sha256) {
        const checked = await turnScreen(episode, { ...options, frame: ticket.screen }, ticket.sessionId, now, ticket.nativeCapture);
        if (checked.sha256 !== ticket.screen.sha256 || policy === "HostSelection" && options.frameHash !== checked.sha256)
          throw new Error("Host selection requires the active visual-frame hash.");
        if (policy === "HostSelection") await confirmDiscoveryFrameDelivery({ projectRoot: options.projectRoot, workspaceRoot: options.workspaceRoot,
          ...checked, discoveryToken: ticket.token, deliveryToken: options.frameDeliveryToken });
      }
      if (episode.turns.length >= maxSteps) throw new Error("Discovery turn budget exhausted.");
      episode.ticket = null; episode.status = "Applying";
      await seal(episode);
      const report = await runTurn(episode.spec, adapter, ({ state, options: available, sessionId }) => {
        if (sessionId !== ticket.sessionId || fingerprint(observedIdentity(episode.spec, state)) !== ticket.stateHash || !available.some(option => option.id === optionId))
          throw gate("Current session, observation or legal options changed.", "StaleObservation");
        return optionId;
      }, 1, () => actions, identity);
      const trace = telemetry(report);
      const decision = trace.find(event => event.type === "Decision");
      if (decision) {
        decision.chooser = policy;
        if (adaptive) decision.adaptive = adaptive;
        if (ranked) decision.diagnosticRanking = ranked;
        if (policy === "HostSelection") decision.modelProvenance = "UnattestedHostSubmission";
        if (policy === "Fallback") decision.fallbackReason = options.fallbackReason;
        if (ticket.screen?.sha256) {
          decision.screen = ticket.screen;
          decision.screenUse = policy === "HostSelection" ? "PngDeliveredAndHashAcknowledged" : "NoHostScreenAcknowledgement";
        }
      }
      const effect = trace.find(event => event.type === "Effect");
      const current = (await snapshot()).sourceVersion === episode.sourceVersion;
      const waitOnly = !actions.some(action => action.type === "keyDown");
      const inputStatus = waitOnly && effect && report.cleanup.status === "Passed" && !report.measuredMutations.length ? "TimedWaitObserved" : inputOutcome(report, effect);
      const qualified = current && inputStatus === "Applied";
      const evidence = { decision, effect, trace, inputStatus, cleanup: report.cleanup, sourceUnchanged: current,
        failureClass: !current ? "SourceDrift" : report.failureClass,
        failureReason: !current ? "Project sources changed during the turn." : report.failureReason ?? null,
        observations: { screen: typeof ticket.screen === "object" ? ticket.screen : screenUnavailable,
          screenPhase: "BeforeAction", nextScreenPending: typeof ticket.screen === "object", world: effect?.after ?? null } };
      evidence.diagnosis = diagnoseDiscoveryTurn(evidence, chosen);
      if (!screenOnly) {
        evidence.diagnosticStateHash = ticket.stateHash;
        evidence.diagnosticSessionId = ticket.sessionId;
        evidence.defaultActionHash = actions === chosen.actions ? fingerprint(actions) : null;
      }
      if (effect && decision) episode.turns.push(evidence);
      if (ranked) evidence.diagnosticSummary = summarizeDiagnosticHypotheses(episode.spec.diagnostic.hypotheses,
        episode.turns.filter(turn => turn.diagnosticStateHash === ticket.stateHash));
      if (!episode.finding && qualified && effect.observed === false) episode.finding = { status: "Candidate", classification: "NeedsGameEnvironmentOrInstrumentationTriage", step: episode.turns.length,
        optionId, expected: episode.spec.options.find(option => option.id === optionId).effects, before: effect.before, observed: effect.after, replays: 0, reproduced: 0 };
      const screenActionCompleted = screenOnly && current && effect && matched(report);
      const guardObserved = Boolean(ranked || adaptive) && evidence.diagnosis.signal === "RuleGuard";
      const adaptiveProbeCandidate = adaptive && current && effect && decision && report.cleanup.status === "Passed"
        && ["Consumption", "Application"].includes(evidence.diagnosis.signal);
      episode.status = qualified && effect.observed === false && !guardObserved ? "FindingCandidate" : !qualified && !screenActionCompleted && !guardObserved && !(current && inputStatus === "TimedWaitObserved") ? "Stopped"
        : report.goalReached ? "GoalObserved" : episode.turns.length === maxSteps ? "BudgetExhausted" : "Ready";
      if (episode.status === "Stopped" && adaptiveProbeCandidate && episode.turns.length + 1 < maxSteps) episode.status = "Ready";
      episode.lastTurn = evidence;
      await seal(episode);
      if (screenOnly) return { episodeId: id, status: screenStatus(episode.status),
        decision: decision ? { optionId: publicId, chooser: decision.chooser } : null, ...unverified };
      return { episodeId: id, status: episode.status, ...evidence, finding: episode.finding, ...unverified };
    }
    if (action === "discovery-replay") {
      if (screenOnly) throw new Error("ScreenOnly evaluator evidence is maintained in the episode record.");
      if (!episode.finding || episode.replays.length >= maxReplays) throw new Error("No replayable discovery candidate or replay budget exhausted.");
      const traceable = episode.turns.slice(0, episode.finding.step).map(turn => ({ optionId: turn.decision.optionId,
        before: turn.effect.before, observed: turn.effect.observed, after: turn.effect.after,
        actions: turn.trace.filter(event => event.type === "Action").map(event => event.action), inputStatus: turn.inputStatus }));
      let index = 0, replaySession = null;
      episode.status = "Applying"; await seal(episode);
      const report = await runTurn(episode.spec, adapter, ({ state, options: offered, sessionId }) => {
        if (sessionId === episode.sessionId || episode.replays.some(item => item.sessionId === sessionId))
          throw gate("Replay requires a fresh Play Mode session restored to the original start.", "StaleObservation");
        const expected = traceable[index++];
        const authored = episode.spec.options.find(option => option.id === expected?.optionId);
        if (!expected || fingerprint(observedIdentity(episode.spec, state)) !== fingerprint(observedIdentity(episode.spec, expected.before))
          || !offered.some(option => option.id === expected.optionId) || !authored.composition && fingerprint(authored.actions) !== fingerprint(expected.actions))
          throw gate("Replay does not match the recorded world or legal options.", "StaleObservation");
        validateActions(expected.actions, authored.composition);
        replaySession = sessionId;
        return expected.optionId;
      }, traceable.length, () => traceable[index - 1].actions, identity);
      const trace = telemetry(report);
      trace.filter(event => event.type === "Decision").forEach(event => { event.chooser = "RecordedReplay"; });
      const effects = trace.filter(event => event.type === "Effect");
      const current = (await snapshot()).sourceVersion === episode.sourceVersion;
      const reproduced = current && report.outcome === "SequenceCompleted" && matched(report) && effects.length === traceable.length &&
        effects.every((effect, i) => (effect.input?.applied || traceable[i].inputStatus === "TimedWaitObserved") && effect.observed === traceable[i].observed
          && fingerprint(observedIdentity(episode.spec, effect.after)) === fingerprint(observedIdentity(episode.spec, traceable[i].after)));
      const replay = { sessionId: replaySession, reproduced, runnerOutcome: report.outcome, sourceUnchanged: current, trace, cleanup: report.cleanup,
        failureClass: report.failureClass, failureReason: report.failureReason ?? null };
      episode.replays.push(replay); episode.finding.replays = episode.replays.length;
      episode.finding.reproduced = episode.replays.filter(item => item.reproduced).length;
      if (reproduced) episode.finding.status = episode.finding.reproduced >= maxReplays ? "ReproducedNeedsTriage" : "ProvisionalReproduction";
      episode.status = "FindingCandidate"; await seal(episode);
      return { episodeId: id, outcome: reproduced ? "Reproduced" : "Inconclusive", replay, finding: episode.finding, ...unverified };
    }
    throw new Error("Unknown Discovery action.");
  }, "discovery");
}
