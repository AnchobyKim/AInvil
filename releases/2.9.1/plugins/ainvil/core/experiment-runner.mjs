import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { writeArtifact } from "./artifact-io.mjs";
import { normalizeProjectPath } from "./validation-coverage.mjs";
import { canonicalProject } from "./index-store.mjs";
import { semanticWorkspace } from "./semantic-lifecycle.mjs";

const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const countMetrics = ["inputTokens", "outputTokens", "cachedInputTokens", "interventions", "defects", "reworkCount",
  "toolCalls", "playAttempts", "playSuccesses", "falsePasses", "falseFailures", "missedDependencyImpacts",
  "compileFailures", "acceptancePassed", "acceptanceTotal"];
const metricNames = [...countMetrics, "costUsd", "elapsedMs", "indexingMs", "retrievalMs", "necessaryFileRecall"];
const outcomes = new Set(["Succeeded", "Failed", "Blocked", "Inconclusive"]);
const safeId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(id);

async function context(projectRoot, workspaceRoot, experimentId) {
  ({ projectRoot, workspaceRoot } = await semanticWorkspace({ projectRoot, workspaceRoot }));
  if (!safeId(experimentId)) throw new Error("Invalid experiment ID.");
  const directory = path.join(workspaceRoot, "reports/experiments", experimentId);
  return { projectRoot, directory, planFile: path.join(directory, "plan.json"), resultsFile: path.join(directory, "results.json") };
}

