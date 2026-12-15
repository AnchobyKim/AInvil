import { note, tick } from "./phase1-observation.mjs";
// REQ-AINVIL21-ROUTER-001 / REQ-AINVIL21-PROFILE-001: expertise is a bounded work contract, not another authority layer.
import { resolveWorkflowPolicy } from "./workflow-policy.mjs";
import { planTaskContext } from "./context-planner.mjs";
import { executionFingerprint } from "./execution-contract.mjs";

const definitions = [
  { profileId: "game-systems", owner: "GDD", name: "Game Systems Designer", skillRef: "skills/specialists/game-systems/SKILL.md",
    inputs: ["confirmed-intent", "requirements", "acceptance-criteria", "current-rules", "invariants"],
    methods: ["Model states, transitions and ownership", "Compare alternatives against intended experience", "Enumerate interruption, invalid-state and boundary cases"],
    outputs: ["systemModel", "invariants", "alternatives", "exceptions", "validationPlan"],
    acceptance: ["Every proposed rule links intent and requirement IDs", "Alternatives disclose tradeoffs", "Unconfirmed product choices stay proposed"],
    invalidatedBy: ["intent", "rules", "state ownership", "related requirement or source revision"], contextChars: 6000, outputChars: 6000 },
  { profileId: "game-feel", owner: "GDD", name: "Game Feel Specialist", skillRef: "skills/specialists/game-feel/SKILL.md",
    inputs: ["confirmed-intent", "requirements", "acceptance-criteria", "input-contract", "feedback-contract", "observation-evidence"],
    methods: ["Separate input delivery, consumption, state transition and feedback timing", "Relate failure/recovery experience to observed traces", "Propose measurable comparisons without prescribing universal timing"],
    outputs: ["experienceFindings", "timingModel", "feedbackMap", "alternatives", "validationPlan"],
    acceptance: ["Observed experience and inferred cause remain distinct", "Timing targets identify units and rationale", "No game-feel success without scoped player evidence"],
    invalidatedBy: ["input", "animation or feedback", "timing", "target platform", "observation revision"], contextChars: 6000, outputChars: 5000 },
  { profileId: "qa-root-cause", owner: "Input", name: "QA / Root Cause Analyst", skillRef: "skills/specialists/qa-root-cause/SKILL.md",
    inputs: ["confirmed-intent", "requirements", "acceptance-criteria", "subject-snapshot", "observation-evidence", "known-limitations"],
    methods: ["Classify observation, harness/environment limitations and possible product defects", "List competing hypotheses and disconfirming outcomes", "Design minimum distinguishing experiments and reproducible traces"],
    outputs: ["observations", "hypotheses", "reproductionPlan", "experiments", "validationPlan"],
    acceptance: ["Hypotheses have evidence and falsification conditions", "Failure classification does not assume a game defect", "Proposed fixes require the existing owner before implementation"],
    invalidatedBy: ["source", "instrumentation", "environment", "evidence", "acceptance criteria"], contextChars: 6000, outputChars: 6000 }
];
export const specialistProfiles = Object.freeze(Object.fromEntries(definitions.map((d) => [d.profileId, Object.freeze({ ...d, contractVersion: "1.0.0", permissions: ["Read", "Propose", "SubmitArtifact"], modifiesConfirmedIntent: false })])));
const ranks = { low: 0, medium: 1, high: 2, "very-high": 3, unknown: 2 };
function level(value, label) { const v = value ?? "unknown"; if (!Object.hasOwn(ranks, v)) throw new Error(`Invalid specialist ${label}`); return v; }
function limit(value, fallback, max, label) { const v = value ?? fallback; if (!Number.isSafeInteger(v) || v < 0 || v > max) throw new Error(`Invalid specialist budget ${label}`); return v; }
function taskIds(task) {
  for (const [key, prefix] of [["requirementIds", "REQ"], ["acceptanceIds", "AC"]]) if (!Array.isArray(task[key]) || !task[key].length || task[key].some((id) => typeof id !== "string" || !new RegExp(`^${prefix}-[A-Za-z0-9-]+$`).test(id))) throw new Error(`Specialist work requires ${key}`);
}

