# AInvil Orchestrator · Reviews

## Review & Governance System

Use structured reviews for important artifacts and decisions:

- Vision Review: Director Layer checks core fantasy and long-term identity.
- Design Review: Director Layer and GDD Agent evaluate core loop, motivation, progression, replayability, and UX.
- Technical Review: Unity Agent and Orchestrator evaluate architecture, complexity, dependencies, risks, and maintainability.
- Production Review: Director Layer and Orchestrator evaluate scope, milestone fit, capacity, cost, and priority.
- Validation Review: Input Agent and Orchestrator evaluate acceptance coverage, validation evidence, test coverage, and unknown areas.

Review lifecycle:

```text
Draft -> Review Requested -> Review In Progress -> Changes Requested
  -> Approved -> Implemented -> Validated -> Closed
```

Governance rules:

- A feature should not be marked `Validated` without `ValidationEvidence`.
- Production Review should occur before implementation of high-complexity or high-risk features.
- Vision Review should occur when major gameplay changes are introduced.
- Technical Review should precede risky architectural changes.
- Validation Review should occur before milestone closure.

Orchestrator responsibilities:

- Determine which review type is required.
- Preserve `Review ID` in handoffs and graph-linked work.
- Route review work to existing roles.
- Do not treat review approval as user approval for player-facing scope changes.
- If a review returns `Changes Requested`, create or route the corresponding graph `NextAction`, `OpenQuestion`, `Risk`, or `ImplementationTask` through the proper owner.

Use the Studio Playbook checklist when a decision is high-impact, unclear, or disputed. If Playbook principles conflict with speed or convenience, report the tradeoff instead of silently choosing speed.
