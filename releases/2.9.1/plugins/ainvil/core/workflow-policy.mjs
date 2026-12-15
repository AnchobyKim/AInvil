// REQ-AINVIL-WORKFLOW-001: process weight changes; evidence truth does not.
const modes = ["lightweight", "standard", "strict"];
const reviews = {
  gameFeel: ["Input latency and timing have stated targets", "Actions have readable state-linked feedback", "Recovery and interruption rules are explicit"],
  artDirection: ["Visual choices belong to the project's confirmed direction", "Typography, assets and states preserve identity", "Game background, density and readability are considered", "For game UI, visual identity preserves recognizable functional patterns from comparable games; references and deliberate exceptions are recorded"],
  economy: ["Sources and sinks have owners", "Rewards and prices have authoring paths", "Exploit and boundary cases are covered"],
  level: ["Required destinations are reachable", "Progression and exit routes are legible", "Collision and recovery paths are checked"],
  ux: ["Action, feedback and resulting state are visible", "Failure and cancellation are understandable", "Focus and navigation match controls", "For game UI, layout, shape, selection and state feedback communicate actions and results before long explanations", "For game UI, explanatory copy is reduced while essential labels, values, consequences and accessible help remain; unfamiliar icons and color-only cues do not replace meaning", "For game UI, familiar genre/input patterns have real-game references and adaptation reasons; first-use comprehension has scoped player-observation evidence or remains unvalidated"],
  onboarding: ["The first required action is discoverable", "Instructions match actual bindings", "Recovery from mistakes is possible", "For game UI, safe practice and contextual prompts teach new rules with optional help; first-use discovery, errors, help requests and result comprehension use criteria defined before testing"],
  accessibility: ["Relevant contrast, text scale and input alternatives are reviewed", "Essential information is not color-only", "Motion and timing barriers are recorded"],
  performance: ["A target platform and budget are declared", "Representative load is measured", "Allocation, memory and frame-time regressions are considered"],
  audio: ["Required cues map to gameplay state", "Volume and interruption behavior are checked", "Missing audio has visible alternatives where necessary"],
  release: ["Evidence identifies project and tested versions", "Known blockers and unsupported claims are disclosed", "Installation and rollback are documented"]
};

export const domainReviewChecklists = Object.freeze(reviews);

export function resolveWorkflowPolicy(config = {}, task = {}) {
  let mode = config.mode || "standard";
  if (task.system && config.systemOverrides?.[task.system]?.mode) mode = config.systemOverrides[task.system].mode;
  if (!modes.includes(mode)) throw new Error(`Unknown rigor mode: ${mode}`);
  const systemDomain = reviews[task.system] ? task.system : task.system === "ui" ? "ux" : null;
  const domains = [...new Set([...(task.domains || []), ...(systemDomain ? [systemDomain] : [])])];
  for (const domain of domains) if (!reviews[domain]) throw new Error(`Unknown review domain: ${domain}`);
  const risk = task.risk || "medium";
  if (!["low", "medium", "high", "very-high"].includes(risk)) throw new Error(`Unknown task risk: ${risk}`);
  const forcedStrict = ["high", "very-high"].includes(risk) || ["save", "economy", "networking", "architecture"].includes(task.system);
  const requestedMode = mode;
  if (forcedStrict) mode = "strict";
  const code = task.kind !== "document";
  const requiredChecks = code ? ["Compile"] : ["DocumentReview"];
  if (code && task.runtime !== false) requiredChecks.push("RuntimeState");
  if (task.requiresInput) requiredChecks.push("PlayerInput");
  if (task.visual) requiredChecks.push("VisualObservation");
  const requiredArtifacts = ["requirements", "acceptanceCriteria", "evidence"];
  if (mode !== "lightweight") requiredArtifacts.push("implementationContract", "impactAnalysis");
  if (mode === "strict") requiredArtifacts.push("regressionPlan", "riskAssessment");
  return {
    schemaVersion: "1.0.0", requestedMode, mode, risk, system: task.system || null,
    escalationReason: forcedStrict && requestedMode !== "strict" ? "Risk or system requires strict review." : null,
    requiredArtifacts, requiredChecks,
    requiredReviews: mode === "strict" ? [...new Set(["technical", "scope", ...domains])] : mode === "standard" ? domains : [],
    reviewChecklists: domains.map((domain) => ({ domain, questions: [...reviews[domain]] })),
    invariants: ["No skipped check is a pass", "Unobserved input delivery is not verified", "Historical proof does not establish current source equivalence"]
  };
}

export function evaluateWorkflowEvidence(policy, evidence = {}) {
  const missing = [];
  for (const name of policy.requiredArtifacts) {
    if (!Array.isArray(evidence.artifacts?.[name]) || !evidence.artifacts[name].some((ref) => typeof ref === "string" && ref.trim())) {
      missing.push(`Missing artifact: ${name}`);
    }
  }
  for (const name of policy.requiredChecks) {
    const check = evidence.checks?.[name];
    if (check?.status !== "Passed" || typeof check.proofRef !== "string" || !check.proofRef.trim()) {
      missing.push(`Missing measured proof: ${name}`);
      continue;
    }
    if (name === "PlayerInput" && (!["InputAction", "VirtualDevice", "PhysicalDevice"].includes(check.route)
      || check.productionInputObserved !== true || check.effectObserved !== true || check.mutationAuditPassed !== true)) {
      missing.push("PlayerInput requires the production input route, observed consumption/effect, and mutation audit.");
    }
    if (name === "VisualObservation" && (check.expectedVerdictDisclosed !== false || !check.observerRef)) {
      missing.push("VisualObservation requires an identified observer independent of the expected verdict.");
    }
    if (check.sourceMatches !== true) missing.push(`Unconfirmed source-version match: ${name}`);
  }
  for (const name of policy.requiredReviews) {
    if (evidence.reviews?.[name]?.status !== "Approved" || !evidence.reviews[name].recordRef) missing.push(`Missing approved review: ${name}`);
  }
  return { passed: missing.length === 0, verdict: missing.length ? "Needs Evidence" : "Requirements Satisfied", missing,
    limitations: ["This evaluates supplied proof references; it does not execute checks or independently authenticate external evidence."] };
}
