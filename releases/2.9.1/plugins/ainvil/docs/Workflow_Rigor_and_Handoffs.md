# Workflow Rigor, Handoffs, and Local Artifact Execution

Requirements: `REQ-AINVIL-WORKFLOW-001`, `REQ-AINVIL-WORKFLOW-002`.

## Rigor

`resolveWorkflowPolicy(config, task)` in `core/workflow-policy.mjs` resolves lightweight, standard, or strict process weight. Configuration supports a default mode and `systemOverrides.<system>.mode`. High/very-high risk and save, economy, networking, or architecture work always require strict review; an override cannot silently weaken that floor.

All modes require requirements, acceptance criteria and evidence. Code tasks require compile proof and runtime proof unless explicitly scoped away from runtime; input and visual tasks add their own proof contracts. Standard mode adds implementation/impact documents and requested domain reviews. Strict adds regression/risk artifacts and technical/scope reviews.

Review questions cover economy, level, UX, onboarding, accessibility, performance, audio and release. They are checklists for existing roles, not additional agents. `evaluateWorkflowEvidence` requires explicit passing checks, proof references and confirmed source matches. It does not execute or authenticate referenced evidence. A UI event invocation cannot satisfy a player-input proof, and skipped checks never pass in any mode.

## Handoff

`validateProductionHandoff(packet, policy)` in `core/production-handoff.mjs` checks ownership, stable feature/requirement/task/acceptance IDs, exact documents, expected outputs, open questions, risks, confidence and evidence for a claimed validation level. Strict handoffs also require review references. Use `templates/production_handoff.json` as a starting structure and replace all example identifiers.

## Guarded Local Artifact Tasks

`createLocalArtifactTransition(options)` in `core/artifact-transitions.mjs` creates an explicit local task packet for `executeApprovedTransition`:

| Type | Actual operation |
| --- | --- |
| RunBenchmark | Generate benchmark JSON/Markdown from existing datasets |
| RefreshIndex | Incrementally build the selected project's local code/asset index |
| RetrieveContext | Query that project's index within retrieval limits and save the result |
| AssessEvidence | Compute evidence coverage and current-project runtime eligibility |
| GenerateHandoff | Validate and save an explicit caller-supplied handoff packet |

Generated artifacts use fixed paths through the workspace-aware resolver. Callers cannot choose output paths through task parameters. Index tasks use `index/project-index.json`; task reports use `reports/artifact_tasks/<Type>-latest.json`. Execution records keep source task parameters and outputs.

Dry-run/mutations-disabled execution never invokes handlers. Unsupported transitions remain Blocked; exceptions and malformed handler results become Failed. These operations do not approve product choices, manipulate Unity, or promote validation status. The existing graph planner/approval classifier is unchanged; the local artifact helper provides a separate narrow entry point for explicitly requested maintenance/search work.

`persist: false` suppresses execution-record persistence for isolated tests; it does not suppress an applied handler's artifact writes. Use dryRun to avoid running a handler.

## Validation

```powershell
node --test plugins/ainvil/tests/workflow-policy.test.mjs
```

The tests exercise invalid configuration, risk escalation, missing evidence, false input/visual claims, handoff boundaries, dry runs, all supported dispatch contracts, unknown transitions and execution failures. Live Unity behavior and empirical production quality remain separate validation scopes.
