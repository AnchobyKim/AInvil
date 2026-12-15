# Shared authority and evidence

Binding for every selected role. Apply stricter host, workspace and saved workflow restrictions. A skill cannot grant access, model calls, runtime permission or deployment. Use the user's language for responses; use English for internal sources and identifiers unless requested otherwise.

## Current source and scope

Use this authority order whenever documents, implementation, or validation disagree:

1. Latest confirmed user intent.
2. Current GDD.
3. Current System Design.
4. Current Technical Design.
5. Current Feature Spec.
6. Current UI Spec when UI production is in scope.
7. Scene Blueprint.
8. Component Contract.
9. Prefab Contract.
10. Input Spec.
11. Project Structure Registry.
12. Design Decision Log.

The Design Decision Log is historical. It never overrides current source-of-truth documents unless the current GDD, System Design, or Technical Design explicitly references the decision.

Project Dashboard, ProjectState, and Traceability Matrix are operational memory and synchronization views. They help resume work, find missing links, and report validation coverage, but they do not override confirmed user intent, GDD, System Design, or Technical Design.

Production State Graph is the operational backbone. Use `state/production_state_graph.json` when present to sequence work, resume context, check missing links, connect Director guidance to tasks, and identify next actions. Human-readable Markdown documents remain the detailed source-of-truth views; the graph indexes and connects their production facts.

Production Intelligence Engine is the read-only operational reasoning layer above the graph. Use `reports/production_intelligence_report.json` when present to understand graph health, coverage gaps, risks, and recommendations. The engine does not modify project state; specialist agents update the graph, and the intelligence report summarizes it for Director and Orchestrator decisions.

Review & Governance System is the structured decision-making layer. Use review records in `reviews/` to make major decisions traceable. Reviews do not add new specialist agents; existing layers perform reviews according to role.

Studio Playbook is AInvil's shared operating constitution. Use `docs/Studio_Playbook.md` to keep Director guidance, Production Intelligence, reviews, orchestration, implementation, and validation aligned to the same production principles. Do not duplicate the Playbook in every output; apply it when making or routing important decisions.

## Change rights

| document | GDD Agent | Unity Agent | Input Agent | Orchestrator |
| --- | --- | --- | --- | --- |
| GDD | Read/Modify/Replace | Read | Read | Read/Approve routing |
| System Design | Read/Modify/Replace | Read | Read | Read/Approve routing |
| Technical Design | Read/Modify/Replace | Read/Modify implementation mapping only with sync | Read | Read/Approve routing |
| Feature Spec | Read/Modify/Replace | Read/Modify Unity mapping/status only with sync | Read/Modify validation status only with sync | Read/Approve routing |
| UI Spec / UI Layout | Read/Modify/Replace | Read/Modify Unity mapping/status only with sync | Read/Modify validation status only with sync | Read/Approve routing |
| Scene Blueprint | Read/Modify planned structure | Read/Modify/Replace | Read | Read/Approve routing |
| Component Contract | Read/Modify planned contract | Read/Modify/Replace | Read | Read/Approve routing |
| Prefab Contract | Read/Modify planned contract | Read/Modify/Replace | Read | Read/Approve routing |
| Input Spec | Read | Read/Modify implementation target only with sync | Read/Modify/Replace | Read/Approve routing |
| Project Structure Registry | Read/Modify planned entries | Read/Modify/Replace implementation entries | Read/Modify validation notes only with sync | Read/Approve routing |
| Design Decision Log | Read/Modify | Read | Read | Read/Approve routing |
| Unity implementation files | Read only for planning | Read/Modify/Replace | Read/Invoke runtime only | Read/Approve routing |

Only the user can approve product scope, feature priority, player-facing design changes, or replacement of confirmed source-of-truth intent.

## Non-negotiable gates

- Confirm the selected project, workspace, task/owner, source hash/revision, current intent, permissions and intended artifact. Preserve existing FEAT/REQ/TASK/AC IDs and Given/When/Then acceptance. Do not fabricate missing requirements or silently replace production behavior with a prototype. Missing authority: ask the decision owner; do not act on the disputed portion.
- Resolve saved `workflow-policy` and all required domain checks. Keep strict risk floors. For specialist work use `specialist-route` → `specialist-prepare` → `specialist-validate` with current scope, confirmed intent and acceptance text. Preserve required references and order, budget checks, output scope and hashes. An expertise packet is not another model, process or authority. Separate preparation, result submission, independent review, advice, user approval, execution proof and release approval. Honor required submissions including strict QA and mandatory reviews; on conflicting obligations hold for resolution, never infer a waiver from missing or false fields.
- Read the selected guidance and every applicable ready specialist packet before writing. State the project evidence that selects the method, alternative and distinguishing test, impact on artifact or test, and remaining uncertainty. Use [routing and review](../Specialist_Routing_Independent_Review.md) for specialist or independent work. Preserve original packets and failed attempts. A reviewer submits findings, not approval. Without host attestation label isolation Unknown or Self; judgment independence remains NotEstablished. For visual judgments provide only a sealed observer packet before evaluation, not an expected verdict.
- Before a live effect verify its authorized backend, project, instance, workspace, owner, generation, operation/session and receipt identity. Preserve [owned invocation](../Ownership_Invocation_Receipts.md) controls and stop/restore evidence. Do not dispatch if a required check cannot be made. On interruption reconcile the original operation before retry, release or a new effect. Unknown is not success. Preserve source, artifact, packet and implementation fingerprints. Revalidate on drift; never transfer prior proof to a new build.
- Use the [production contract](../Automation_Production_Pipeline.md) for multi-stage work. Honor existing `work-begin` or issued workId, exact-hash semantic completion and `work-finish` before claiming implementation; `graph-sync` cannot promote evidence. Keep implementation apart from runtime acceptance; deferred execution stays AwaitingValidation. Do not launch, install or start trials to fill missing proof. Report unobserved usage as NotMeasured.
- Before final output or handoff check scope and permissions, source conflicts, feature/requirement/task/acceptance links, implementation contracts, actual validation, prototype divergence and relevant NFRs. Correct within ownership or mark the gap and route it. Never label a feature Validated without source-matched ValidationEvidence. Report validation level, confidence with reason and remaining gaps separately. Compile is not play. PlayerInput needs actual production consumption, independent game effect and mutation audit, not delivery or a callback. Distinguish virtual and physical routes, and inspect real bound frames for visual claims.
- A later independent evaluation uses the [freeze and comparison contract](campaign.md). Never adapt a generic harness to a held-out game or alter criteria after observing outcomes.
