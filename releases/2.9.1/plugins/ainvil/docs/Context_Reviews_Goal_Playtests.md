# Task Context, Specialist Reviews and Goal Playtests

These modules extend the existing local retrieval, domain checklists and Unity input adapter without
adding a second model or replacing deterministic regression evidence.

## Context planning

`planTaskContext(options)` in `core/context-planner.mjs` accepts the selected project/workspace/index,
`task`, `requiredContext`, `requiredRefs`, optional `candidates`/`query`, and a `budget`:

```json
{
  "task": { "system": "ui", "visual": true, "requirementIds": ["REQ-UI"], "acceptanceIds": ["AC-UI"] },
  "requiredContext": [
    { "ref": "workspace:project-docs/ui-direction.md" },
    { "ref": "risk:preserve-input", "content": "Do not change existing actions or navigation." }
  ],
  "query": "primary button token focus",
  "budget": { "maxChars": 12000, "maxResults": 6, "hops": 1, "timeBudgetMs": 5000 }
}
```

Local references are read only inside their declared selected root and carry a current content hash.
Caller-provided text is identified as such. Requirement/acceptance IDs are compact declared metadata;
they are never treated as proof that the corresponding design documents were loaded.

Required text is atomic: missing sources return `MissingCriticalContext`; a required bundle that does
not fit returns `NeedsContextSplit` and a split/load action. Optional stale, duplicate, irrelevant or
over-budget entries have explicit omission reasons. Selection returns source versions, reasons,
serialized character measurements and the actual context payload. Character length is not model
token telemetry. `usedRefs` remains auxiliary host telemetry, not causal evidence of useful context.

## Selective review lifecycle

`selectReviewModules(task,budget)` reuses the existing economy/level/UX/onboarding/accessibility/
performance/audio/release checklists and adds game-feel, art-direction, technical and scope modules.
Explicit/system/strict reviews cannot be silently waived to meet a count cap; selection returns
`NeedsReviewSplit` when the cap is too low. It does not invoke another model or reviewer automatically.

Durable records are stored at `<workspace>/reviews/modules/REVIEW-*.json`, with the selected project,
source version, review budget and optimistic revision. APIs:

- `createReviewRun({projectRoot,workspaceRoot,task,requirementIds,budget})`.
- `readReviewRun({projectRoot,workspaceRoot,reviewId})`.
- `updateReviewFinding({...,reviewId,expectedRevision,action,finding,...})`.

Actions are `add`, `link-task`, `mark-implemented`, `revalidate`, `reopen`, and `complete-module`.
`finding` carries `id`, and for creation `moduleId`/`title`; `link-task` adds `taskId`. Marking implementation
requires a linked task and actual `changedArtifacts` references using `project:`/`workspace:`. These
are read and hashed. Revalidation requires `evidenceRef`, a stored JSON record with passing status,
current source version, matching project and requirement scope. Source drift or changed artifact hashes
prevents closure. A module still requires a review summary, stored evidence and elapsed time within its
declared budget. Unresolved findings cannot be completed through a module status flag.

This is evidence-backed review tracking, not independent authentication of the producer or automatic
certification of fun, visual quality, or runtime behavior. Existing blind visual observation and player
input proof contracts remain separate.

## Local goal controller

`runGoalPlaytest(spec,adapter,options)` uses an authored observation/goal/legal-option/effect contract.
The adapter provides `begin`, `observe`, `act`, `cleanup`, and optionally `legalOptions` that may narrow
the authored option set. `createUnityGoalAdapter(options)` reuses the current Unity adapter and its
compile/project/input safeguards. The example in `examples/goal_playtest_request.json` is a contract
example requiring real game instrumentation, not a validated game controller.

Each option specifies current-state `when` predicates, a local macro-action sequence, expected `effects`,
priority and maximum attempts. Default selection ranks legal options locally and penalizes failed
options so another path can be selected. The controller records decisions, facts, actions, effects,
replans, attempts and a bounded trace. Goal predicates may compare to the initial observation.

Budgets cover wall-clock time, per-operation timeout, steps, actions, replans, stall duration, trace size
and cleanup. A host can optionally inject `choose`; it is called only within explicit `maxDecisionCalls`.
A declared model-backed chooser also requires explicit `maxModelCalls`. Both default to zero; no
provider, model, API key or executable module is loaded from the request.

Only explicit authored product-failure predicates yield `ProductFailure`. Missing instrumentation,
invalid options, environment failure, timeouts, no legal options and budget exhaustion remain distinct
harness/environment/inconclusive results. Cleanup is attempted even after failure; failed cleanup
cannot leave a success verdict.

`Succeeded` means the authored goal was observed with successful cleanup. `runtimeVerified`,
`playerInputVerified` and `regressionVerified` remain false. Direct-method mutation, privileged state
probes and input routes are disclosed. A goal trace is a replay/regression candidate, not a substitute
for the existing deterministic test and release gates. Actual Unity and game-quality checks remain
separate from local fixture tests.