export async function createExperimentPlan({ projectRoot, workspaceRoot, experimentId = `EXP-${randomUUID()}`, tasks,
  treatments = ["baseline", "graph", "semantic"], repeats = 3, memoryModes = ["cold", "warm"], conditions, trialTimeoutMs = 300000,
  comparisonAxis = "retrieval", baselineTreatment = "baseline" }) {
  const c = await context(projectRoot, workspaceRoot, experimentId);
  projectRoot = c.projectRoot;
  if (!Array.isArray(tasks) || !tasks.length || new Set(tasks.map((t) => t.id)).size !== tasks.length
    || tasks.some((t) => !safeId(t.id) || typeof t.sourceVersion !== "string" || !t.sourceVersion.trim()
      || typeof t.objective !== "string" || !t.objective.trim() || !Array.isArray(t.acceptanceIds) || !t.acceptanceIds.length)) throw new Error("Tasks need unique IDs, objective, sourceVersion and acceptance IDs.");
  if (!["retrieval", "platformVersion", "uiWorkflow", "diagnosticPolicy"].includes(comparisonAxis))
    throw new Error("Declare one comparison axis per experiment");
  if (!Array.isArray(treatments) || !treatments.includes(baselineTreatment) || treatments.length < 2 || treatments.length > 8
    || new Set(treatments).size !== treatments.length || treatments.some((t) => !safeId(t))) throw new Error("Supply baseline plus distinct treatment IDs.");
  if (!Number.isInteger(repeats) || repeats < 1 || repeats > 30) throw new Error("repeats must be 1–30.");
  if (!Array.isArray(memoryModes) || !memoryModes.length || new Set(memoryModes).size !== memoryModes.length || memoryModes.some((m) => !["cold", "warm"].includes(m))) throw new Error("Explicit cold/warm memory modes are required.");
  if (!conditions || typeof conditions.model !== "string" || !conditions.model || typeof conditions.effort !== "string"
    || !Array.isArray(conditions.toolAccess) || !conditions.toolAccess.length) throw new Error("Declare model, effort and toolAccess conditions.");
  if (!Number.isFinite(trialTimeoutMs) || trialTimeoutMs <= 0 || trialTimeoutMs > 3600000) throw new Error("Invalid trial timeout.");
  const trials = [];
  for (const task of tasks) for (let repeat = 0; repeat < repeats; repeat++) for (const memory of memoryModes) {
    const offset = repeat % treatments.length;
    const ordered = [...treatments.slice(offset), ...treatments.slice(0, offset)];
    for (const treatment of ordered) trials.push({ id: `${task.id}-${repeat + 1}-${memory}-${treatment}`, taskId: task.id,
      repeat: repeat + 1, memory, treatment, sourceVersion: task.sourceVersion, conditionsHash: hash(conditions), seed: task.seed ?? null });
  }
  const plan = { schemaVersion: "1.0.0", experimentId, projectRoot, createdAt: new Date().toISOString(), conditions,
    conditionsHash: hash(conditions), tasks, treatments, repeats, memoryModes, trialTimeoutMs, trials, comparisonAxis, baselineTreatment,
    limitations: ["Plan creation performs no game/model work. Adapters must reset cold memory and preserve declared conditions.", "Counterbalanced treatment order reduces order bias but does not establish statistical significance."] };
  plan.planHash = hash(plan);
  try { await readFile(c.planFile); throw new Error("Experiment already exists; use a new ID rather than replacing conditions."); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  await writeArtifact(c.planFile, `${JSON.stringify(plan, null, 2)}\n`);
  return plan;
}

async function load(projectRoot, workspaceRoot, experimentId) {
  const c = await context(projectRoot, workspaceRoot, experimentId);
  const plan = JSON.parse(await readFile(c.planFile, "utf8"));
  const { planHash, ...sealedPlan } = plan;
  if (plan.experimentId !== experimentId || normalizeProjectPath(await canonicalProject(plan.projectRoot)) !== normalizeProjectPath(c.projectRoot)
    || hash(plan.conditions) !== plan.conditionsHash || hash(sealedPlan) !== planHash) throw new Error("Experiment plan identity or conditions changed.");
  let results;
  try { results = JSON.parse(await readFile(c.resultsFile, "utf8")); }
  catch (error) { if (error.code !== "ENOENT") throw error; results = { schemaVersion: "1.0.0", experimentId, runs: [] }; }
  if (results.experimentId !== experimentId || !Array.isArray(results.runs)) throw new Error("Invalid experiment results.");
  const seen = new Set();
  for (const run of results.runs) {
    const trial = plan.trials.find((candidate) => candidate.id === run.trialId);
    if (!trial || seen.has(run.trialId) || hash(run.result) !== run.resultHash
      || run.taskId !== trial.taskId || run.treatment !== trial.treatment || run.memory !== trial.memory || run.repeat !== trial.repeat)
      throw new Error("Experiment result identity or integrity changed.");
    const checked = validateResult(trial, run.result);
    if (hash(checked) !== run.resultHash) throw new Error("Experiment result validation changed.");
    seen.add(run.trialId);
  }
  return { ...c, plan, results };
}

function validateResult(trial, result) {
  if (!result || !outcomes.has(result.outcome)) throw new Error("A measured trial outcome is required.");
  const fairnessEstablished = result.sourceVersion === trial.sourceVersion && result.conditionsHash === trial.conditionsHash;
  if (["Succeeded", "Failed"].includes(result.outcome) && !fairnessEstablished) throw new Error("Completed trials must match source and experiment conditions.");
  if (!["Manual", "Instrumented", "Fixture"].includes(result.measurementKind)) throw new Error("Declare measurementKind.");
  if (!Array.isArray(result.artifactRefs) || result.artifactRefs.some((r) => typeof r !== "string" || !r.trim())
    || ["Succeeded", "Failed"].includes(result.outcome) && !result.artifactRefs.length) throw new Error("Completed trials require evidence artifact references.");
  const metrics = {};
  for (const [name, measurement] of Object.entries(result.metrics || {})) {
    if (!metricNames.includes(name) || !Number.isFinite(measurement?.value) || measurement.value < 0
      || typeof measurement.sourceRef !== "string" || !measurement.sourceRef.trim()) throw new Error(`Invalid measured metric: ${name}.`);
    if (countMetrics.includes(name) && !Number.isInteger(measurement.value)) throw new Error(`${name} must be an integer.`);
    if (name === "necessaryFileRecall" && measurement.value > 1) throw new Error("necessaryFileRecall must be between 0 and 1.");
    const method = measurement.measurementKind || "Declared";
    if (!["OfficialUsage", "Measured", "Manual", "Estimated", "Declared"].includes(method)) throw new Error(`Unknown metric measurement kind: ${name}`);
    metrics[name] = { value: measurement.value, sourceRef: measurement.sourceRef, ...(measurement.measurementKind ? { measurementKind: method } : {}) };
  }
  if (metrics.acceptancePassed && metrics.acceptanceTotal && metrics.acceptancePassed.value > metrics.acceptanceTotal.value) throw new Error("Passed acceptance count exceeds total.");
  if (result.playability && (!Number.isFinite(result.playability.score) || !Number.isFinite(result.playability.scaleMax)
    || result.playability.scaleMax <= 0 || result.playability.score < 0 || result.playability.score > result.playability.scaleMax
    || !result.playability.rubricRef || !result.playability.reviewerId)) throw new Error("Playability needs an explicit scored rubric and reviewer.");
  return { ...result, metrics, fairnessEstablished };
}

export async function importExperimentRun({ projectRoot, workspaceRoot, experimentId, trialId, result }) {
  const c = await load(projectRoot, workspaceRoot, experimentId);
  const trial = c.plan.trials.find((t) => t.id === trialId);
  if (!trial) throw new Error("Unknown experiment trial.");
  const checked = validateResult(trial, result), resultHash = hash(checked);
  const previous = c.results.runs.find((run) => run.trialId === trialId);
  if (previous) { if (previous.resultHash !== resultHash) throw new Error("Trial result is immutable; create another repeat/experiment for a new attempt."); return previous; }
  const run = { trialId, taskId: trial.taskId, treatment: trial.treatment, repeat: trial.repeat, memory: trial.memory,
    receivedAt: new Date().toISOString(), resultHash, result: checked };
  c.results.runs.push(run);
  await writeArtifact(c.resultsFile, `${JSON.stringify(c.results, null, 2)}\n`);
  return run;
}

export async function runExperiment({ projectRoot, workspaceRoot, experimentId, adapter, measurementKind = "Instrumented", trialIds = null }) {
  if (typeof adapter?.executeTrial !== "function") throw new Error("An explicit trial adapter is required; this runner calls no model/API itself.");
  const c = await load(projectRoot, workspaceRoot, experimentId);
  if (trialIds && (!Array.isArray(trialIds) || trialIds.some((id) => !c.plan.trials.some((t) => t.id === id)))) throw new Error("Unknown requested trial ID.");
  const completed = new Set(c.results.runs.map((run) => run.trialId));
  for (const trial of c.plan.trials) {
    if (completed.has(trial.id) || trialIds && !trialIds.includes(trial.id)) continue;
    const started = performance.now(), controller = new AbortController(); let timer, result;
    try {
      result = await Promise.race([adapter.executeTrial({ trial, task: c.plan.tasks.find((task) => task.id === trial.taskId),
        conditions: c.plan.conditions, signal: controller.signal }), new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error("Trial timeout.")); }, c.plan.trialTimeoutMs);
      })]);
      result = { ...result, measurementKind, metrics: { ...result.metrics,
        elapsedMs: { value: performance.now() - started, sourceRef: "runner:monotonic-wall-clock" } } };
    } catch (error) {
      result = { outcome: "Blocked", sourceVersion: null, conditionsHash: null, measurementKind, artifactRefs: [], reason: error.message,
        metrics: { elapsedMs: { value: performance.now() - started, sourceRef: "runner:monotonic-wall-clock" } } };
    } finally { clearTimeout(timer); }
    await importExperimentRun({ projectRoot, workspaceRoot, experimentId, trialId: trial.id, result });
  }
  return analyzeExperiment({ projectRoot, workspaceRoot, experimentId });
}

