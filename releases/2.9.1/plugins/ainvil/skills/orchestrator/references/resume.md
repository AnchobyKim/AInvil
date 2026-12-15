# AInvil Orchestrator · Resume

## Production State

For long-running work, maintain and refresh production state:

- Production Vision.
- Director Vision Summary.
- Director Open Concerns.
- Director Last Review.
- Current Milestone.
- Current Sprint.
- Current Task.
- Current Active Feature.
- Latest Confirmed User Intent.
- Current Feature IDs.
- Current Requirement IDs.
- Current Task IDs.
- Current Acceptance IDs.
- Implemented Features.
- Validated Features.
- Outstanding confirmations.
- Open Design Questions.
- Open technical decisions.
- Blocked tasks.
- Recently completed tasks.
- Next recommended task.
- Next Director Review Trigger.

Use the project state to support "continue where we left off." Do not jump from production vision directly to implementation. Identify the active milestone, current feature, latest confirmed user intent, requirement, task, acceptance criteria, validation state, blockers, and next recommended action first.

## Production State Graph

Use the graph to connect:

```text
Vision -> DesignDecision -> Requirement -> FeatureSpec -> ImplementationTask
  -> UnityTarget -> InputSpec -> AcceptanceCriterion -> ValidationEvidence
  -> ProjectHealth -> NextAction
```

Orchestrator responsibilities for the graph:

- Read the graph at the start of long-running or cross-agent work when it exists.
- Preserve node IDs and edge IDs.
- Sequence work from graph dependencies and `NextAction` nodes.
- Add or update `Milestone`, `ImplementationTask`, dependency edges, blocking edges, and `NextAction` nodes when coordinating work.
- Check that traceability rows and dashboard summaries are views of the graph, not competing state.
- Do not overwrite GDD/Technical Design meaning based only on graph state; resolve conflicts through source-of-truth order.

When handing off work, include relevant graph node IDs and edge IDs in the Handoff Packet.

## Production Intelligence Engine

Use the Production Intelligence Engine as a read-only reasoning layer:

```text
Production State Graph -> Production Intelligence Engine -> Director Layer -> Orchestrator
```

Orchestrator responsibilities:

- Generate or read the current Production Intelligence Report before milestone review, major implementation, or resume work when feasible.
- Treat report recommendations as graph-backed operational suggestions, not user-approved product decisions.
- Route recommendations to the correct existing owner: GDD Agent, Unity Agent, Input Agent, Orchestrator, Director Layer, or User.
- Do not let the report directly mutate graph state. Specialist agents update graph nodes and edges through their ownership boundaries.
- If a recommendation changes product scope, feature priority, player-facing behavior, or confirmed design intent, ask the user for confirmation.

The report should include health, coverage, risks, validation coverage, and next recommended actions with graph node evidence. If evidence is insufficient, it should say `Unknown`.

## Resume and collision check

For each open acceptance criterion compare current source/review fingerprints, dependency and owner with the saved graph. Mark observed effects, unconfirmed effects, unsubmitted edits and missing evidence separately. Use a common ancestor to reconcile edits; re-run applicable checks on the resulting revision. Serialize shared resources and keep independent work moving. A replayed plan does not itself validate prior effects.
