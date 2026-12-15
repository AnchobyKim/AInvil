# Durable Codex production workflow

For 2.1 specialization/review, improvement, content, analysis and frozen-source evaluation actions, use the [2.1 API guide](Design_Analysis_Validation_Campaign.md). The current production template requires prepared specialist results and host-attested independent review; legacy plans retain explicit opt-in compatibility. Hosts without attested isolation return AwaitingHost/Unknown rather than an independent-review pass.

This completes the platform automation around the local retrieval and validation modules. It uses the current Codex session to author meaning, game code and reviews. It does not start a second model, embed code with a paid API, or infer runtime success from code.

## Discovery Playtest

For diagnostic selection, matched strategy comparisons, scoped experience and gameplay-bound content requirements, see [AInvil production intelligence](Independent_Production_Intelligence.md).

Use the ordinary `ainvil_automation` MCP tool or the CLI `automation` command with `discovery-observe`, `discovery-step`, `discovery-status`, `discovery-replay`, and `discovery-regression-draft`. Start Play Mode separately. Bind the Unity adapter to the selected project and normal input driver. Discovery uses an Exploratory goal spec and takes no gameplay setup mutations.

Declare the names of stable semantic observations in `stateIdentity` before the first observation. The default comparison uses the full observation. A projection omits continuous values from identity comparison while keeping them available for host decisions and effect predicates. Project ownership, source version, Play Mode session and current option legality are checked separately. The chooser ticket lives for 30 seconds and exploration for 120 seconds. A turn allows eight input or wait steps and an episode allows eight turns.

Each option can declare `inputEvidence` with `received`, `consumed`, and `applied` predicates. Each predicate references a production input observation with a positive `deltaGte` threshold. Input request acceptance, each observed stage and world effects are recorded separately. A world effect mismatch with all stages observed becomes a finding candidate pending triage. Missing stages leave the result inconclusive for game defect discovery.

Replays use the recorded keyboard transitions and configured waits, match the declared semantic state and re-evaluate the original effect. Both replay attempts require fresh Play Mode sessions. One reproduction can generate a provisional regression draft. Two meet the reproduction count for triage. Author and validate the acceptance scenario independently before adopting a regression. The existing improvement loop can ingest a draft as an observation.

Reports distinguish `HostSelection`, `LocalPolicy`, `Fallback`, and `RecordedReplay`. A host submission needs the live tool exchange to support model attribution. `StateOnly` uses world values. `Combined` attaches a sealed frame and world values. `ScreenOnly` omits raw world values from the decision exchange. In a blind trial, reserve raw status and evidence operations for the evaluator.

A bounded recorded sequence that completes ends as `SequenceCompleted` in the goal runner. A true action or time budget limit, goal achievement, unresolved observations and cleanup failures retain their own outcomes. A `PlayerInput` spec can express the original down–wait–up sequence as `keyHold` with a validated keyboard key, a normal input driver and a duration of 1–1000 ms. Production consumption and independent effects still need separate witnesses.

Use `visual-frame` with a visual review request ID and its frame ID to fetch one sealed PNG. The regular MCP reply delivers an image content block and separate frame ID, digest and dimensions. CLI returns the bytes as base64. The sealed review must belong to the selected workspace. The frame delivery path does not claim model perception or grant control of the Unity session.

For each visual turn, pass a fresh `frame:{requestId,frameId}` to `discovery-observe`, read the PNG with `visual-frame` and `discoveryToken` from that ticket, then submit `frameHash` and the returned `frameDeliveryToken` with `discovery-step`. A sealed image without verified native execution requires explicit `allowSealedOnly`. World sampling and rendering have separate clocks. A new turn can attach its frame as the previous action's follow-up while retaining that limitation. Frame production still uses the existing Unity capture and visual review flow.

An offered option can declare local `composition` keys, simultaneous-key limits, total wait and whether a wait-only turn is legal. The runner checks these constraints and balances all key releases before allowing an authored host action array. Exploration packets include previous actions, observed outcomes and optional game-owned regions. Use `discovery-propose` for an issue with normal input evidence, distinguishing refutation and, for a visual issue, the acknowledged frame. It returns a triage candidate with specialist/knowledge routing and an Improvement Loop observation reference.