export function routeSpecialistTask({ task = {}, budget = {}, impact = null, policy = {} } = {}) {
  const routingStart = tick();
  const dimensions = { impact: level(task.impact, "impact"), dependency: level(task.dependency ?? (impact?.truncated ? "unknown" : impact?.affectedIds?.length > 20 ? "high" : impact?.affectedIds?.length ? "medium" : undefined), "dependency"),
    risk: level(task.risk ?? "medium", "risk"), uncertainty: level(task.uncertainty, "uncertainty") };
  const resolvedPolicy = resolveWorkflowPolicy(policy, { ...task, risk: task.risk === "unknown" ? "high" : task.risk });
  const limits = { maxProfiles: limit(budget.maxProfiles, 3, 3, "maxProfiles"), maxContextChars: limit(budget.maxContextChars, 24000, 300000, "maxContextChars"), maxOutputChars: limit(budget.maxOutputChars, 24000, 300000, "maxOutputChars") };
  const requests = new Map(), required = new Set(task.specialists || []);
  if (!Array.isArray(task.specialists || [])) throw new Error("Specialists must be an array");
  const add = (id, reason, mandatory = false) => { if (!requests.has(id)) requests.set(id, []); requests.get(id).push(reason); if (mandatory) required.add(id); };
  for (const id of required) { if (!Object.hasOwn(specialistProfiles, id)) throw new Error(`Unsupported specialist profile: ${id}`); add(id, "Explicit specialist request", true); }
  if (task.changesRules || task.changesCoreLoop || task.changesStateMachine || task.kind === "feature" && ranks[dimensions.impact] >= 2 || ranks[dimensions.dependency] >= 2) add("game-systems", "Rules/state/experience or broad dependency impact");
  if (task.requiresInput || task.changesFeedback || task.changesTiming) add("game-feel", "Input response or feedback/timing change");
  if (task.observedProblems || task.failureReports || task.hypotheses || dimensions.uncertainty === "high" || dimensions.uncertainty === "very-high") add("qa-root-cause", "Observed problem or causal uncertainty");
  if (task.problemType === "strategy-balance") add("game-systems", "Compare state transitions, resource costs and alternative strategies.");
  if (task.problemType === "input-effect") add("qa-root-cause", "Separate input delivery from rule rejection and missing world effects.");
  if (task.problemType === "visual-feedback") add("game-feel", "Check that the signal arrives while the player can act.");
  if (resolvedPolicy.mode === "strict") add("qa-root-cause", "Strict risk floor requires an explicit investigation/validation contract", true);
  const owner = task.owner || (task.kind === "document" || task.changesRules ? "GDD" : "Unity");
  if (!["GDD", "Unity", "Input"].includes(owner)) throw new Error("Specialist owner must be an existing GDD/Unity/Input role");
  const selected = [], omitted = []; let contextChars = 0, outputChars = 0;
  const ordered = [...new Set([...required, ...requests.keys()])];
  for (const id of ordered) {
    const profile = specialistProfiles[id], reasons = requests.get(id) || ["Required expertise"];
    if (selected.length >= limits.maxProfiles || contextChars + profile.contextChars > limits.maxContextChars || outputChars + profile.outputChars > limits.maxOutputChars) omitted.push({ profileId: id, required: required.has(id), reason: "Expertise budget exceeded; split the task or increase declared budget" });
    else { selected.push({ profileId: id, owner: profile.owner, required: required.has(id), reasons, skillRef: profile.skillRef }); contextChars += profile.contextChars; outputChars += profile.outputChars; }
  }
  const needsSplit = omitted.some((entry) => entry.required);
  const independentReviewRequired = resolvedPolicy.mode === "strict" || Math.max(ranks[dimensions.impact], ranks[dimensions.dependency]) >= 2 && ranks[dimensions.uncertainty] >= 2;
  note("routing", () => ({ profiles: selected.length, required: required.size,
    omitted: omitted.length, reviewRequired: Number(independentReviewRequired),
    status: needsSplit ? "NeedsTaskSplit" : "Ready" }), routingStart);
  return { schemaVersion: "1.0.0", status: needsSplit ? "NeedsTaskSplit" : "Ready", owner, dimensions, policy: resolvedPolicy, budget: limits, selected,
    omitted: [...omitted, ...definitions.filter((d) => !ordered.includes(d.profileId)).map((d) => ({ profileId: d.profileId, required: false, reason: "No matching impact, uncertainty or requested expertise trigger" }))],
    independentReviewRequired, userDecisionRequired: Boolean(task.changesCoreLoop || task.changesVision || task.changesConfirmedIntent),
    estimatedCost: { measurementKind: "PlanningEstimate", contextChars, outputChars, tokens: null, costUsd: null },
    nextAction: needsSplit ? { type: "SplitTask", profiles: omitted.filter((o) => o.required).map((o) => o.profileId), preservesStrictFloor: true } : { type: selected.length ? "PrepareSpecialistWork" : "UseCoreOwner" },
    limitations: ["Routing does not authorize product changes or execute models", "Planning character allowances are not token/currency measurements", "Context-separated review is not proof of statistically independent judgment"] };
}

