# Local Retrieval and Project Workspaces

Requirements: `REQ-AINVIL-WORKSPACE-001/002`, `REQ-AINVIL-INDEX-001/002`, `REQ-AINVIL-SEARCH-001/002`.

## Setup and Isolation

Run from the repository root:

```powershell
node plugins/ainvil/cli/ainvil-cli.mjs workspace-init --project "E:/games/MyGame"
node plugins/ainvil/cli/ainvil-cli.mjs workspace-check --project "E:/games/MyGame"
```

`--project` selects `<project>/.ainvil`; `--workspace <directory>` overrides the operational directory. `AINVIL_PROJECT_PATH` and `AINVIL_WORKSPACE` provide equivalent environment selection for direct scripts. The manifest binds a store to one project. Selecting another project with that store is rejected. With no selection, existing legacy plugin-local storage remains available for compatibility.

Operational state, reports, reviews, evidence, index, playtests, memory and execution histories resolve under the selected workspace. Package code, skills, schemas and templates remain shared. New projects get an empty proposed vision, not the Dungeon Recovery requirements. A path through `reports/../../` cannot escape the workspace.

`workspace-migrate --project <project>` copies matching legacy JSON/Markdown/evidence artifacts into the selected store without overwriting existing files. Binary builds are excluded. Retained evidence is not revalidated, and absolute references remain historical. Run migration before creating your own graph if you want the old graph copied into an empty store; an existing graph is preserved.

## Index and Search

```powershell
node plugins/ainvil/cli/ainvil-cli.mjs index-build --project "E:/games/MyGame"
node plugins/ainvil/cli/ainvil-cli.mjs index-search --project "E:/games/MyGame" --query "recovery completion" --max-chars 6000 --hops 2
node plugins/ainvil/cli/ainvil-cli.mjs index-impact --project "E:/games/MyGame" --symbol "<symbolId from search>"
node plugins/ainvil/cli/ainvil-cli.mjs index-trace --project "E:/games/MyGame"
```

The index uses a locally installed .NET SDK and its bundled Roslyn libraries; it does not download a model or call an embedding/generation API. The helper is built in the OS temporary directory with NuGet sources disabled. C# definitions and locally resolvable symbols are collected; missing Unity/package assembly references produce explicit diagnostics and candidate edges, not a Unity compile verdict.

Saved Unity GUID/fileID references, GameObjects, components, parent links and serialized object references are indexed as saved facts. They are not proof of effective runtime wiring. Dynamic/reflection dependencies and external package code can be absent. Library, build outputs, external packages and generated index files are excluded. Index stores inside Assets are rejected.

Unchanged scans reuse the index and skip Roslyn. C# changes reanalyze the C# symbol set so cross-file edges stay coherent. Deletions remove stale nodes. Search rereads source hashes, drops stale semantic matches, returns current excerpts and bounded graph neighborhoods. `max-chars` is a serialized character budget, not an exact model-token budget. CLI search uses compact JSON so formatting does not exceed that budget.

## Codex Semantic Records

After reading or changing a meaningful component, Codex may record its purpose, vocabulary and documented rationale using the current symbol ID and source hash returned by search:

```powershell
node plugins/ainvil/cli/ainvil-cli.mjs meaning-add --project "E:/games/MyGame" --file "meaning.json"
```

Required record fields: `symbolId`, `file`, `sourceHash`, `purpose`, `searchTerms`, `requirementIds`, and `sourceKind` (`Inferred`, `Declared`, or `Observed`). Declared/Observed records require evidence references. Records are a derived search aid and never certify behavior or replace confirmed design. Do not label a code-reading inference as a runtime observation.

The record is rejected if the source/index hash changed. Stored descriptions become stale when their source changes. `index-trace` reports missing requirement IDs rather than inventing a confirmed requirement. Read current source before editing; stale impact edges and requirement associations are review candidates, not automatic evidence invalidation.

## Policies and Local Tasks

```powershell
node plugins/ainvil/cli/ainvil-cli.mjs workflow-policy --project "E:/games/MyGame" --mode standard --save
node plugins/ainvil/cli/ainvil-cli.mjs workflow-policy --project "E:/games/MyGame" --mode strict --system combat --save
node plugins/ainvil/cli/ainvil-cli.mjs artifact-task --project "E:/games/MyGame" --type RefreshIndex --apply
node plugins/ainvil/cli/ainvil-cli.mjs artifact-task --project "E:/games/MyGame" --type RetrieveContext --query "recovery" --apply
```

Other task types are AssessEvidence, GenerateHandoff and RunBenchmark. They use fixed destinations and record execution results. Without `--apply`, the executor performs a dry run. These tasks do not change gameplay or promote validation. Sensitive systems/risk automatically strengthen review regardless of a lightweight default. GenerateHandoff enforces the saved workspace rigor policy.

## Input Harness

```powershell
node plugins/ainvil/cli/ainvil-cli.mjs playtest-check --file "scenario.json"
node plugins/ainvil/cli/ainvil-cli.mjs playtest-run --project "E:/games/MyGame" --file "scenario.json" --input-driver "/Debug/VirtualInputDriver" --enter-play-mode
```

The template `templates/playtest_spec.json` needs project-owned production consumption and gameplay probes. The optional Input System adapter must be installed and configured in a test/debug scene by the project's implementation workflow. A valid JSON contract is not proof that those components exist.

The CLI records pre/post source snapshots including package/version manifests and revokes success when covered sources change during the run. Snapshots identify scope; they do not cover excluded package internals. `--keep-play-mode` keeps the live session after releasing inputs; `--resume <previous report>` requires matching source version, spec, project and live driver session. Reports are stored under playtests and remain separate from historical runtime-state evidence. The M1 structural evidence classifier never self-certifies player input.

See [Playtest Harness](Playtest_Harness.md) and [Workflow Rigor](Workflow_Rigor_and_Handoffs.md).
