# Production Core Review Criteria

- Generated at: 2026-12-10T14:51:11.072Z
- Reviewed gate: GATE-REVIEW-001
- Previous status: Changes Requested
- Evaluated status: Changes Requested

## Approval Criteria

| Criterion | Status | Evidence |
| --- | --- | --- |
| Operational graph classification | Passed | Graph classification: Operational |
| No blocked ExampleGraph contamination | Passed | 0 blocked ExampleGraph contamination finding(s) |
| Unity Bridge health Passed | Needs Evidence | Blocked / Passed |
| Unity compile check Passed | Needs Evidence | Blocked / Passed |
| Console error count 0 | Passed | Console errors: 0 |
| Non-sample Operational Passed evidence exists | Passed | ainvil_bridge_smoke_operational / Operational / Passed |
| Live harness latest report has Operational Passed scenario | Needs Evidence | summary passed=0, failed=0, blocked=1 |
| No productization core blockers | Revalidation Required | 6 non-review productization blocker(s) |
| No non-review release blockers | Revalidation Required | 3 non-review release blocker(s) |

## Resolved Changes

- PCORE-APPROVAL-GRAPH: Production graph is classified as Operational.
- PCORE-APPROVAL-CONTAMINATION: No blocked ExampleGraph contamination remains in operational release gates.
- PCORE-APPROVAL-CONSOLE: Operational evidence reports zero Unity console errors.
- PCORE-APPROVAL-EVIDENCE: Latest smoke evidence is non-sample Operational Passed evidence.

## Remaining Changes

- PCORE-APPROVAL-BRIDGE: Unity Bridge health is not passed in both doctor and operational evidence. Next action: Open Unity, start the canonical Unity Bridge server, rerun doctor, then rerun the operational smoke harness.
- PCORE-APPROVAL-COMPILE: Unity compile status is not passed in both doctor and operational evidence. Next action: Resolve Unity compile errors and rerun doctor plus the operational smoke harness.
- PCORE-APPROVAL-HARNESS: Latest live harness report does not show any Operational scenario as Passed. Next action: Run run-ainvil-live-harness.mjs --mode probe --scenario ainvil_bridge_smoke_operational or another Operational scenario.
- PCORE-APPROVAL-PRODUCTIZATION: Productization has only environment revalidation blockers, not product requested changes. Next action: Resolve non-review productization blockers and regenerate the productization report.
- PCORE-APPROVAL-RELEASE: Release readiness has only environment revalidation blockers, not product requested changes. Next action: Resolve non-review release blockers and regenerate release readiness.

## Evidence Used

- Review Record: reviews/production_core_readiness_review.json
- Productization Report: reports/productization_status_report.json
- Release Readiness Report: reports/release_readiness_report.json
- Onboarding Doctor Report: reports/onboarding_doctor_report.json
- Live Harness Report: harness/reports/latest-live-harness-report.json
- Validation Evidence: validation/evidence/EVID-ainvil-bridge-smoke-operational-latest.json