For an explicit state-only chooser, pass `policy: "Novelty"` on `discovery-step`. It uses the current ticket and same-source, input-applied episode history. Failed and unchanged transitions, repeated state/option pairs and repeatedly reached destinations move down the ranking. It executes one offered default action, records the chooser and obeys the same input, effect, cleanup and budget gates. The first-choice `LocalPolicy` remains available for comparison. Game-specific state identity and goals come from the supplied spec. Novelty neither consumes screen frames nor claims better performance across games from a single replay.

## Entry points

The plugin registers `ainvil-platform` alongside the existing Unity Bridge. Reload the plugin/MCP connection after updating it. `ainvil_automation` accepts `projectRoot`, optional `workspaceRoot`, `action` and `parameters`. `ainvil_context` refreshes the incremental index/meaning queue before bounded retrieval. Each MCP call executes an isolated CLI child process, avoiding cross-project static path state.

The same actions are available without MCP:

```powershell
node plugins/ainvil/cli/ainvil-cli.mjs automation --project "E:/games/MyGame" --file request.json
```

Request format: `{"action":"work-begin","parameters":{"requirementIds":["REQ-MOVE"]}}`.

For offline deployment diagnosis, run the repository installer with `-InspectOnly` or the CLI's `deployment-check --reference <pluginRoot> --installed <pluginRoot>`. The CLI checks package entrypoints and reports scoped file hashes for drift, including same-version drift. `--require-match` enables a nonzero exit status for drift. MCP `onboarding-plan` reports the executing package and can compare it to the absolute `parameters.deploymentReference` plugin directory. The check reads local package files and does not establish an active Codex reload or an observed Editor connection.

| Actions | Behavior |
| --- | --- |
| workspace-init | Bind project-local state; keep another game's graph out |
| install-plan / install-apply / install-restore | Reviewable installation plan, local package/MCP registration, backed-up restoration |
| production-qa-route / qa-content-draft / qa-content-verify / qa-face-verify / qa-pixel-verify / qa-platform-verify | Read-only routing, golden fixtures and exported-data checks for production QA |
| design-exact-balance / design-sample-assess | Finite transition analysis and paired sampling estimates |
| bridge-recover | Bounded project-aware retry; editor launch requires configured explicit `allowLaunch` |
| work-begin / work-finish | Capture baseline, enforce fresh meaning completion |
| meaning-refresh / meaning-claim / meaning-complete / meaning-status | Durable update queue, leases, Codex records and diagnostics |
| meaning-watch | CLI/API continuous queue refresh; excluded from bounded MCP calls |
| graph-sync | Add requirement/code/asset/evidence links and source-change revalidation actions |
| context | Incremental refresh and bounded retrieval |
| knowledge-ingest / knowledge-query / knowledge-reuse | Store versioned facts and reusable authored controllers; assess source/dependency changes before reuse |
| visual-create / visual-observe / visual-evaluate | Seal images/questions, receive independent observations, evaluate concealed criteria afterwards |
| experiment-create / experiment-next / experiment-import / experiment-analyze | Counterbalanced cold/warm trial queue, immutable measured results and paired analysis |
| pipeline-create / pipeline-status / pipeline-advance / pipeline-submit / pipeline-control | Durable design → implementation → semantics → graph → validation → review, optional release gate |
| ui-design-resolve / ui-merge-snapshot / ui-merge-plan | Pure normal-state token resolution, immutable snapshots and three-way conflict proposals; no Unity changes |

See [semantic lifecycle](Semantic_Lifecycle_and_Production_Sync.md), [knowledge/visual/experiments](Playtest_Knowledge_Visual_Experiments.md), and [workflow policy](Workflow_Rigor_and_Handoffs.md) for detailed payload contracts.

## Pipeline contract