const mean = (values) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
export async function analyzeExperiment({ projectRoot, workspaceRoot, experimentId }) {
  const c = await load(projectRoot, workspaceRoot, experimentId);
  const groups = [];
  for (const treatment of c.plan.treatments) for (const memory of c.plan.memoryModes) {
    const runs = c.results.runs.filter((run) => run.treatment === treatment && run.memory === memory);
    const comparable = runs.filter((run) => run.result.fairnessEstablished);
    groups.push({ treatment, memory, planned: c.plan.trials.filter((t) => t.treatment === treatment && t.memory === memory).length,
      completed: runs.length, successful: runs.filter((run) => run.result.outcome === "Succeeded").length,
      outcomes: Object.fromEntries([...outcomes].map((outcome) => [outcome, runs.filter((run) => run.result.outcome === outcome).length])),
      comparableRuns: comparable.length, measurementKinds: [...new Set(runs.map((run) => run.result.measurementKind))], metrics: Object.fromEntries(metricNames.map((name) => {
        const values = comparable.map((run) => run.result.metrics[name]?.value).filter((v) => v !== undefined);
        const kindOf = (run) => `${run.result.measurementKind}/${run.result.metrics[name]?.measurementKind || "Declared"}`;
        const kinds = [...new Set(comparable.filter((run) => run.result.metrics[name]).map(kindOf))];
        return [name, { measuredCount: values.length, missingCount: runs.length - values.length, mean: kinds.length > 1 ? null : mean(values),
          byMeasurementKind: Object.fromEntries(kinds.map((kind) => [kind, mean(comparable.filter((run) => kindOf(run) === kind).map((run) => run.result.metrics[name]?.value).filter((value) => value !== undefined))])) }];
      })), playability: comparable.filter((run) => run.result.playability).map((run) => ({ trialId: run.trialId, ...run.result.playability })) });
  }
  const paired = [];
  const baselineTreatment = c.plan.baselineTreatment || "baseline";
  for (const variant of c.plan.treatments.filter((t) => t !== baselineTreatment)) for (const memory of c.plan.memoryModes) for (const metric of metricNames) {
    const deltas = [];
    for (const trial of c.plan.trials.filter((t) => t.treatment === baselineTreatment && t.memory === memory)) {
      const baseline = c.results.runs.find((run) => run.trialId === trial.id);
      const comparison = c.results.runs.find((run) => run.taskId === trial.taskId && run.repeat === trial.repeat && run.memory === memory && run.treatment === variant);
      if (!baseline?.result.fairnessEstablished || !comparison?.result.fairnessEstablished) continue;
      if (baseline.result.measurementKind !== comparison.result.measurementKind) continue;
      if ((baseline.result.metrics[metric]?.measurementKind || "Declared") !== (comparison.result.metrics[metric]?.measurementKind || "Declared")) continue;
      const a = baseline.result.metrics[metric]?.value, b = comparison.result.metrics[metric]?.value;
      if (a === undefined || b === undefined) continue;
      deltas.push({ taskId: trial.taskId, repeat: trial.repeat, baseline: a, variant: b, delta: b - a, relativeChange: a === 0 ? null : (b - a) / a });
    }
    paired.push({ variant, memory, metric, pairedCount: deltas.length, meanDelta: mean(deltas.map((d) => d.delta)), pairs: deltas });
  }
  const analysis = { schemaVersion: "1.0.0", experimentId, comparisonAxis: c.plan.comparisonAxis || "retrieval", baselineTreatment, plannedTrials: c.plan.trials.length, completedTrials: c.results.runs.length,
    pendingTrials: c.plan.trials.length - c.results.runs.length, groups, paired,
    limitations: ["Only supplied, source-referenced measurements are summarized; missing measurements remain null, never zero.",
      "Failed/blocked/inconclusive trials remain in completion/outcome counts. Unmatched conditions are excluded from metric pairs and disclosed.",
      "Manual/instrumented provenance is declared, not independently authenticated. Playability scores retain their rubric/reviewer rather than being mixed across scales.",
      "Different measurement kinds are not paired or pooled into one mean; per-kind means remain separate.",
      "No statistical significance or game-quality superiority is inferred automatically."] };
  await writeArtifact(path.join(c.directory, "analysis.json"), `${JSON.stringify(analysis, null, 2)}\n`);
  return analysis;
}

