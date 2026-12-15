// REQ-AINVIL-VAL-001/002: describe observed coverage without promoting old evidence.
const runtimeLevels = new Set(["Play Mode Verified", "Visual Verified", "Runtime Tested"]);
const lifecycleTargets = new Set(["unity_enter_play_mode", "unity_exit_play_mode"]);

export function flattenEvidenceChecks(checks = []) {
  return checks.flatMap((check) => [check, ...flattenEvidenceChecks(check.childChecks || [])]);
}

export function assessValidationCoverage(evidence = {}, options = {}) {
  const checks = flattenEvidenceChecks(Array.isArray(evidence.checks) ? evidence.checks : []);
  const passed = checks.filter((check) => check.status === "Passed");
  const routes = new Set();
  for (const check of passed) {
    if (check.target === "unity_send_key_event") routes.add("EditorEvent");
    if (check.target === "unity_click_ui_button") routes.add("UiEvent");
    if (check.target === "unity_input_test_bridge") routes.add("BridgeCallback");
    if (check.target === "unity_invoke_component_method") routes.add("DirectMethod");
  }
  const explicitNoPlay = evidence.playModeAttempted === false;
  const entered = !explicitNoPlay && (evidence.playModeStatus?.entered === "Passed"
    || passed.some((check) => check.target === "unity_enter_play_mode"
      && !/not_attempted|skipped|blocks_play_mode/.test(check.checkId || check.id || "")));
  const runtimeObserved = entered && passed.some((check) => check.type === "PlayMode"
    && !lifecycleTargets.has(check.target)
    && !/play_mode_enter|play_mode_exit|not_attempted|blocks_play_mode/.test(check.checkId || check.id || ""));
  // Legacy runners declare the intended hook before preflight; declaration is not execution.
  const declaredHooks = typeof evidence.validationHookUsed === "string" ? evidence.validationHookUsed.split("/") : [];
  const hookUsed = entered && declaredHooks.some((hook) => passed.some((check) => typeof check.target === "string"
    && (check.target === hook || check.target.endsWith(`.${hook}`))));
  if (hookUsed) routes.add("DirectMethod");
  const runtimeVerified = evidence.status === "Passed" && runtimeLevels.has(evidence.validationLevel)
    && checks.length > 0 && checks.every((check) => check.status === "Passed") && runtimeObserved;
  const expected = normalizeProjectPath(options.expectedProjectPath);
  const actual = normalizeProjectPath(evidence.unityProjectPath || evidence.liveSmokeTargetProject);
  const projectMatch = !expected ? "NotChecked" : !actual ? "Unknown" : expected === actual ? "Matched" : "Mismatch";
  const limitations = [];
  if (!runtimeVerified) limitations.push("Successful runtime behavior has not been established by this evidence.");
  if (routes.has("DirectMethod")) limitations.push("Direct method/hook execution does not establish the player input path.");
  if (routes.has("UiEvent")) limitations.push("UI event invocation does not establish pointer raycast or input-module coverage.");
  if (routes.has("EditorEvent")) limitations.push("Editor window events do not establish production Input System delivery.");
  if (routes.has("BridgeCallback")) limitations.push("Bridge receipt/callback does not establish production input consumption.");
  limitations.push("Player input coverage is not certified by this structural assessment.");
  limitations.push("Code/asset version freshness is not certified by this structural assessment.");
  if (projectMatch !== "Matched") limitations.push(`Project identity: ${projectMatch}.`);
  return {
    assessmentVersion: "1.0.0",
    scope: runtimeVerified ? "RuntimeState" : evidence.validationLevel === "Compile Verified" ? "Compile" : "Unverified",
    inputRoutes: [...routes].sort(),
    hookUsed,
    playModeEntered: entered,
    runtimeObserved,
    runtimeVerified,
    playerInputVerified: false,
    mutationAudit: "NotRecorded",
    projectMatch,
    sourceStateVerified: false,
    limitations
  };
}

export function evaluateOperationalRuntimeEvidence(evidence = {}, options = {}) {
  const coverage = assessValidationCoverage(evidence, options);
  const reasons = [];
  if (evidence.classification !== "Operational") reasons.push("Evidence is not Operational.");
  if (!coverage.runtimeVerified) reasons.push("Passed runtime-level evidence with observed Play Mode behavior is required.");
  if (coverage.projectMatch !== "Matched") reasons.push("Evidence must identify the current Unity project.");
  if (evidence.staleEvidenceReused === true || evidence.latestRunStatus && evidence.latestRunStatus !== "Passed"
    || evidence.productValidationStatus === "LastKnownPassed"
    || evidence.revalidationStatus && evidence.revalidationStatus !== "Current") {
    reasons.push("Historical or revalidation-required evidence cannot satisfy the current gate.");
  }
  if (evidence.failureClass && evidence.failureClass !== "None") reasons.push("Evidence records a failure class.");
  const hasAssertions = evidence.assertions?.length > 0
    || evidence.validationResults?.some((item) => item.assertions?.length > 0)
    || flattenEvidenceChecks(evidence.checks || []).some((item) => item.status === "Passed"
      && /(?:^|\.)assertions(?:$|\.)/.test(item.checkId || item.id || ""));
  if (!hasAssertions) reasons.push("Evaluated acceptance assertions are required, not just a Play Mode entry.");
  if (!(evidence.acceptanceIds?.length || evidence.acceptanceId)
    || !(evidence.requirementIds?.length || evidence.requirementId)) {
    reasons.push("Requirement and acceptance links are required.");
  }
  if (Array.isArray(evidence.assertions) && evidence.assertions.some((item) => item.result !== "Passed")) {
    reasons.push("Evidence contains an assertion that did not pass.");
  }
  if (Array.isArray(evidence.validationResults) && evidence.validationResults.some((item) => item.result !== "Passed")) {
    reasons.push("Evidence contains a validation result that did not pass.");
  }
  return { passed: reasons.length === 0, coverage, reasons };
}

export function selectOperationalRuntimeEvidence(records, options = {}) {
  const candidates = records
    // Retained success/failure siblings are historical; never fall back to them.
    .filter(isPrimaryEvidenceRecord)
    .map((item) => ({ ...item, assessment: evaluateOperationalRuntimeEvidence(item.data, options) }))
    .sort((a, b) => evidenceTime(b.data) - evidenceTime(a.data));
  return { selected: candidates.find((item) => item.assessment.passed) || null, candidates };
}

export function isPrimaryEvidenceRecord(item) {
  return /-latest\.json$/i.test(item.name || item.path || "");
}

export function normalizeProjectPath(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  let result = value.trim().replaceAll("\\", "/").replace(/\/+$/, "");
  // Historical Bridge reports use Application.dataPath (the Assets directory).
  if (/^[A-Za-z]:\//.test(result) || result.startsWith("//")) result = result.replace(/\/assets$/i, "").toLowerCase();
  else result = result.replace(/\/Assets$/, "");
  return result;
}

function evidenceTime(evidence) {
  return Date.parse(evidence?.finishedAt || evidence?.completedAt || evidence?.timestamp || "") || 0;
}
