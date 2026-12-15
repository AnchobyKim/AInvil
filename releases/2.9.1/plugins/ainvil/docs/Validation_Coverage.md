# Validation Coverage

Related requirements: `REQ-AINVIL-VAL-001` through `REQ-AINVIL-VAL-003`.

`core/validation-coverage.mjs` interprets recorded evidence conservatively. It does not execute Unity or change historical evidence.

## Inspect Existing Records

```powershell
node plugins/ainvil/cli/ainvil-cli.mjs evidence-coverage
node plugins/ainvil/cli/ainvil-cli.mjs evidence-coverage --json
```

The command reads the current workspace manifest and reports project identity, observed scope, input routes, runtime-gate eligibility and limitations.

## Scope and Limits

| Scope | Meaning |
| --- | --- |
| Compile | Compile-level evidence; no runtime conclusion |
| RuntimeState | Passed runtime-level evidence with recorded Play Mode entry and runtime checks |
| Unverified | The current structural assessment cannot establish successful runtime behavior |

`DirectMethod`, `UiEvent`, `EditorEvent` and `BridgeCallback` describe recorded execution routes. They do not certify production input consumption. `playerInputVerified` remains false in assessment version 1.0.0; actual input-path adapters and effect probes are a subsequent milestone.

Source hashes and mutations are not audited yet. `sourceStateVerified` is false and `mutationAudit` is NotRecorded. A matching project path is not proof that old evidence tested the current code.

## Release Gate

Compile smoke is no longer used as Operational Play Mode proof. The gate selects eligible primary `-latest.json` runtime evidence from the current project's records and reports its scope and exact evidence path. Archived success siblings cannot substitute for a failed/blocked primary record. Missing or contradictory compile and compile-safety evidence blocks release.

The general runtime gate can accept hook-driven runtime state tests. It does not claim that player-input acceptance criteria passed. Requirements and acceptance conditions still determine whether an additional player-input scenario is necessary.

New live harness outputs include a `coverage` object using `schemas/validation_coverage.schema.json`. Existing evidence remains unchanged; the read-only CLI computes an assessment when needed. The evidence validator recomputes any stored assessment to detect unsupported claims.

## Regression Checks

```powershell
node --test plugins/ainvil/tests/validation-coverage.test.mjs
```

Tests cover compile-only false passes, entry-only runs, incorrect projects, lifecycle-only checks, failed nested checks, stale success fallback, hook coverage, contradictory safety records and compatibility with retained real evidence.
