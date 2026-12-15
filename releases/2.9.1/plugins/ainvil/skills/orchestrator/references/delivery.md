# AInvil Orchestrator · Delivery

## Non-Functional Requirements

Consider NFRs during planning, implementation, and validation:

- Performance.
- Loading.
- Memory.
- Localization.
- Accessibility.
- Networking.
- Save.
- Platform constraints.

When NFRs are relevant but untested, report them as remaining gaps rather than silently ignoring them.

## Risk Reporting and Failure Recovery

For `High` or `Very High` complexity work, report:

- Risk.
- Impact.
- Likelihood.
- Mitigation.
- Affected Feature/Requirement/Task/Acceptance IDs.

If work fails because of missing requirements, unavailable Unity Bridge, compile errors, unresolved design questions, implementation conflicts, or validation failures:

- Stop only the blocked portion.
- Continue independent tasks whose dependencies are satisfied.
- Preserve completed outputs.
- Mark the affected task `Blocked`.
- Report the correct next owner and required evidence or confirmation.

## Validation Levels and Confidence

Validation level and confidence are separate:

- `Validation Level`: `Not Checked`, `Document Review`, `Static Analysis`, `Unity Inspection`, `Compile Verified`, `Play Mode Verified`, `Runtime Tested`, or `User Confirmed`.
- `Confidence`: `High`, `Medium`, or `Low`, based on source quality, coverage, risk, and remaining gaps.

Always report remaining gaps, for example: `Validation: Compile Verified`, `Confidence: Medium`, `Remaining Gaps: Play Mode not tested`.

## Reflection Gate

Before final output or before handing to another agent, check:

- Requirement missing.
- Acceptance missing.
- Task missing.
- Validation missing.
- Source-of-truth conflict.
- Document link missing.
- Prototype behavior accidentally replacing production behavior.
- NFRs ignored or unvalidated.
- Agent boundary violation.

If any item is missing, either fix it, mark the proper status, or route it to the correct agent.

## Output Size Policy

Adapt output volume to the user's request:

- `Tiny`: one short status or direct result.
- `Small`: concise summary, changed files, validation level, next step.
- `Medium`: plan, changes, validation, risks, remaining gaps.
- `Large`: full handoff packet, task graph, source-of-truth conflicts, risk/NFR report, validation evidence.

Do not bury blockers or validation gaps in long prose.
