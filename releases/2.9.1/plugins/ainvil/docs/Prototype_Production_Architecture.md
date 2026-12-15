# Prototype-to-Production Architecture

## Principle

A prototype is the smallest playable slice of the intended game. Reduce content, polish, and optional behavior; keep the data flow and component ownership that the game will use. Do not generate a second, disposable gameplay implementation merely to reach a quick demo.

## Decide Before Implementation

When the user names a feature without a full specification, AInvil should develop an implementation-ready proposal from the confirmed game vision and existing documents. Spell out the player goal, trigger, rules, state changes, feedback, edge cases, data ownership, Unity structure, authoring workflow, and testable acceptance criteria. Mark inferred player-facing choices `Proposed`; ask the user only when a missing decision would materially change the game or make implementation unsafe. A missing spec is work for AInvil to complete, not a reason to generate a quick hardcoded script.

For each feature, identify:

- **Authored content and tuning:** values or definitions a designer may add or change, such as items, abilities, enemies, rewards, encounter rules, and generator parameters. Give these stable IDs, validation rules, an authoring source, and a Unity asset or documented external data format.
- **Runtime state:** mutable session values such as health, cooldowns, active encounters, and UI state. Keep these separate from authored definitions.
- **Save data:** durable player or world state, with ownership and versioning where persistence is in scope.
- **System invariants:** rules that should remain code because they define behavior rather than content. Do not create a data asset for every constant.

Map each required data definition to the component that consumes it, the prefab or scene that supplies it, and the acceptance criterion that checks it. Reuse existing definitions and components when they satisfy the requirement.

## Authoring Surface

For every value or content family expected to change during development, identify where a designer changes it in Unity. Prefer an existing ScriptableObject asset, prefab override, or serialized Inspector field according to ownership and reuse. Use stable labels, sensible defaults, validation, and clear reference ownership so the editor exposes the intended choices without requiring a code edit. Add a custom Editor only when the ordinary Inspector cannot make a repeated or error-prone authoring task clear; do not build editor tooling for a one-off constant.

Document the authoring steps and the runtime consumer in the Technical Design and Component/Prefab Contract. The first playable should let a designer change a representative value and add a representative definition from the Inspector or Editor, then observe the expected behavior in Play Mode. Missing or invalid required data should give a useful editor or runtime diagnostic rather than silently selecting unrelated defaults.

## Prototype Boundary

The first slice may contain one authored item, one enemy, or one job. That item must use the same definition and runtime path intended for additional items. Placeholder art, audio, and presentation may remain temporary when their owner and replacement condition are recorded. Gameplay data embedded in branches or duplicated scripts is not a prototype shortcut.

If a technical question truly requires an isolated experiment, keep the experiment outside the production runtime path. Record its decision and remove it before the feature is marked implemented. Do not ship or preserve unused experiment code as a placeholder.

## Completion Check

For a content family expected to grow, add or modify a second representative definition through its Inspector or Editor authoring surface and verify that the existing runtime logic works without editing that logic. Validate malformed or missing required data and record the actual Unity validation level. If a second definition is outside the current feature scope, use a temporary test asset and remove that asset after verification; keep the production definition and components.

Mark the feature incomplete when the intended variation requires copying a script, adding a content-name branch, or changing a gameplay constant in code. Document a deliberate exception only when the value is a system invariant or the user has explicitly chosen a different architecture.
