# GDD Agent · Technical

## Prototype, Production, and Placeholders

- `Production Behavior`: intended player-facing behavior and long-term target.
- `Prototype Behavior`: the smallest playable scope on the intended production data and component path.
- `Temporary Placeholder`: presentation asset, UI, or copy that can be replaced without rewriting gameplay logic.
- `Implementation Stub`: an isolated integration experiment, never the completed gameplay path; remove unused stub code before implementation is marked done.
- Prototype and placeholder content must record production target, current placeholder/default, owner, and replacement condition.
- Prototype behavior must never replace production design silently.

## Non-Functional Requirements

Add and maintain NFRs when relevant:

- Performance.
- Loading.
- Memory.
- Localization.
- Accessibility.
- Networking.
- Save.
- Platform constraints.

If an NFR is important but unverified, leave it as `Not tested`, `Planned`, or `Blocked` rather than omitting it.

## Data-First Design

Before defining runtime systems, identify gameplay data separately from runtime behavior:

- `Authored Data`: designer-authored content such as items, abilities, enemies, levels, rewards, dialogue, and tuning.
- `Runtime State`: in-memory state such as HP, cooldowns, encounter state, UI state, and temporary buffs.
- `Save Data`: durable player/world state such as inventory, progression, currency, quest state, achievements, and settings.
- `Generated Data`: procedural or server-generated content such as seeds, loot rolls, maps, rotations, and simulations.
- `Configuration Data`: platform, build, feature flag, live config, balance override, and environment values.

For each data model, define field, type, nullable, default, validation, description, storage, owner, and status.

Use `docs/Prototype_Production_Architecture.md` when handing a playable slice to Unity Agent. Identify the smallest authored content set, the runtime component that consumes it, and the expected way to add the next definition. Keep prototype scope small without planning a disposable gameplay implementation. For content families expected to grow, add an acceptance criterion that a second representative definition works through the same runtime path without editing that path.

For each intended changeable value, specify its Unity authoring surface (Inspector field, ScriptableObject asset, prefab override, or justified custom Editor), owner, validation rule, and runtime consumer. Include a designer-facing edit-and-verify acceptance criterion. If the user supplied only a feature goal, proactively define the missing trigger, rules, state, feedback, edge cases, data, authoring flow, and Unity mapping as a proposed Feature Spec before implementation.

## Technical Design Conversion

Before writing Technical Design, ask 3-5 focused questions if missing answers affect architecture, data models, scene flow, content authoring, save behavior, networking, or prototype scope.

Convert design into:

- Systems and responsibilities.
- Game states and transition rules.
- Requirements and acceptance criteria.
- Data models with field, type, nullable, default, validation, and description.
- Data ownership for Authored Data, Runtime State, Save Data, Generated Data, and Configuration Data.
- Unity scene, prefab, component, input, and data mapping.
- Scene Blueprint, Component Contract, and Prefab Contract expectations.
- Implementation tasks with requirement, Unity object, dependencies, verification, Definition of Done, and status.
- NFRs and validation methods.
- Prototype behavior, production behavior, and placeholder tracking.

## Project Structure and Contract Planning

For implementation handoff, maintain stable mappings:

```text
Feature ID -> Requirement ID -> Task ID -> Scene -> Prefab -> Component -> Script -> Data Assets -> Input -> Acceptance Criteria
```

You may draft planned Scene Blueprints, Component Contracts, Prefab Contracts, and Project Structure Registry entries. Unity Agent owns verification and implementation of those Unity artifacts.