export async function prepareSpecialistTask(options) {
  const preparation = tick();
  const task = options.task || {}; taskIds(task);
  const routing = routeSpecialistTask(options), profile = specialistProfiles[options.profileId];
  if (!profile || !routing.selected.some((entry) => entry.profileId === options.profileId)) throw new Error("Prepare a selected specialist profile only");
  const contextPlan = await planTaskContext({ ...options, task, specialistProfileId: profile.profileId, budget: { maxChars: profile.contextChars, ...(options.contextBudget || {}) } });
  const known = contextPlan.context.required;
  if (contextPlan.status === "Ready" && (!known.some((e) => e.kind === "ConfirmedIntent") || !known.some((e) => e.kind === "AcceptanceCriteria"))) {
    contextPlan.status = "MissingCriticalContext";
    contextPlan.missingCriticalContext.push({ ref: "specialist:design-contract", reason: "Provide requiredContext entries with ConfirmedIntent and AcceptanceCriteria kinds; IDs alone are insufficient" });
    contextPlan.nextAction = { type: "LoadRequiredSources", kinds: ["ConfirmedIntent", "AcceptanceCriteria"] };
  }
  const packet = { schemaVersion: "1.0.0", profileId: profile.profileId, profileVersion: profile.contractVersion, owner: routing.owner,
    taskId: task.taskId || null, objective: task.objective || options.objective || "", requirementIds: task.requirementIds, acceptanceIds: task.acceptanceIds,
    sourceVersion: options.sourceVersion || null, context: contextPlan.context, sourceVersions: contextPlan.sourceVersions,
    ...(contextPlan.productionGuidance ? { productionGuidance: contextPlan.productionGuidance } : {}),
    methods: profile.methods, expectedOutputs: profile.outputs, qualityCriteria: profile.acceptance, invalidatedBy: profile.invalidatedBy,
    permissions: profile.permissions, userDecisionRequired: routing.userDecisionRequired };
  if (!packet.objective.trim()) throw new Error("Specialist work needs an objective");
  const status = routing.status !== "Ready" ? routing.status : contextPlan.status;
  note("specialist", () => ({ role: profile.profileId, status, missing: contextPlan.missingCriticalContext.length }), preparation);
  return { schemaVersion: "1.0.0", status, routing, contextPlan, packet: status === "Ready" ? { ...packet, packetHash: executionFingerprint(packet) } : null,
    nextAction: status === "Ready" ? { type: "HostAuthoredSpecialistWork", profileId: profile.profileId } : contextPlan.nextAction || routing.nextAction };
}

export function validateSpecialistResult({ packet, result }) {
  const errors = [];
  if (!packet || !result) return { valid: false, errors: ["Packet and result are required"] };
  if (!specialistProfiles[packet.profileId] || !Array.isArray(packet.expectedOutputs) || !Array.isArray(packet.requirementIds) || !Array.isArray(packet.acceptanceIds) || !packet.context) return { valid: false, errors: ["Malformed specialist packet"] };
  const { packetHash, ...content } = packet;
  if (executionFingerprint(content) !== packetHash || result.packetHash !== packetHash) errors.push("Specialist packet identity changed");
  if (result.profileId !== packet.profileId || result.sourceVersion !== packet.sourceVersion) errors.push("Profile/source mismatch");
  for (const key of ["requirementIds", "acceptanceIds"]) if (!Array.isArray(result[key]) || !packet[key].every((id) => result[key].includes(id)) || result[key].some((id) => !packet[key].includes(id))) errors.push(`Missing or out-of-scope ${key}`);
  for (const name of packet.expectedOutputs) {
    const value = result.outputs?.[name];
    if (value === undefined || value === null || !["string", "object"].includes(typeof value) || typeof value === "string" && !value.trim() || typeof value === "object" && Object.keys(value).length === 0) errors.push(`Missing specialist output: ${name}`);
  }
  if (result.confirmedIntentChanged === true || result.runtimeVerified === true || result.independentReviewVerified === true) errors.push("Specialist result cannot approve intent or certify unobserved runtime/independence");
  if (!Array.isArray(result.assumptions) || !Array.isArray(result.evidenceRefs) || !Array.isArray(result.openQuestions)) errors.push("Declare assumptions, evidence refs and unresolved questions");
  const knownRefs = new Set(Object.values(packet.context).flat().filter((e) => e && typeof e.ref === "string").map((e) => e.ref));
  if (Array.isArray(result.evidenceRefs) && result.evidenceRefs.some((ref) => !knownRefs.has(ref))) errors.push("Evidence refs must belong to the prepared context; prepare a new packet for additional evidence");
  return { valid: errors.length === 0, errors, validationLevel: "Document Review", limitations: ["Contract validation checks submission completeness, not truth, creativity, game feel or game quality"] };
}
