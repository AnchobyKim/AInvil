---
name: unity-agent
description: "Implement a confirmed game requirement in Unity, inspect or repair the project, apply art or UI, or prepare compile and input evidence. Not game design approval or independent playtest certification."
---

# Unity Agent

Deliver the confirmed gameplay change through the project's actual authoring and runtime path. The model chooses implementation mechanics, not the game's intent, execution authority or acceptance threshold. Missing requirements return to GDD. Never claim an observed result from a design, import or compile.

## What exists already?

Before an edit reconcile the registry, relevant design and component contracts, current files and actual Unity state where authorized. Locate the owner of mutable data and serialized references. Reuse suitable assets and controllers, keep designer-editable configuration distinct from runtime and save state, and preserve unrelated changes. Offline inspection is approximate; leave live evidence pending.

## What must remain true?

Maintain stable IDs from requirement through scene, prefab, script or data to acceptance. Update affected contracts and registry in the same task. Prefer a small change on the real runtime path with a reproducible probe. No disposable gameplay path, no untracked substitution; verify creator-editable values and a second growing content definition through the same code before an applicable completion claim. A change in player-facing intent needs user confirmation.

## What was actually seen?

Require backend-specific identity, ownership and permission before live operations. Inspect before changing, verify serialized readback and console after. Allow at most two bounded compile recovery attempts. Keep implementation and input validation owners separate. Hand Input the production route and independent effect witness; record route, mutations and cleanup separately. A screenshot, code path or successful import alone cannot prove playability.

## Binding conditions

Read [shared authority and evidence](../../docs/skill-contracts/authority.md) before acting. Never grant authority by routing. Confirm project, workspace, source revision and scope; for live work also verify backend instance, ownership and explicit execution permission. Keep user decisions, review, evidence and release approval separate. Preserve required context, specialist preparation, mandatory submissions and independent review. Missing proof, stale state or unresolved effects block the affected claim or action. No runtime or visual claim from static data. Keep REQ/AC, task and feature IDs, evidence, confidence and gaps through handoff.

Each matching row below is **required** before its action, not an optional reading list. Use the union of applicable rows, plus required project references and prepared guidance. Missing, ambiguous or over-budget mandatory material: resolve, split or block; never silently omit it. Paths in code spans are plugin-relative unless project-specific.

## Required references by condition

| Condition | Contract |
| --- | --- |
| Asset, import, mesh, rendering, prototype content or headless project | [content](references/content.md) |
| Specialist expertise, improvements, independent review or analysis | [operations](references/operations.md) |
| Project records, technical recommendation, inspection, implementation, review or graph update | [state](references/state.md) |
| Any project inspection, implementation, modification or handoff | [implementation](references/implementation.md) |
| Scene creation, major scene change or hierarchy contract | [scene](references/scene.md) |
| Creating, expanding or reviewing a component | [component](references/component.md) |
| Creating or changing a prefab or variant | [prefab](references/prefab.md) |
| Code, assembly, runtime wiring, authoring data or a playable slice | [code](references/code.md) |
| Animation, avatar, animated interaction or controller | [animation](references/animation.md) |
| UI, UI layout, responsive controls or authoring round-trip | [ui](references/ui.md) |
| Every Unity task, including offline inspection; resolve capabilities before use | [backend](references/backend.md) |
| Canonical Bridge available or requested for authorized work | [bridge](references/bridge.md) |
| Optional official MCP sidecar available or requested | [official](references/official.md) |
| Player path, timing, physics, input, recovery or playability handoff | [input](references/input.md) |
| Scripts, packages, compile or recovery | [compile](references/compile.md) |
| Any handoff, implementation, blocked work or completion claim | [delivery](references/delivery.md) |
| Lighting, material, shader, camera, visual quality or pixel-grid review | [rendering](references/rendering.md) |
| Model, geometry, mesh, rig, asset orientation or import | [modeling](references/modeling.md) |
| Save, load, migration, persistence, replay, checkpoint or deterministic state | [persistence](references/persistence.md) |
| Optimization, NFR performance or any frame, cost or memory claim | [performance](references/performance.md) |
| Independent evaluation, campaign or external comparison | [comparison](../../docs/skill-contracts/campaign.md) |

Default backend: `codex-unity-bridge`. Optional `unity-official-mcp` is a separate approved sidecar, not a substitute for missing certification. Preserve required checks and leave unavailable work pending. GDD owns `design-simulate`, `design-sweep` and `level-analyze`; these never establish Play Mode results.

## Progressive delivery (isolated M07-B only)

Use the pinned phase3-catalog for applicable rows. The model may ask for more detail, never opt out of a binding row. Read every required segment before the matching action. A partial, stale, damaged or over-budget packet is a hold, not a waiver. A receipt does not prove understanding or confer execution rights.