Create with `parameters.plan`; start from `templates/production_pipeline.json` and author real requirement IDs, source-of-truth instructions, output paths, scenario probes and input driver. The file is a template, not a verified scenario. Stage dependencies must be acyclic and include the semantic and graph gates before compile, compile before runtime, and validation before review. Standard runtime tasks require Playtest; input/visual tasks require their respective measured tracks. `task.runtime:false` is for genuinely static work and must be stated in the plan. Risk and domain policy are resolved and saved per run.

For a small Unity 2D slice, pass `profile: "first-playable-2d"` to `pipeline-create` in place of the full plan. In `brief`, supply `objective`, `requirementIds`, `acceptanceIds`, `designOutput`, `implementationOutputs`, `reviewOutput` and a real `playtestSpec` using `PlayerInput`. Expected outputs still use the standard `{root, path}` contract. Use `brief.task` for source references and risk, and `brief.visualRequestId` when the scope requires a sealed visual review. `preview: true` expands the brief and shows its policy without persisting a run. The profile defaults to lightweight and still enforces strict policy for high-risk or save/economy/networking/architecture work.

Creation uses the same durable pipeline, host work and evidence records as a full plan. When validation is authorized, advance the existing compile and player-input stages, use the [Windows player build procedure](Game_Release_Engineering.md) for a separate Development candidate, and attach its receipt and standalone observations to the review. Report build or player observations that could not be collected as open.

Advance returns one of Ready, AwaitingAgent, AwaitingValidation, Failed or Complete. Paused and Cancelled are explicit controls; Failed requires `pipeline-control` with `control:"retry"`. Save the runId for resume. The run is stored under `workflow/pipelines/` and every stage retains attempts and results. Complete means this declared plan's gates passed; public release additionally depends on the existing release-readiness evaluator.

Host work returns an `agentRequest` with a request ID, role, requirements, expected outputs and policy. The current Codex performs that work and submits `requestId`, `summary`, `requirementIds` and `outputs:[{root,path,sha256}]` using `pipeline-submit`. Outputs must exist inside their declared project/workspace, and Design/Implement must produce actual changed files. A Semantic stage is completed through the meaning queue, never by an unchecked host success flag.

Review submissions additionally require `evidenceRefs`, artifact references for the policy's required artifact kinds and domain review records when required. References use `workspace:project-docs/design.md` or `project:Assets/Player.cs`; referenced files are checked. Measured compile/runtime/input/visual checks are derived from completed pipeline stages, not from the reviewer's claimed check status. Host document interpretation and reviewer identity remain the responsibility of the current Codex/user.

`pipeline-advance` runs no Unity checks unless `parameters.executeValidation:true`. When enabled, default handlers run the actual compile preflight, Unity playtest adapter, sealed visual evaluation, and optional existing release-readiness report. Configure `validationOptions` (`unityUrl`, `inputDriver`, `enterPlayMode`, etc.) explicitly. Source/package changes invalidate completed semantic/graph/validation/review stages on the next advance, even after completion. Visual reviews must match the current source version. Playtest reports are automatically ingested as knowledge; only verified version-bound observations become reusable facts.

This delivery intentionally leaves actual Unity/game acceptance, human playability, installation in a production project and controlled model-cost trials for the user's later validation. Fixture/mock tests exercise execution contracts; they do not measure product superiority.

Compile handlers publish the existing compile gate report, including blocked evidence on failure. Playtest handlers publish both the raw report and a conservative `validation/evidence/EVID-playtest-*-latest.json` record consumed by existing release/graph readers. A missing project provenance, stale source, failed cleanup or incomplete acceptance trace keeps that record blocked. The legacy structural assessment still certifies runtime state only; stronger input/source observations remain explicit in the raw report. Existing release safety, review and environment gates remain required.

## Additive pipeline revisions

Each saved mutation returns `revision`. Send `parameters.expectedRevision` on advance/control or
`submission.expectedRevision` on host submission to reject stale operations before mutation. Fresh
host requests include the applicable revision. Legacy callers may omit it; they remain compatible
but do not gain concurrency protection. Legacy stored runs read as revision zero without rewriting.
Attempts also expose IDs and source-bound operation keys; these do not implement deduplication or
prove external effect application. See [RFC-0002](../rfcs/RFC-0002-execution-ui-sidecar-contracts.md).

