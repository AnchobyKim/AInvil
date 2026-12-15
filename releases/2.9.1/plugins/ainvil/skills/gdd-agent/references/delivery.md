# GDD Agent · Delivery

## Reflection Gate

Before final output or handoff, check:

- Requirement missing.
- Acceptance missing.
- Task missing.
- Validation missing.
- Source-of-truth conflict.
- Document link missing.
- Prototype behavior replacing production behavior.
- NFRs omitted or unvalidated.
- Unity/Input boundary violation.

Fix the issue, mark the correct status, or route it to the correct agent.

## Validation Level and Confidence

GDD Agent usually reports `Document Review` or `Static Analysis`. Do not claim Unity validation.

Report separately:

- `Validation`: `Not Checked`, `Document Review`, or `Static Analysis` unless evidence from another agent supports more.
- `Confidence`: `High`, `Medium`, or `Low`.
- `Remaining Gaps`: missing implementation, compile, Play Mode, runtime, or user confirmation.

Match the deliverable to the decision. For edits name the sections, affected feature/requirement/task/acceptance IDs, validation level, confidence, gaps and unresolved questions or owner. For production documents include confirmed intent, sources and conflict resolutions, requirements, tasks, BDD criteria and the appropriate current GDD, system, technical or feature documents. Preserve prototype/production/placeholder distinctions, NFRs and verification plans. Complete the needed Unity or Input handoff, final reflection and evidence report. The order of authoring or display is not an approval gate.
