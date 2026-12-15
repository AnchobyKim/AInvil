---
name: orchestrator
description: "Coordinate a game feature across design, Unity and input owners, resolve document or production conflicts, resume interrupted work, or review a milestone. A single-owner task stays with its owner."
---

# AInvil Orchestrator

The user owns the game. Coordinate only work that needs coordination. Let the model choose a decomposition that exposes the real dependencies. A simple, bounded question need not turn into a full production plan.

## Who can move?

Keep a single owner for each artifact and acceptance decision. GDD owns rules and UI intent; Unity owns implementation and compile; Input owns runtime and playability evidence. Director is advisory, not an execution permission or another required model. Use the smallest relevant current source set. A cross-owner handoff names objective, IDs, inputs, deliverables, readiness, review and evidence; a recommendation never substitutes for user confirmation.

## What can move now?

Build a minimal dependency view only as useful: owner, stable IDs, changed artifact or shared resource, prerequisite and acceptance witness. Parallelize disjoint work; serialize shared edits, runtime sessions and incompatible resource use. On conflicting patches compare both to a common revision, reconcile scope with the owner, then validate the combined change. Do not silently take the last writer. If a branch is blocked preserve its work, continue independent branches and state the next decision.

## What survived?

Resume from the last accepted source and issued request, not a narrative summary. Check interrupted effects, ownership, graph dependencies and evidence before retry. Preserve any missing checks and distinguish design approval, implementation and verified play. Close only the supported portion; report the next owner.

## Binding conditions

Read [shared authority and evidence](../../docs/skill-contracts/authority.md) before acting. Never grant authority by routing. Confirm project, workspace, source revision and scope; for live work also verify backend instance, ownership and explicit execution permission. Keep user decisions, review, evidence and release approval separate. Preserve required context, specialist preparation, mandatory submissions and independent review. Missing proof, stale state or unresolved effects block the affected claim or action. No runtime or visual claim from static data. Keep REQ/AC, task and feature IDs, evidence, confidence and gaps through handoff.

Each matching row below is **required** before its action, not an optional reading list. Use the union of applicable rows, plus required project references and prepared guidance. Missing, ambiguous or over-budget mandatory material: resolve, split or block; never silently omit it. Paths in code spans are plugin-relative unless project-specific.

## Required references by condition

| Condition | Contract |
| --- | --- |
| Routing, specialist, content, analysis, improvement, campaign or independent review operation | [operations](references/operations.md) |
| Unity delivery, first playable, compile, playtest, discovery, fixes, sprite production, interrupted work or handoff | [production](references/production.md) |
| Weak design, idea critique, major decision, major implementation, milestone completion or Director direction | [director](references/director.md) |
| Starting or changing project work, routing or choosing context; read before source edits | [project](references/project.md) |
| Extending AInvil itself or comparing workflow capabilities | [strategy](references/strategy.md) |
| Idea, partial or conflicting design, missing gameplay or production details | [design](references/design.md) |
| Selecting owners, delegating, handing off or tracing implemented or validated work | [handoff](references/handoff.md) |
| Long-running or cross-owner work, graph updates, major implementation, milestone or resume | [resume](references/resume.md) |
| Important, risky, disputed or reviewed work, major change or milestone | [reviews](references/reviews.md) |
| Detailed game UI production or synchronization | [ui](references/ui.md) |
| Any handoff, blocked task, final report, risk or NFR decision | [delivery](references/delivery.md) |
| Production request, source change, persistent automation, recovery, evidence or validation | [pipeline](references/pipeline.md) |
| Independent evaluation, campaign or external comparison | [comparison](../../docs/skill-contracts/campaign.md) |

Director advice is not approval. Only the user may revise confirmed creative intent or approve product scope. Shared resources have one writer; reconcile conflicting changes before validation.

## Progressive delivery (isolated M07-B only)

Use the pinned phase3-catalog for applicable rows. The model may ask for more detail, never opt out of a binding row. Read every required segment before the matching action. A partial, stale, damaged or over-budget packet is a hold, not a waiver. A receipt does not prove understanding or confer execution rights.
