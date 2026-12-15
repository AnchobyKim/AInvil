import { evaluatePlaytestPredicate } from "./playtest-harness.mjs";
import { executionFingerprint } from "./execution-contract.mjs";

const signals = new Set(["Route", "Consumption", "RuleGuard", "Application", "Effect", "Observed",
  "Observation", "Environment", "Invalidated"]);
const idPattern = /^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/;

export function validateDiagnosticOptions(spec) {
  const hypotheses = spec.diagnostic?.hypotheses;
  if (spec.diagnostic === undefined) {
    if (spec.options.some(option => option.diagnostic !== undefined)) throw new Error("Declare diagnostic hypotheses first.");
    return;
  }
  if (!Array.isArray(hypotheses) || hypotheses.length < 2 || hypotheses.length > 8
    || hypotheses.some(id => typeof id !== "string" || !idPattern.test(id)) || new Set(hypotheses).size !== hypotheses.length)
    throw new Error("Diagnostic discovery needs 2–8 uniquely named competing hypotheses.");
  const observations = new Map(spec.observations.map(probe => [probe.name, probe]));
  for (const option of spec.options) {
    const experiment = option.diagnostic;
    if (!experiment) continue;
    if (!Number.isInteger(experiment.risk) || experiment.risk < 0 || experiment.risk > 3
      || experiment.goalContribution !== undefined && (!Number.isInteger(experiment.goalContribution) || experiment.goalContribution < 0 || experiment.goalContribution > 2)
      || !experiment.predictions || typeof experiment.predictions !== "object" || Array.isArray(experiment.predictions)
      || Object.entries(experiment.predictions).some(([id, signal]) => !hypotheses.includes(id) || !signals.has(signal)))
      throw new Error("A diagnostic option requires bounded risk and predictions keyed by declared hypotheses.");
    const guard = experiment.ruleGuard;
    if (guard !== undefined && (observations.get(guard?.observation)?.role !== "Gameplay"
      || guard.operator !== "equals" || typeof guard.value !== "boolean"))
      throw new Error("A rule guard needs an explicit boolean equality on a gameplay observation.");
  }
}

export function diagnoseDiscoveryTurn(turn, option) {
  let signal;
  if (!turn.sourceUnchanged) signal = "Invalidated";
  else if (turn.cleanup?.status !== "Passed" ||
    ["EnvironmentBlocked", "StaleObservation"].includes(turn.failureClass)) signal = "Environment";
  else if (turn.inputStatus === "InputDeliveryUnconfirmed" || turn.inputStatus === "InputDeliveryFailure") signal = "Route";
  else if (turn.inputStatus === "InputConsumptionUnconfirmed") signal = "Consumption";
  else if (turn.effect?.input?.consumed && option?.diagnostic?.ruleGuard &&
    evaluatePlaytestPredicate(option.diagnostic.ruleGuard, turn.effect.before, turn.effect.after)) signal = "RuleGuard";
  else if (turn.inputStatus === "InputApplicationUnconfirmed") signal = "Application";
  else if (turn.inputStatus === "Applied" && turn.effect?.observed === false) signal = "Effect";
  else if (turn.inputStatus === "Applied" && turn.effect?.observed === true) signal = "Observed";
  else signal = "Observation";

  const prediction = option?.diagnostic?.predictions || {};
  const informative = !["Invalidated", "Environment", "Observation"].includes(signal);
  return { signal, supportingPredictions: informative ? Object.keys(prediction).filter(id => prediction[id] === signal) : [],
    conflictingPredictions: informative ? Object.keys(prediction).filter(id => prediction[id] !== signal) : [],
    defectVerified: false,
    nextEvidence: ({
      Invalidated: "Resample the current project and obtain a fresh decision ticket.",
      Environment: "Check Play Mode, device update and cleanup before attributing a gameplay defect.",
      Route: "Compare device queue and update witnesses with an independently observable canary.",
      Consumption: "Observe the active binding, focus and action map with a known legal action.",
      RuleGuard: "Repeat with the same input after clearing the declared gameplay restriction.",
      Application: "Use a known legal state and read the gameplay acceptance or rejection witness.",
      Effect: "Repeat in a fresh session with an independent outcome probe.",
      Observed: "Compare the observed effect with the outstanding predictions and control.",
      Observation: "Obtain a current observation or add an attributable measurement before drawing a conclusion."
    })[signal] };
}

export function summarizeDiagnosticHypotheses(hypotheses, turns) {
  return hypotheses.map(id => {
    const sessions = field => new Set(turns.filter(turn => turn.sourceUnchanged && turn.cleanup?.status === "Passed"
      && turn.diagnosis?.[field]?.includes(id)).map(turn => turn.diagnosticSessionId || "unknown-session"));
    const support = sessions("supportingPredictions").size;
    const conflict = sessions("conflictingPredictions").size;
    const status = support && conflict ? "ConflictingEvidence" : support >= 2 ? "Supported" : conflict >= 2 ? "Refuted"
      : support || conflict ? "NeedsReplication" : turns.some(turn => turn.diagnosis?.signal === "Observation") ? "InsufficientObservation" : "Undetermined";
    return { id, status, support, conflict };
  });
}

