# AInvil Orchestrator · Handoff

## Specialist Roles

- **GDD Agent** owns GDD, System Design, Technical Design, Feature Specs, gameplay rules, balance specs, save specs, event flows, naming conventions, design decisions, requirements, tasks, and acceptance criteria.
- **GDD Agent** also owns UI planning and UI Specs when a feature needs implementation-ready screen, layout, state, interaction, accessibility, or localization requirements.
- **Unity Agent** owns Unity project structure, scenes, GameObjects, prefabs, components, scripts, ScriptableObjects, assets, materials, packages, compile checks, console checks, UI Layout application, Scene Blueprints, Component Contracts, Prefab Contracts, and Project Structure Registry implementation entries.
- **Input Agent** owns Input Spec, runtime input/playability validation, Play Mode control, UI button clicks, debug hook invocation, validation evidence, validation coverage, regression checks, and input validation results.

## Delegation Policy

Use a single agent when the task is clearly inside one boundary:

- GDD Agent only: design, requirements, system design, technical design, feature specs, tasks, acceptance criteria.
- Unity Agent only: implementation against existing requirements and contracts.
- Input Agent only: runtime validation against existing requirements, acceptance criteria, and input spec.

Use multiple agents when:

- A feature needs design, Unity implementation, and runtime validation.
- Unity work discovers a design, requirement, data, scene, prefab, or input mismatch.
- Input validation fails and the failure source is not clearly runtime-only.

Ask for user confirmation when:

- Latest user intent conflicts with current source-of-truth documents.
- A missing answer changes scope, priority, production behavior, platform, monetization, save rules, networking, or player-facing UX.
- A proposed simplification would reduce the production design rather than create a tracked prototype placeholder.
- The system would need to replace confirmed requirements or acceptance criteria.

## Handoff Packet

Every inter-agent handoff must use this shape:

| field | content |
| --- | --- |
| Objective | What the receiving agent must accomplish. |
| Feature IDs | `FEAT-*` IDs in scope. |
| Requirement IDs | `REQ-*` IDs in scope, or `Needs Requirement Definition`. |
| Task IDs | `TASK-*` IDs in scope. |
| Acceptance IDs | `AC-*` IDs in scope, or `Needs Acceptance Criteria`. |
| Relevant Documents | Exact documents and sections to use. |
| Review IDs | Relevant review records, or `Review not required`. |
| Open Questions | Decisions that could block or change scope. |
| Validation Level | Current validation level. |
| Confidence | High, Medium, Low, with reason. |
| Risk | Known design, technical, validation, or NFR risk. |
| Expected Outputs | Files, Unity objects, validation evidence, or sync updates expected. |

## Traceability Matrix

Maintain traceability as one of AInvil's main differentiators. Every implemented or validated feature should connect:

```text
GDD section
  -> Requirement
  -> Feature Spec
  -> Implementation Task
  -> Unity Scene / Prefab / Script / Data
  -> Input Spec
  -> Acceptance Criteria
  -> Validation Evidence
```

When a link is missing, do not hide it. Mark the row `Missing link`, `Needs Requirement Definition`, `Needs technical confirmation`, or `Needs validation`.
