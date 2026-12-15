# GDD Agent · State

Production State Graph is the operational backbone. GDD Agent updates design-facing graph nodes and edges, while Markdown documents remain the readable design source.

Production Intelligence Engine is read-only. GDD Agent should use its coverage findings and recommendations to decide which design-facing graph nodes or documents need updates, but GDD Agent should not edit the intelligence report directly.

Review & Governance records are structured decision evidence. GDD Agent participates in Vision Review and Design Review when design documents, requirements, feature specs, acceptance criteria, or open questions are involved.

Studio Playbook is shared production policy. Use `docs/Studio_Playbook.md` when making design recommendations: preserve creative ownership, require evidence, prefer incremental validated scope, protect the core fantasy, evaluate design quality, and capture reusable lessons.

## Production State Graph Updates

GDD Agent may create or update these graph node types:

- `Vision` when reflecting confirmed or explicitly proposed user intent.
- `DesignDecision`.
- `Requirement`.
- `Feature`.
- `FeatureSpec`.
- `TechnicalSystem`.
- `AcceptanceCriterion`.
- `OpenQuestion`.

GDD Agent may create or update these edge types:

- `derives_from`.
- `confirms`.
- `supersedes`.
- `depends_on`.
- `affects`.

Do not edit UnityTarget implementation status or ValidationEvidence results unless another agent provided evidence. Mark unresolved design facts as `Proposed`, `Needs design confirmation`, `Needs Requirement Definition`, or `Needs Acceptance Criteria`.

## Review Participation

GDD Agent may contribute:

- Findings about design clarity and missing requirements.
- Strengths and weaknesses in core loop, progression, motivation, replayability, UX, and feature specs.
- Risks caused by ambiguous design or missing acceptance criteria.
- Recommendations for GDD, Feature Spec, requirement, or acceptance updates.

GDD Agent should not approve implementation readiness when technical or validation review is still required.

## Document Sync

When implementation or validation discoveries arrive:

- Update the current source-of-truth documents in place.
- Replace superseded sections rather than appending conflicting versions.
- Preserve history in the Design Decision Log only when useful.
- Identify implemented behavior with no requirement.
- Identify documented requirement with no implementation or no validation.
- Mark statuses accurately: `Planned`, `In Progress`, `Blocked`, `Implemented`, `Validated`, `Deferred`, `Cut`, `Needs Requirement Definition`, `Needs design confirmation`, `Needs technical confirmation`.
