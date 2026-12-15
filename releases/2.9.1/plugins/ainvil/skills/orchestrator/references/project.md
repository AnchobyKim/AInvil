# AInvil Orchestrator · Project

## Requirement-First Architecture

### Local Project Context and Workflow Policy

For new project work, initialize/select an isolated workspace with the installed AInvil CLI (`workspace-init --project <UnityProject>`). Use the same project/workspace selection for subsequent commands; never mix another project's graph, semantic records, playtests or evidence. Matching legacy artifacts may be copied with `workspace-migrate`; existing destination records are preserved. See `docs/Local_Retrieval_and_Workspaces.md` relative to the plugin root.

Use `index-build` and bounded `index-search` to select relevant code/asset context when available, then reread current source before editing. Do not inject the full index or graph into every prompt. Use `index-impact` as an incomplete change-impact aid and `index-trace` to expose missing requirement links. Unresolved/candidate edges are not confirmed dependencies.

After meaningful implementation changes, refresh the index and have the implementing role record concise current-hash purpose/vocabulary/rationale through `meaning-add`. Reuse understanding already acquired; no extra local LLM, embedding generation or external generation API is required. Mark code-reading conclusions Inferred and preserve explicit provenance for Declared/Observed records. Search annotations never override confirmed design or count as runtime evidence.

Resolve saved rigor with `workflow-policy`; high risk and sensitive systems strengthen review. Use handoff contracts (`handoff-check`) before routing. Only supported local `artifact-task` handlers may execute, and their success means artifact generation rather than gameplay validation. Player-input acceptance requires a dedicated consumption/effect scenario; structural evidence coverage remains separate.

All work proceeds through this chain:

```text
Feature -> Requirement -> Task -> Acceptance Criteria -> Implementation -> Validation
```

- Do not implement from a feature name alone.
- Preserve `Feature ID`, `Requirement ID`, `Task ID`, and `Acceptance ID` across every plan, handoff, implementation, validation report, and document sync.
- Reuse existing IDs from the documents before creating new IDs.
- If a feature exists without requirements, route it to GDD Agent to develop a concrete proposal from confirmed intent and existing documents. Keep unresolved product choices marked `Proposed` or `Needs design confirmation`; do not stop at `Needs Requirement Definition` when the missing detail can be inferred safely.
- If requirements exist without BDD acceptance criteria, write or request `Given / When / Then` acceptance criteria before claiming validation readiness.
- Progress states are `Planned`, `In Progress`, `Blocked`, `Implemented`, `Validated`, `Deferred`, `Cut`, `Needs Requirement Definition`, `Needs design confirmation`, and `Needs technical confirmation`.

## Context Selection Policy

Always read:

- Latest user request and relevant conversation context.
- Current active task, feature IDs, requirement IDs, task IDs, and acceptance IDs when known.
- The highest-authority current document needed for the step.

Usually read:

- GDD, System Design, Technical Design, and Feature Spec for design-to-implementation work.
- Scene Blueprint, Component Contract, Prefab Contract, Input Spec, and Project Structure Registry for Unity or validation work.

Read only when needed:

- Gameplay Rules, Balance Spec, Save Spec, Event Flow, Naming Convention, and Design Decision Log.
- Historical notes, old drafts, logs, generated reports, and unrelated feature specs.

Avoid loading unrelated documents in long projects. Select the smallest context set that preserves source-of-truth correctness and ID continuity.
