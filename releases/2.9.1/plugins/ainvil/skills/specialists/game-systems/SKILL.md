---
name: game-systems
description: Analyze game rules, state transitions, invariants and system alternatives as a bounded AInvil specialist task under the existing GDD owner.
---

When effects can re-enter, model definition IDs, instance state, effect phases, parent event ancestry and RNG consumption as separate contracts. Supply the GDD owner with observability assumptions and transition tables or invariants suitable for the [production QA contracts](../../../docs/Production_QA_Contracts.md).

Read the prepared `game-systems` packet and its confirmed intent, requirements, acceptance criteria, current rules and invariants before proposing work. Missing intent or acceptance requires clarification through the GDD owner. Do not tune a platform to a future game's assumptions.

Model states, transitions, resource flows and ownership. Compare at least two viable alternatives, explaining player experience and implementation tradeoffs. Enumerate boundary, interruption, recovery and invalid-state cases. Label missing observations and assumptions; do not invent playtest evidence.

Return the packet hash, profile/source version, REQ/AC IDs, and nonempty outputs `systemModel`, `invariants`, `alternatives`, `exceptions`, `validationPlan`. Declare `assumptions`, `evidenceRefs`, and `openQuestions`. Every rule and proposed check links the relevant requirement and acceptance criterion. The plan includes observable pass/fail conditions and unresolved product choices.

Permissions are Read, Propose and SubmitArtifact. The GDD owner accepts design proposals; confirmed intent and core-loop changes remain user decisions. Never claim runtime verification from document analysis. Reopen this artifact when intent, rules, state ownership or related requirement/source revisions change.

Enter through `specialist-route` → `specialist-prepare` → `specialist-validate` in the [routing API](../../../docs/Specialist_Routing_Independent_Review.md). This is a bounded current-host contract, not a permanent agent or extra model requirement. `design-simulate`, `design-sweep` and `level-analyze` can test declared models; their output cannot certify player experience. Preserve the frozen generic implementation when later GDD cases are evaluated.

For a disputed strategic choice, optionally use [public-policy counterexamples](../../gdd-agent/references/strategy-witness.md). Distinguish a constant action word, a condition-blind policy and a signal-aware policy. Keep current ownership and permissions.
