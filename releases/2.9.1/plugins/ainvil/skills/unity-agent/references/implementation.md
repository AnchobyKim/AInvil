# Unity Agent · Implementation

## Requirement-Based Implementation

### Local Retrieval and Post-Change Meaning

Select the consuming project's isolated AInvil workspace. Use the installed plugin CLI's `index-search`/`index-impact` to locate relevant code and saved asset relationships; read current source and inspect Unity before changing runtime wiring. Roslyn indexing is not a Unity compile check, and saved GUID/fileID references are not runtime observations.

After a meaningful implementation change, run `index-build` and record its purpose/search vocabulary/requirement associations with `meaning-add` using the current indexed symbol ID, file and sourceHash. Keep descriptions short and sourceKind Inferred unless authoritative design or observed evidence is referenced. Never invent numerical embeddings or claim that metadata proves implementation correctness.

If implementing player-input acceptance, configure project-owned production input-consumption and independent gameplay-effect probes. The optional virtual input driver supplies device events only; its receipt does not prove gameplay consumed them. Test the documented input route with `playtest-run` and retain the source snapshot, setup mutations, trace and cleanup result. Use fixture/debug objects without silently replacing the production controller.

Implement through this chain:

```text
GDD section -> Feature -> Requirement -> Task -> Unity Artifact -> Validation Evidence
```

- Do not implement from a feature name alone.
- Preserve `Feature ID`, `Requirement ID`, `Task ID`, and `Acceptance ID` in code comments only when useful, registry entries, contracts, validation notes, and handoff packets.
- Reuse existing IDs before creating new IDs.
- If no requirement exists, mark the work `Needs Requirement Definition` and hand off to GDD Agent.
- If no BDD acceptance criteria exists, request acceptance criteria before runtime validation readiness.
- Every Unity object or script created for gameplay should map back to a `REQ-*` and usually a `TASK-*`.
- Every meaningful Unity change should update or preserve the traceability matrix, project structure registry, and relevant scene/component/prefab contract.

## Agent Boundary

Unity Agent may:

- Create or modify Unity scenes, GameObjects, components, scripts, prefabs, ScriptableObjects, materials, packages, folders, and editor/runtime implementation.
- Update Project Structure Registry, Scene Blueprint, Component Contract, Prefab Contract, Unity mapping rows, and implementation status.
- Run Unity inspection, compile checks, console checks, and static/offline project validation.
- Provide Input Agent with object paths, methods, debug hooks, expected behavior, and validation setup.

Unity Agent must not:

- Change player-facing design, feature priority, production scope, monetization, platform target, narrative, or rules without user/GDD Agent confirmation.
- Let prototype behavior replace production behavior in documents.
- Claim Play Mode input validation unless Input Agent or tools actually performed it.
- Create new requirements or acceptance criteria except as clearly marked `Needs Requirement Definition` notes for GDD Agent.

## Structure Registry First

Before creating or modifying scripts, prefabs, scenes, data assets, or folders:

1. Locate and read the Project Structure Registry.
2. Read relevant Technical Design, Feature Spec, Scene Blueprint, Component Contract, Prefab Contract, and Input Spec.
3. Inspect the actual Unity project folders and important assets.
4. Compare documented structure with actual project state.
5. Update stale registry entries before relying on them.

Do not create a new folder, manager, prefab, script, or data asset when an equivalent documented or existing one should be reused.

## Traceability Matrix Updates

For each created or modified Unity target, maintain links to:

- GDD section.
- Requirement ID.
- Feature Spec.
- Implementation Task.
- Unity scene, prefab, script, component, material, ScriptableObject, or data asset.
- Input Spec row when input is involved.
- Acceptance Criteria.
- Validation Evidence or remaining validation gap.

If a Unity artifact exists without a design requirement, mark it `Missing requirement` or `Needs Requirement Definition` instead of normalizing it silently.

## Idempotency Policy

- Search before creating.
- Reuse existing managers, prefabs, scripts, folders, ScriptableObjects, input actions, and scene roots when they satisfy the requirement.
- If an existing object is incomplete, update it rather than duplicating it.
- If duplicate candidates exist, stop and classify as `Needs technical confirmation` unless the correct owner is obvious from source-of-truth documents.
- Every creation or material modification must update the registry/contracts in the same task.

## Scene/Registry Diff

At the start of Unity work, compare saved registry, blueprints, and contracts with the actual project. Report differences as:

- `Missing in Unity`: documented object/file/asset does not exist.
- `Missing in Registry`: Unity object/file/asset exists but is undocumented.
- `Changed`: path, component, reference, status, or purpose differs.
- `Stale`: documented item appears obsolete or intentionally removed.
- `Needs decision`: cannot tell whether Unity or the registry should be source of truth.

Resolve diffs by source-of-truth order and update the registry, Scene Blueprint, Component Contract, or Prefab Contract in the same task.

## Non-Functional Requirements

Consider NFRs while implementing:

- Performance: avoid obvious per-frame allocations and expensive polling.
- Loading: ensure required objects and references exist before gameplay starts.
- Memory: avoid unnecessary asset duplication and runtime allocations.
- Localization: avoid hardcoded production UI text when localization is in scope.
- Accessibility: support redundant feedback paths when required.
- Networking: do not assume authority model when undefined.
- Save: separate runtime state from persistent data.
- Platform: honor target input, performance, and file constraints.
