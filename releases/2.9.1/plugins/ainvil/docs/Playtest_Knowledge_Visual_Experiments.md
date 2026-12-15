# Playtest knowledge, blind visual review, and paired experiments

These modules persist artifacts in the project-bound external AInvil workspace. They do not call an LLM, install a local model, execute saved controller code, or change gameplay. Creating an experiment or a visual request does not establish that the game passed validation.

## Reusing playtest experience

`core/playtest-knowledge.mjs` exports:

```js
await ingestPlaytestKnowledge({ projectRoot, workspaceRoot, report, spec, snapshot, artifacts });
await queryPlaytestKnowledge({ projectRoot, workspaceRoot, sourceVersion, query, limit: 20 });
await planKnowledgeReuse({ projectRoot, workspaceRoot, currentSnapshot, entryId });
verifyKnowledgeSnapshot(snapshot, projectRoot);
```

The store is `memory/playtest_knowledge.json`. Ingestion keeps successful observations, exact completed authored action specifications, optional authored controller artifacts, failures, and harness limitations. Facts require a successful runtime report, successful cleanup, a verified same-project source snapshot, unchanged before/after source versions, and completed observation steps. PlayerInput facts additionally require verified player input, consumption evidence, and no measured mutations. A missing source snapshot retains the experience as unverified.

The optional `snapshot` is the actual source snapshot produced by the source-snapshot module. Otherwise ingestion reads `report.sourceSnapshot.path` inside the workspace. A supplied `spec` must hash to the report's executed `specHash`. Additional artifacts use `{name, kind: "ActionSpec" | "ControllerSource", content}`. They are successful procedures only when their exact content hash appears in `report.executedArtifactHashes`; passing unrelated gameplay does not certify a controller. Ingestion never executes artifact content.

Querying can discover successes and failures. It marks source matches only when a current source version is supplied. Reuse planning verifies the current snapshot, compares the entire source file/hash map, checks authored-content integrity, and returns eligible facts/procedures plus changed files. Any source change invalidates prior verified reuse until the scenario is run again. `automaticExecutionAllowed` is always false. These are facts observed in a recorded version, not universal rules or a substitute for current validation.

## Independent visual observations

`core/visual-review.mjs` exports:

```js
const request = await createVisualReview({ projectRoot, workspaceRoot,
  frames: ["absolute/frame.png"],
  questions: [{ id: "positionX", prompt: "What is the visible horizontal position?" }],
  criteria: [{ observation: "positionX", operator: "gt", value: 100 }] });
await importVisualObservation({ projectRoot, workspaceRoot, requestId: request.requestId,
  observation: { requestId: request.requestId, observerId: "reviewer-id",
    expectedVerdictDisclosed: false,
    frameHashes: request.observerPacket.frames.map(frame => frame.sha256),
    values: { positionX: 150 }, unknown: [] } });
await evaluateVisualReview({ projectRoot, workspaceRoot, requestId: request.requestId });
const visualReviewer = createStoredVisualReviewer({ projectRoot, workspaceRoot, requestId: request.requestId });
```

Only `observerPacket` / `observer.json` is given to the observer. It contains sealed image copies, hashes, neutral questions, and observation instructions. It omits criteria and expected verdicts. The private request records criteria before observation; modifying the questions, criteria, or frames is rejected by integrity checks. The workflow is `AwaitingObservation -> ObservationSealed -> Evaluated`. Observations cannot be replaced after sealing or criterion disclosure.

Import requires an identified observer's declaration of no expected-verdict exposure, matching request and ordered frame hashes, and an answer or explicit unknown for every question. Optional `beforeValues` supports changed/delta predicates. Evaluation reveals and evaluates criteria only after sealing. Unknowns produce `Inconclusive`; unsupported positive claims are not inferred. The stored reviewer callback integrates with the playtest harness without invoking a model. It rechecks evidence integrity each time.

