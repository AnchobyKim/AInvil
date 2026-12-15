# AInvil 2.1 design analysis and validation campaigns

These mechanisms implement a generic platform before any later game GDD is supplied. A model is an authored hypothesis, not a game-quality authority. No model/API provider is required by these local operations.

## Public entry points

Use `node plugins/ainvil/cli/ainvil-cli.mjs automation --project <UnityProject> --workspace <Workspace> --file <request.json>`. The platform MCP `ainvil_automation` exposes the same action enumeration and selected-project binding. Every request is `{action,parameters}`; executable host dependencies cannot be injected through JSON.

| Actions | Parameters / behavior |
| --- | --- |
| specialist-route / specialist-prepare / specialist-validate | task/budget; profileId and actual requiredContext; packet/result |
| independent-review-prepare / status / submit / run | source-bound review request; reviewId; submission; optional trusted in-process host adapter |
| improvement-create / status / update / publish | objective/REQ/AC; caseId; expectedRevision/action-specific payload; explicit graph publication |
| content-plan / inspect / apply | spec; immutable plan; expectedPlanHash and executeUnity:true for actual Unity apply |
| design-simulate | model, samples, steps, seed, parameterOverrides?, budget? |
| design-sweep | model, parameters:{parameterId:[values]}, samples/steps/seed, maxScenarios?, maxTotalOperations?, maxTotalTimeMs? |
| level-analyze | graph, abilities?, budget? |
| campaign-create / status / import / analyze | protocol/freezeManifestPath/designRefs/conditions; campaignId; trialId/result/protocolHash/subjectSourceVersion |

The full review, improvement and content payloads live in [specialist/review](Specialist_Routing_Independent_Review.md), [improvement](Improvement_Loop.md) and [content](Content_Production_Pipeline.md) documentation. `production_pipeline.schema.json` supports opt-in `requireIndependentReview`, `requireSpecialists` and stage/task profile/context budgets. The host request reports recommendations even on compatible older plans. Required independent reviews need source-bound HostAttested ContextSeparated/Human results; these are technical separation claims and never proof of independent judgment. Existing owner/policy acceptance remains necessary.

## Numeric and level analysis

`runDesignSimulation` accepts the model described by `schemas/design_analysis.schema.json`. It executes numeric AST expressions (literal, explicit ref, whitelisted arithmetic), simultaneous state updates and metric constraints. Parameter distributions support seeded uniform/choice draws. Unknown references, cyclic metrics, nonfinite arithmetic and unsupported code produce explicit model errors; code strings are never evaluated. A report retains assumptions, model hash, source version, runs/failures/pending counts and descriptive summaries. Median uses the lower middle observed value, p95 the nearest rank. Units are recorded metadata; dimensional correctness remains the model author's responsibility.

Bounds: 200 parameters/state entries/metrics, AST depth 40, 100 args, 10,000 samples/steps, 5 million operations and 60 seconds maximum per simulation. Sweep supports up to 10 axes and 1,000 scenarios, with a shared operation/time budget (default 1 million/5 seconds, hard cap 5 million/60 seconds). Variants share the same seed. Partial/budget-exhausted work is not Completed. Failed samples do not become zeros. Sensitivity output does not select a universal optimum or alter the GDD.

`analyzeLevelReachability` runs a directed nonnegative-cost shortest-path search over an explicit static graph (up to 5,000 nodes/50,000 edges). Ability requirements are permanent gates in that model. The report separates unreachable nodes from unexplored nodes when the budget is exhausted. It rejects consumable/dynamic edge fields rather than pretending to simulate them. Physics, timing and multiplayer behavior need actual game validation or a separately declared model.

Automation writes unique source-bound reports under `reports/analysis/`, compares actual before/after source snapshots, and keeps runtimeVerified false / qualityVerdict NotAssessed. The pure module can also be used without a Unity project for model calculations. Example: `examples/design_simulation_request.json`.

## Freeze first, evaluate later

1. Complete technical platform checks. Run `node plugins/ainvil/scripts/freeze-ainvil-version.mjs 2.1.0` from the source distribution. This retains exact bytes and an inventory under `.ainvil/releases/2.1.0/source` and publishes `manifest.json` exclusively. Same-version source changes are rejected; a new version is necessary. This source-distribution operation deliberately excludes external games, generated reports and repository overview/completion documents. Core, CLI/MCP, skills, plugin reference documents/RFCs, schemas, templates, examples, tests, UI Creator, scripts, installation entry points and canonical Unity package are included.
2. `--verify <absolute manifest path>` rechecks current and archived bytes, including inventory additions/removals. The retained digest identifies content, not a cryptographic publisher identity or game-quality certificate. Do not manually edit the baseline.
3. Only after freeze, bind the independently prepared GDD via `campaign-create`: `designRefs:["workspace:docs/GDD.md"]`, freezeManifestPath, a completed evaluation protocol, and `conditions:{model,effort,toolAccess,...}`. The template `templates/evaluation_protocol.json` must be authored for the actual later tasks before any trial. It is not itself a completed evaluation.
4. The campaign seals platform digest, actual GDD bytes, protocol/rubric/fixed factors/cold-warm definitions, initial project snapshot, workspace identity and an existing experiment plan. Trial reset and equal initial game source must be performed by the real host; declarations do not certify reset isolation.
5. Execute declared trials using `experiment-next` with the campaign's experimentId, and import through `campaign-import`. Supply campaignId, trialId, protocolHash, subjectSourceVersion (sealed initial version) and the existing measured trial result contract. Artifact and metric sourceRefs must reference actual nonempty `project:` or `workspace:` files. The importer seals raw evidence bytes; it does not authenticate the person/provider or infer correct measurement semantics. Preserve official telemetry as files and use OfficialUsage only for actual official counters. Missing measurements stay unknown and different measurement kinds remain separate.
6. `campaign-analyze` returns descriptive results with explicit drift and provenance. Platform/GDD/evidence changes block further imports and retain historical results. Actual quality superiority, blinded human assessment and model-cost results require later trial evidence. A blocked/failed trial stays in history; use new repeats/campaigns for new attempts. A core defect discovered with the GDD is fixed under a new platform version, preserving the first result.

Campaigns bound 1–100 tasks and 1–64 design files. Trial evidence is capped at 256 unique refs, each file at most 16 MiB. Campaign metadata does not introduce another execution engine; the existing experiment runner owns trials and result immutability. The API checks local file integrity, not adversarial filesystem-owner tampering. Source reference manifests establish retained evidence bytes, not the truth of a human declaration. Installed caches are not silently updated by this source implementation; future trials must invoke the matching source distribution or separately packaged/verified release.

Focused checks: `tests/design-analysis.test.mjs`, `tests/platform-freeze-campaign.test.mjs`. These use synthetic data unrelated to the future GDD. [Reference decisions](../../../docs/ainvil/AINVIL_2_1_REFERENCE_DECISIONS.ko.md).