// Converts source-referenced telemetry to the existing experiment metric contract. No inference from text length.
export function collectUsageMetrics({ usage = {}, sourceRef, measurementKind = "OfficialUsage", elapsedMs } = {}) {
  if (typeof sourceRef !== "string" || !sourceRef.trim() || !["OfficialUsage", "Measured", "Manual", "Estimated"].includes(measurementKind)) throw new Error("Usage needs a source and explicit measurement kind");
  const metrics = {}, missing = [];
  for (const name of ["inputTokens", "outputTokens", "cachedInputTokens", "costUsd"]) {
    const value = usage[name];
    if (value === undefined || value === null) { missing.push(name); continue; }
    if (!Number.isFinite(value) || value < 0 || name.endsWith("Tokens") && !Number.isInteger(value)) throw new Error(`Invalid usage metric: ${name}`);
    metrics[name] = { value, sourceRef, measurementKind };
  }
  if (elapsedMs !== undefined) {
    if (!Number.isFinite(elapsedMs) || elapsedMs < 0) throw new Error("Invalid elapsedMs");
    metrics.elapsedMs = { value: elapsedMs, sourceRef, measurementKind: "Measured" };
  }
  return { metrics, missing, limitations: ["Caller-supplied telemetry provenance is retained, not authenticated", "Missing counts/costs remain unknown; no token or currency estimate is invented"] };
}
