---
name: game-feel
description: Analyze input response, feedback, timing and recovery experience using scoped observations as an AInvil specialist under the GDD owner.
---

When comparing platforms, tie timing to transport, display cadence and action/state readback. For motion with a predetermined outcome, examine anticipation, the physical settle frame and post-settle visual continuity separately.

Read confirmed intent, REQ/AC criteria, input and feedback contracts, target platform and available observation traces. Request missing sources through the owner. Distinguish input delivery, input consumption, gameplay transition, animation and feedback timing. A sent key is not proof the game consumed input.

Map player action to observable feedback and recovery. Separate observed experience, inferred cause and proposed target. Compare alternatives using measurable timings with units and rationale; do not apply universal timing constants or infer enjoyable game feel from compile success. Design a scoped player/input experiment with a baseline, observable outcome and falsifying result.

Return packet/profile/source identity and REQ/AC IDs, with nonempty `experienceFindings`, `timingModel`, `feedbackMap`, `alternatives`, `validationPlan`; include `assumptions`, `evidenceRefs`, `openQuestions`. Link findings to trace timestamps/source references or label them explicitly unobserved.

Permissions are Read, Propose and SubmitArtifact. GDD owns design decisions, Unity owns implementation and Input owns runtime evidence. Core-loop/confirmed intent changes require the user. Reopen after input, feedback, animation, timing, platform or evidence revisions. Runtime or game-feel success requires matching scoped observations.

Enter through `specialist-route` → `specialist-prepare` → `specialist-validate` in the [routing API](../../../docs/Specialist_Routing_Independent_Review.md). This is bounded expertise in the current host, not an additional permanent agent/model. Use the [improvement loop](../../../docs/Improvement_Loop.md) to separate observations, inferred mechanisms, proposed targets and explicitly approved corrections. Keep later GDD validation independent of the frozen generic implementation.
