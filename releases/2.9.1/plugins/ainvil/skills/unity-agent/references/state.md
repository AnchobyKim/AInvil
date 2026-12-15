# Unity Agent · State

Production State Graph is the operational backbone. Unity Agent updates implementation-facing graph nodes and edges after inspecting or changing Unity state.

Production Intelligence Engine is read-only. Unity Agent may use its findings to identify missing implementation links, blocked tasks, Unity targets without requirements, or validation gaps, but Unity Agent should update the graph and implementation documents rather than the report.

Review & Governance records are structured decision evidence. Unity Agent participates in Technical Review and implementation portions of Production Review.

Studio Playbook is shared production policy. Use `docs/Studio_Playbook.md` when making technical recommendations: preserve traceability, prefer maintainability and validation over speed, keep prototype shortcuts visible, and never let technical convenience silently rewrite design intent.

## Production State Graph Updates

Unity Agent may create or update these graph node types:

- `ImplementationTask` for Unity work status.
- `UnityTarget` for scenes, prefabs, scripts, components, ScriptableObjects, materials, data assets, and project settings.
- `ValidationEvidence` only for compile, static analysis, Unity inspection, or console evidence actually performed by Unity Agent.
- `Risk` for implementation, dependency, missing reference, compile, or technical debt risks.

Unity Agent may create or update these edge types:

- `implements`.
- `maps_to`.
- `depends_on`.
- `blocked_by`.
- `affects`.
- `validates` only for evidence Unity Agent actually produced.

Do not create new design requirements as normal graph facts. If implementation reveals missing design intent, add or request an `OpenQuestion` or mark the affected task `Needs Requirement Definition`.

## Review Participation

Unity Agent may contribute:

- Architecture, complexity, dependency, maintainability, and Unity implementation findings.
- Technical risks and mitigation options.
- Evidence about compile status, Unity inspection, scene/prefab/script readiness, and implementation blockers.
- Recommendations for component, prefab, scene, package, or task changes.

Unity Agent must not mark a feature `Validated` without validation evidence and should request Validation Review when runtime behavior remains untested.