This workflow protects artifact identity and observation/evaluation order. It cannot prove that a human or model actually remained isolated, perceived the frame correctly, or received an unbiased question. Keep the observer in an independent session and author neutral questions. No independent review has actually occurred merely because its request was created.

## Repeated paired evaluation

`core/experiment-runner.mjs` exports:

```js
const plan = await createExperimentPlan({ projectRoot, workspaceRoot,
  tasks: [{ id: "task1", objective: "Implement the declared requirement",
    sourceVersion: "captured-source-version", acceptanceIds: ["AC-001"] }],
  treatments: ["baseline", "graph", "semantic"], repeats: 3,
  memoryModes: ["cold", "warm"],
  conditions: { model: "actual-model-id", effort: "actual-effort", toolAccess: ["same-tools"] } });
await importExperimentRun({ projectRoot, workspaceRoot, experimentId: plan.experimentId,
  trialId: plan.trials[0].id, result: {
    outcome: "Succeeded", sourceVersion: plan.trials[0].sourceVersion,
    conditionsHash: plan.trials[0].conditionsHash, measurementKind: "Manual",
    artifactRefs: ["reports/task1-output.json"],
    metrics: { inputTokens: { value: 123, sourceRef: "actual-usage-export.json" } }
  } });
await analyzeExperiment({ projectRoot, workspaceRoot, experimentId: plan.experimentId });
```

Plan creation generates task/repeat/cold-or-warm/treatment trials, rotating treatment order between repeats. Read `plan.trials` in order to perform manual trials; import each actual result afterward. The source version, conditions, seed, and acceptance IDs are fixed by the plan. The host must implement cold-memory reset, identical source starts, tool availability, stopping budgets, and acceptance review; declare these policies in `conditions`. Plan and saved-result hash checks catch accidental changes. Imports are immutable and do not replace failures with later successes.

`runExperiment({projectRoot, workspaceRoot, experimentId, adapter, measurementKind, trialIds})` optionally runs an explicitly supplied adapter. Its `executeTrial({trial, task, conditions, signal})` returns the same result shape. The runner measures elapsed wall time, supports cancellation/timeouts, stores exceptions/timeouts as blocked trials, and skips existing results when resumed. The adapter remains responsible for stopping actual work when signaled. The default module never starts a model or Unity itself.

Outcomes are `Succeeded`, `Failed`, `Blocked`, or `Inconclusive`. Measurement kinds are `Manual`, `Instrumented`, or `Fixture`; fixtures must never be represented as product measurements. Metrics accept explicit nonnegative measured `{value, sourceRef}` values for input/output/cached-input tokens, USD cost, elapsed milliseconds, interventions, defects, and rework count. Optional playability is `{score, scaleMax, rubricRef, reviewerId}`. Token and cost data must come from actual usage or an explicit manual import; elapsed time is not a token estimate.

Analysis reports planned/completed/pending trial counts, every failure outcome, missing measurements, means, and paired deltas for matching task/repeat/memory conditions. Different measurement kinds are not paired or pooled. Missing fields remain null or missing counts; missing cost never means zero cost. Playability scores retain their explicit rubric instead of being combined across scales. Paired deltas describe the sample and do not claim statistical significance, token savings, or superior game quality.

Artifacts live under `reports/experiments/<experimentId>/`. This implementation was checked using temporary fixture reports, image-byte fixtures, and mock trial adapters. Real Unity playability, independent observer quality, and actual model token/cost performance are intentionally left for the user's later validation.

Additional measured metrics cover `indexingMs`, `retrievalMs`, `necessaryFileRecall` (0–1), `missedDependencyImpacts`, `falsePasses`, `falseFailures`, `compileFailures`, `acceptancePassed` and `acceptanceTotal`. Each requires its own measurement source; acceptance passes cannot exceed a supplied total. These permit retrieval quality and verdict errors to be compared independently of token cost.