## UI design sidecars and merge proposals

After initializing the selected Unity project's local workspace, run the contract example:

```powershell
node plugins/ainvil/cli/ainvil-cli.mjs automation --project <UNITY_PROJECT_ROOT> --file plugins/ainvil/examples/ui/sample_ui_design_request.json
```

The same request uses MCP `ainvil_automation` with `action: "ui-design-resolve"` and parameters
`{layout, designSystem, sidecar}`. The result contains a legacy-compatible `resolvedLayout`, source
hashes/binding provenance, declared assets, unsupported-effect losses and an immutable `mergeSnapshot`.
It does not save the source layout or touch Unity. Preserve the returned snapshot when it represents
an actual synchronization baseline; generating a snapshot alone does not mean synchronization occurred.

Use `ui-merge-snapshot` with `{layout, provenance?, unityRefs?}` for an exported observation, then
`ui-merge-plan` with `{baseSnapshot, authoringSnapshot, unitySnapshot}`. Missing properties are losses,
concurrent edits are conflicts, Unity-only edits propose explicit overrides, and additions/deletions
need review. All plans return `applied:false`. The caller must retain the last truly synchronized
base and supply actual readback/identity provenance; these actions do not inspect a live Editor.

The 1.1 design-system/sidecar contract adds component states, Font/Material/Sprite declarations and
navigation. The resolver returns `presentation` and `previewLayout` in addition to legacy-compatible
normal-state geometry. The Creator edits these documents and exports the complete Unity request.
Asset declarations remain separate from Unity inspection and rendering-quality verification.

## Remaining AInvil 2.0 entry points

| Actions | Contract |
| --- | --- |
| workspace-adopt | Explicit clone/relocate/fork with `mode`, `expectedProjectId`, optional `sourceWorkspaceRoot`; adopts identities and archives path-bound operational data |
| capabilities / onboarding-plan | Static supported operations plus observed readiness, blockers and data preservation guidance; `inspectUnity:true` performs a local read-only readiness probe |
| context-plan | `task`, `requiredContext`, optional `candidates`, `query`, `budget`; preserves mandatory sources or returns split/missing-context diagnostics |
| review-create / review-status / review-finding | Selective domain review records; finding updates use `parameters.action`, selected module, linked task and source-bound stored proof |
| ui-merge-apply | `layout`, `sidecar`, three snapshots, `plan`, `resolutions`, `expectedLayoutHash`; guarded document result only, not disk/Unity application |
| goal-playtest | Authored `spec`, `validationOptions`, `executeValidation:true`; bounded local goal execution and separate raw trace, never automatic release evidence |
| evidence-assess | Rebuilds a current source snapshot and assesses retained proof without modifying original verdicts |
| retention-plan / retention-apply | Hash-bound plans for regenerable index/generated caches only; evidence/history/authoring data are protected |
| experiment-usage | Source-referenced token/cost metrics with explicit measurement kind; missing metrics stay unknown |
| pipeline-reconcile | Trusted readback for interrupted external stages, matching attempt/input/source/time; known-state replay/reuse also requires `executionQuiescent:true` |

Pipeline defaults provide fresh compile/visual readback. Playtest readback observes the selected
Editor but conservatively retains Unknown effects unless a game-authored trusted host adapter
establishes attributable cleanup/effects. JSON success flags cannot supply a trusted adapter.
Actual goal execution is deferred by default and transport-facing episodes are capped at 120 seconds
to leave cleanup time. Optional model decision callbacks come only from a trusted host dependency,
not arbitrary code named in request JSON.

Experiment plans specify one `comparisonAxis` (`retrieval`, `platformVersion`, `uiWorkflow`) and a
`baselineTreatment`. Official/manual/estimated metric kinds remain separate during aggregation/pairing.
See [context/review/goal payloads](Context_Reviews_Goal_Playtests.md) and the
[implementation overview](../../../docs/ainvil/AINVIL_IMPLEMENTATION_OVERVIEW.ko.md).