export function draftDiagnosticHypotheses(spec, turn, additional = []) {
  const option = spec.options.find(option => option.id === turn.decision?.optionId);
  if (!option || !turn.sourceUnchanged || !turn.diagnosis || !turn.effect)
    throw new Error("Choose a source-current turn with a recorded observation and action.");
  if (turn.diagnosis.signal === "Observed" && turn.effect.observed !== false && !turn.diagnosis.conflictingPredictions?.length)
    throw new Error("This turn does not contain a failed or contradictory observation.");
  const probes = new Set(spec.observations.map(entry => entry.name));
  const built = [
    ["Delivery", "Route", "The action never reached the gameplay input entry.", "Verify arrival on a known legal control before changing gameplay.", Boolean(option.inputEvidence)],
    ["Consumption", "Consumption", "The action arrived but simulation did not consume it.", "Observe arrival and consumption separately on the same clock.", Boolean(option.inputEvidence)],
    ["Guard", "RuleGuard", "A normal state precondition rejected the action.", "Compare legal and denied states with the same action.", Boolean(option.diagnostic?.ruleGuard)],
    ["Transition", "Application", "The eligible action was consumed without a state application.", "Observe the owner of the next state and the application witness.", Boolean(option.inputEvidence)],
    ["Effect", "Effect", "The action applied but the expected effect was absent.", "Repeat from a fresh matching state and use a second effect witness.", Boolean(option.effects?.length)],
    ["Measurement", "Observation", "The observation does not establish the required effect.", "Use a fresh frame or an independently attributable state witness.", true],
    ["Environment", "Environment", "The Editor or input session was unstable.", "Reestablish current session and successful cleanup before comparing.", true],
    ...(turn.diagnosis.signal === "Observed" ? [["Control", "Observed", "The control works under the observed conditions.",
      "Repeat at the suspected failure boundary using the same action.", true]] : [])
  ].map(([id, expectedSignal, claim, verification, observable]) => ({
    id, claim, optionId: option.id, expectedSignal, refutedBy: expectedSignal === "Observed" ? "Effect" : "Observed", observable, verification
  }));
  if (!Array.isArray(additional) || additional.length > 6) throw new Error("Supply at most six game-specific hypotheses.");
  const existing = new Set(built.map(entry => entry.id));
  for (const entry of additional) {
    if (typeof entry?.id !== "string" || !idPattern.test(entry.id) || existing.has(entry.id)
      || typeof entry.claim !== "string" || !entry.claim.trim() || entry.claim.length > 500
      || typeof entry.verification !== "string" || !entry.verification.trim() || entry.verification.length > 500
      || !spec.options.some(item => item.id === entry.optionId) || !probes.has(entry.observation)
      || !signals.has(entry.expectedSignal) || !signals.has(entry.refutedBy) || entry.expectedSignal === entry.refutedBy)
      throw new Error("A game hypothesis needs a distinct prediction/refutation, owned option and declared witness.");
    existing.add(entry.id);
    const { id, claim, verification, optionId, observation, expectedSignal, refutedBy } = entry;
    built.push({ id, claim, verification, optionId, observation, expectedSignal, refutedBy, observable: true });
  }
  return { status: "NeedsExperiment", observedSignal: turn.diagnosis.signal, optionId: option.id,
    contradictedPredictions: turn.diagnosis.conflictingPredictions || [],
    candidates: built.sort((a, b) => Number(b.expectedSignal === turn.diagnosis.signal) - Number(a.expectedSignal === turn.diagnosis.signal)
      || Number(b.observable) - Number(a.observable)),
    permissions: "AdviceOnly", independentlyVerified: false };
}

export function rankDiagnosticOptions(spec, choices, priorTurns, stateHash, profile = "Standard") {
  const hypotheses = spec.diagnostic?.hypotheses;
  if (!hypotheses) throw new Error("Diagnostic policy needs an authored diagnostic contract.");
  const relevant = priorTurns.filter(turn => turn.diagnosticStateHash === stateHash && turn.diagnosis && turn.sourceUnchanged);
  const remaining = summarizeDiagnosticHypotheses(hypotheses, relevant).filter(item => item.status !== "Refuted").map(item => item.id);
  return choices.map((choice, index) => {
    const option = spec.options.find(item => item.id === choice.id);
    const contract = option.diagnostic;
    const predicted = remaining.map(id => contract?.predictions[id] ?? null);
    let distinguishedPairs = 0;
    for (let a = 0; a < predicted.length; a++)
      for (let b = a + 1; b < predicted.length; b++)
        if (predicted[a] && predicted[b] && predicted[a] !== predicted[b]) distinguishedPairs++;
    const actionHash = executionFingerprint(option.actions);
    const attempts = relevant.filter(turn => turn.decision?.optionId === choice.id && turn.defaultActionHash === actionHash
      && turn.cleanup?.status === "Passed" && !["Invalidated", "Environment", "Observation"].includes(turn.diagnosis.signal)).length;
    const costMs = option.actions.reduce((total, action) => total + (action.ms || 0), 0);
    const risk = contract?.risk ?? 3, goalContribution = contract?.goalContribution ?? 0;
    const replicationWeight = attempts === 0 ? 1 : attempts === 1 ? .8 : .35;
    const coverage = predicted.filter(Boolean).length / Math.max(1, remaining.length);
    const informationPriority = profile === "Cautious"
      ? distinguishedPairs * replicationWeight * coverage / (1 + risk * 1.5 + costMs / 2000)
      : distinguishedPairs * replicationWeight / (1 + risk * .35 + costMs / 4000);
    return { id: choice.id, index, distinguishedPairs, attempts, risk, costMs, goalContribution, informationPriority };
  }).sort((a, b) => b.informationPriority - a.informationPriority || b.goalContribution - a.goalContribution
    || a.risk - b.risk || a.costMs - b.costMs || a.index - b.index);
}
