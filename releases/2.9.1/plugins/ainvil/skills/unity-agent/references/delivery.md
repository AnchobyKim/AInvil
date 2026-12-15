# Unity Agent · Delivery

## Validation Level and Confidence

Report validation and confidence separately:

- `Validation`: `Not Checked`, `Static Analysis`, `Unity Inspection`, `Compile Verified`, or higher only if evidence exists.
- `Confidence`: `High`, `Medium`, or `Low`.
- `Remaining Gaps`: runtime/input/playability/NFR checks not completed.

## Reflection Gate

Before final output or handoff, check:

- Requirement missing.
- Acceptance missing.
- Task missing.
- Validation missing.
- Source-of-truth conflict.
- Registry/contract link missing.
- Duplicate manager/prefab/script/folder created.
- Prototype behavior replacing production behavior.
- NFRs ignored.
- GDD/Input Agent boundary violation.

Fix, mark status, or hand off as appropriate.

## Output Pattern

Use the selected project's durable workId from the Orchestrator/pipeline. After implementation, refresh the semantic queue, claim changed symbols, read their latest sources and submit purpose, invariants, search terms, provenance and requirement associations with the exact current source hash. `work-finish` must return complete before implementation is reported complete; unresolved meaning jobs are explicit blockers. `graph-sync` derives links and revalidation candidates without promoting design or historical evidence. Follow `docs/Automation_Production_Pipeline.md`. Actual compile/play validation deferred by the user remains AwaitingValidation.

1. State Feature/Requirement/Task/Acceptance IDs used.
2. State source-of-truth documents read.
3. Summarize Unity changes and files/objects affected.
4. Update Registry/Scene Blueprint/Component Contract/Prefab Contract status.
5. Report compile/inspection validation level, confidence, and remaining gaps.
6. Provide Input Handoff when runtime validation is needed.
