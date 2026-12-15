# AInvil 2.1 investigation and improvement loop

`core/improvement-loop.mjs` implements M14 for any initialized Unity project. It prepares and records work; it does not execute a game, infer a universal balance target, or authorize creative decisions. Production evidence and a later GDD remain separate validation inputs.

The state sequence is observation → falsifiable hypothesis → investigation/experiment → proposed change → explicitly approved task → implementation → revalidation. A supported hypothesis remains `sourceKind: Hypothesis`; support is conditional on the recorded experiment criteria. Failed, blocked, refuted and inconclusive results remain in append-only history.

## Host API

All exports take explicit `projectRoot` and `workspaceRoot`; initialized project identity and the existing semantic workspace lock provide isolation. Optional `indexBuilder` is a testing adapter; production uses the project index. All writes use atomic artifact replacement. The case lives at `reports/improvements/<caseId>.json` and records project, workspace instance, source versions, revision and integrity hash.

- `createImprovementCase({objective, requirementIds, acceptanceIds, owner?, budget?, ...context})`
- `readImprovementCase({caseId, ...context})` returns derived currentness without writing.
- `updateImprovementCase({caseId, expectedRevision, action, ...payload, ...context})`
- `publishImprovementGraph({caseId, expectedGraphHash?, ...context})` is an explicit projection only.
- `improvement-continue` takes `caseId`, `expectedRevision`, `baselineProjectRoot` and `baselineWorkspaceRoot` in the selected candidate workspace. It carries the same discovery-only case ID and sealed observations into a separate source-equivalent project. The baseline case and source version stay attached to the lineage. Subsequent experiments, approvals and validation bind to the candidate source. Continuation itself grants no change approval.

Update actions and payloads:

| Action | Payload |
|---|---|
| `observe` | `observation: {summary, producer, sourceVersion?, facts:[{name,evidenceRef,path,value?,unit?}]}` |
| `hypothesize` | `hypothesis: {claim,mechanism,observationIds,refutationConditions}` |
| `plan-experiment` | `experiment: {hypothesisId,objective,kind,supportWhen,refuteWhen}` |
| `record-experiment` | `result: {experimentId,evidenceRef}` |
| `propose-change` | `change: {title,description,hypothesisIds,expectedArtifacts,owner,changesDesign?}` |
| `approve-change` | `changeId, approvalRef` |
| `mark-implemented` | `changeId` |
| `revalidate` | `changeId,evidenceRef` |
| `refresh` | none; persist source/artifact drift as `NeedsRevalidation` |
| `reopen` | `changeId,reason`; retain approval scope and history, then record a revised implementation |

Investigation kinds are `StaticInvestigation`, `Simulation`, `Playtest`, `HumanReview`. Criteria are explicit `{path,operator,value}` predicates; operators are `equals`, `notEquals`, `gt`, `gte`, `lt`, `lte`. Conflicting support/refutation is inconclusive. An execution outcome of `Failed` is preserved independently of hypothesis interpretation; `Blocked` cannot supply support.

## Evidence and authorization contract

References use contained `project:<relative file>` or `workspace:<relative file>` paths. Traversal and escaping symlinks fail. Raw JSON evidence declares `projectRoot`, `sourceVersion`, `requirementIds`, and `outcome` or `status`. Mixed before/after source versions cannot become one observation. Facts are extracted from named safe dotted JSON paths; a caller-supplied value must match. Summary and causal interpretation are not authenticated observed facts. Every retained reference includes a SHA-256 hash; replacing an external raw file does not rewrite prior facts or history. These hashes detect mutations; they do not establish external producer authenticity.

Approval is a stored JSON declaration with `actorType: "User"`, nonempty `actorId`, `decision: "Approved"`, `caseId`, `changeId`, `proposalHash`, `sourceVersion`, `requirementIds`, `acceptanceIds`. The host must collect this explicit user decision; it must never manufacture one from a model recommendation. Assurance is deliberately named `SourceReferencedUserDeclaration`, not identity-provider authentication. Proposal/source/artifact drift invalidates pending approval. Approved execution owners remain User, GDD Agent, Unity Agent, Input Agent or Orchestrator. No supervisor persona can approve on the user's behalf.

Implementation requires changed artifacts, unchanged approval proof and no indexed project changes outside the approved artifact scope. Revalidation requires passing current-source raw evidence, the approved task ID, acceptance scope and all changed artifact hashes. Source drift preserves history, reopens validation and requires a new implementation record; expanding the artifact scope requires a new proposal and approval. Cases do not edit GDD difficulty or creative direction automatically.

Default caps are 64 observations, 32 hypotheses, 32 experiments, 4 attempts per experiment and 32 proposed changes; supplied integer caps are 1–256. Cases also cap serialized history at 2 MiB/2048 events; evidence JSON is at most 1 MiB and referenced artifacts at most 64 MiB. Starting a linked case is the bounded continuation strategy, rather than deleting failed attempts.

Graph publication adds stable `Observation`, `Hypothesis`, `Experiment` and approved `ImplementationTask` nodes, with typed `derives_from`, `investigates`, `implements` links. It preserves unrelated nodes, rejects collisions and project mismatch, keeps earlier projection verdicts in `metadata.projectionHistory`, and never grants a validated graph verdict from a local case result. Normal case updates do not publish to the graph.

## Inspected upstream patterns

- Microsoft Agent Framework, commit `b7884ad88eb85c27b2a7bf40c0e15948e7ccc28d`, [`python/samples/03-workflows/orchestrations/handoff_with_tool_approval_checkpoint_resume.py`](https://github.com/microsoft/agent-framework/blob/b7884ad88eb85c27b2a7bf40c0e15948e7ccc28d/python/samples/03-workflows/orchestrations/handoff_with_tool_approval_checkpoint_resume.py): durable checkpoint and pending approval/resume informed the explicit proposed/approved boundary.
- Claude Code Game Studios, commit `05ad7c8a5b8aa2aa86bbd3439ae7cf7295cac418`, [`.claude/skills/bug-triage/SKILL.md`](https://github.com/Donchitos/Claude-Code-Game-Studios/blob/05ad7c8a5b8aa2aa86bbd3439ae7cf7295cac418/.claude/skills/bug-triage/SKILL.md): issue attribution, recurring defect trends and reopening completed work informed source-bound observations and drift handling.

These are design references, with no imported framework or copied implementation. Focused verification: `node --test plugins/ainvil/tests/improvement-loop.test.mjs`. Fixtures validate the generic mechanism; they make no game-quality claim.
