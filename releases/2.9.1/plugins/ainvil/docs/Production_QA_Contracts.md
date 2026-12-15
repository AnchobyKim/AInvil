# Production QA contracts

Use the [request schema](../schemas/production_qa_request.schema.json) and [result schema](../schemas/production_qa_result.schema.json) with the examples for each action. These checks consume JSON and return Static Analysis evidence. The tools do not invoke project code, start external programs, or write Unity assets.

```powershell
node plugins/ainvil/cli/ainvil-cli.mjs automation --project $project --file $request
node plugins/ainvil/scripts/run-production-qa.mjs $request
```

The first command uses the selected project's initialized workspace. MCP `ainvil_automation` takes the same `action` and `parameters`, plus `projectRoot` and optional `workspaceRoot`. The existing CLI/MCP limit is 4 MiB. The standalone reader accepts one local JSON file up to 32 MiB for larger raster packets. It exits 0 for a completed analysis or ready route, 1 for failed/incomplete checks or missing route inputs, and 2 for invalid requests. Compare `inputFingerprint` when resuming.

## Routing and acceptance handoff

Use [route.json](../examples/production-qa/route.json) with `production-qa-route`. Route one acceptance task with its requirement/acceptance IDs and current source revision. A matching input reference must declare the expected kind and the same source revision. The resulting packet selects one lead owner, skill and action. Missing inputs return the required evidence kind. Unsupported intents return the task to the existing owner. The route performs no execution or permission check. Use `capabilities` for local/environment readiness and the existing approvals and recovery paths for execution.

| Intent | Data required | Owner and action |
| --- | --- | --- |
| `rules-traces` | `rule-traces` | Input · `qa-content-verify` |
| `draft-rule-goldens` | `golden-specs` | Input · `qa-content-draft` |
| `exact-balance` | `transition-table` | GDD · `design-exact-balance` |
| `paired-balance-samples` | `paired-samples` | GDD · `design-sample-assess` |
| `face-mapping` | `face-mesh` | Unity · `qa-face-verify` |
| `pixel-grid` | `pixel-captures` | Unity · `qa-pixel-verify` |
| `platform-matrix` | `platform-observations` | Input · `qa-platform-verify` |
| `sample-design-model` | `design-model` | GDD · existing `design-simulate` |
| `ui-authoring` | `ui-spec` | Unity · existing `ui-design-resolve` |
| `play-mode-input` | `goal-spec` | Input · existing `goal-playtest` |

Bind the result and original exports to the existing production handoff. Carry the route packet hash, GDD/technical revision, exact source/build and engine versions, evidence paths/hashes, REQ/AC, prerequisite state and remaining work. Review input origins before taking a result into traceability. Reissue the packet after source or acceptance drift. A successful check only covers the data and contract it received. No result from these actions satisfies a runtime gate by itself. The checker returns a bounded list of findings and the untruncated finding count.

## Deterministic content

Example [rules.json](../examples/production-qa/rules.json).

1. Export the contents with stable IDs. Use `references` for ordinary dependencies and `calls` for synchronous unbounded calls. For guarded re-entry, document guards in the spec and exercise termination via the event trace and depth budget. Definitions and mutable instance state belong in separate fields in the project model.
2. Create one or more golden cases per ID, including failure conditions and no-op rules. Keep goldens reviewed independently of the engine, with exact commands, event payloads and order, RNG sequence and canonical logical state. Emit a decision/event for tested no-op content so coverage has a record. Record seed, RNG algorithm/version and saved data schema with the case. Use a canonical string for 64-bit seeds. Export a monotonic global draw position across all streams, plus stream IDs and exact values. Include per-stream counters and generator state in the canonical state or trace payload when the project tracks them. Event IDs and parent IDs are stable within each command, and the whole event payload is compared.
3. Capture `actual` and `repeat` using fresh starts, `restored` after saving and reloading, and `reference` from the independent calculator. The default requires all of these plus `golden`. Declare a narrower `requiredModes` for a scoped check when suitable. A restored trace includes the original prefix, actual readback of checkpoint state and RNG counter, and the observed suffix beginning at command index `resumedAfter` (the number of commands completed at the checkpoint).
4. Generate boundary and property cases in the host engine or test framework and export them using the same shape. For example, run seed/command permutations and assert conservation, termination or invariance under serialization. Take the first failing command prefix as the initial reproduction. The Node helper `minimizeFailingCommands` in [deterministic-content-qa.mjs](../core/deterministic-content-qa.mjs) accepts a trusted local replay callback, tests individual removals within a run budget, and retains the original failure signature. Its minimality claim covers single removals. Requests cannot supply callbacks.

Record failed/uncovered IDs even if other cases succeed. Use batches if the corpus exceeds request limits and reconcile the union against the full project catalog. Separate reference outcomes and engine runs by provenance. Numeric semantics follow canonical JSON equality. Export precise fixed-point values or approved canonical representations for cross-runtime comparisons.

Use `qa-content-draft` to assemble verifier input from a catalog and authored cases. Supply `expected` (an array of approved expected steps) in place of each case's `commands` and `traces`. The returned `draft` is the `qa-content-verify` parameter object with the golden trace only. Add observed traces from the project harness when available.

## Exact balance

Example [balance.json](../examples/production-qa/balance.json). Export an enumerable finite model from the shared headless rules if possible. Every edge carries a positive integer weight, target state and optional integer rewards for declared dimensions such as savings or economy. Encode decision stage, hidden state and permitted observations deliberately. Compress states only when the merged states preserve transition distribution, rewards and policy-relevant observations.

Use a `fixed` policy for a named player strategy and document its information restrictions. If an action should vary by time, include time in the exported state. The `full-information-upper-bound` chooses actions by finite-horizon dynamic programming using the complete state. Use `expected-terminal-score` or `probability-at-least` with an explicit threshold. Ties use export order. Only the optimized metric has the upper-bound interpretation, and it applies within the exported model. Use a realizable fixed policy as a lower bound on optimal performance under the same metric and model.

Provide an explicit terminal score and an explicit score for states still active at the horizon. Large scores, thresholds and reward values may use canonical decimal integer strings. Apply the game's exact rational intermediate rules in Core before exporting integer outcomes, or use a documented common fixed-point scale when appropriate. The result includes rational probabilities, expectation, variance, cumulative reward means and scenario differences relative to the first entry. Build paired variants in one model with different starts for a matched comparison. Include an interaction scenario to evaluate synergy, and use matched scenario groups across growth stages. Rational and transition budgets reject overly large queries. When grouping outcomes or truncating a model, record the abstraction and its error or bounds. Exact arithmetic cannot establish the fidelity of an abstract model.

When enumeration is infeasible, reuse [design-simulate, design-sweep and experiment analysis](Design_Analysis_Validation_Campaign.md) for approximate or simulated comparisons. Run the true engine headless when the design model would duplicate substantial game logic. Predeclare independent trials and pair baseline/treatment by seed and matched conditions. Use semantic RNG streams where possible so divergent draw order does not silently break a common random numbers design. `design-sample-assess` takes `pairs:[{id,baseline,candidate}]`, common `valueBounds:[min,max]`, optional `confidence`, `checkpoints` and `targetHalfWidth`. It returns paired Hoeffding intervals with adjustment for the fixed looks and flags the requested precision at the last sample. Record assumptions, compute limits and convergence evidence with estimates.

## Face assets

Example [face.json](../examples/production-qa/face.json). Use a closed convex hull described as outward-wound ordered planar polygons, with canonical coordinate space, units and up axis (+Y for the checker). Export one face record per unique physical face. Display values may repeat. The unit quaternion `[x,y,z,w]` rotates local coordinates so the support face points down. The default `top` convention reads the upward face. For nonparallel faces, use `support` with a unique support mapping, or `pose` with distinct accepted orientations. In these cases provide `readNormalWorld` for the expected display direction in the authored pose. The contracted face centroid is area-weighted. Optional engraving `mark` supplies a local face position and tangent up vector. Optional `centerOfMass` is checked against the hull. Verify declared symmetries with rotation, center and a complete mapping listing `{id,to}` pairs. Discovery of full symmetry groups remains an authoring task.

Compare an approved manifest's `faces` as `previousFaces` in the same basis to detect identity drift. Retain the generated manifest, asset GUID, content mapping, source hash, importer settings and the coordinate conversion (including handedness, units, transforms and scale). For authoring/import comparison, export both Blender source and Unity imported data into the same convention, and use the approved manifest for both. Non-convex, curved, bevelled or multi-part assets may need a separate planar gameplay hull and independent comparison to the render mesh and collider. Use Blender or Unity for authored normals, UVs, effective Transform/Collider data and model inspection.

Set `requireSettlements:false` for a mesh-only check. For physics evidence use trial IDs and verify look-up ID, downward support, rendered display and quaternion across captured post-settle frames. Include target/id traces, velocity, grounding and input/animation timing in the actual Unity trial to check natural motion before settle. Submit collider readback and a comparison between planned and observed mass distribution with the runtime handoff.

## Pixel rendering

Example [pixel.json](../examples/production-qa/pixel.json). Capture a logical render target and final presented game viewport at the same moment. Submit top-left, row-major RGBA8 byte arrays as base64. Use `export-qa-raster.py` with the existing Pillow dependency to convert a single PNG; data-only checks run in Node. Keep viewport origin and the render-only crop explicit when high-resolution UI is layered separately. Exact raster checks compare the integer upscale (optionally disable nearest comparison for a different policy), allowed colors, sampled outline thickness and a tiled expected dither pattern over a prescribed region. Use named probes for normal, hover and selection.

Use `stability` with aligned/offset regions in successive frames, and `comparisons` to record pixel differences for A/B review. Optional `glyphProbes` specify a region, opaque foreground/background colors, minimum contrast ratio and minimum foreground coverage in pixels. Full-HD and common ultrawide final captures fit the standalone raster size limit. Retain raw PNG and declared camera motion, render layer, target dimensions, shader pass and import filter settings. Review actual glyph readability, occlusion, transparent blending and lighting through the existing visual review flow, with render setting readback as applicable.

## Platform matrix

Example [platform.json](../examples/production-qa/platform.json). Define matrix cells by platform, observed origin (`fixture`, `editor`, `device`), pixel size, locale and input modality. Each cell has an observation artifact reference, Safe Area, effective control bounds, optional text fit measurements and named interaction/lifecycle results. Specify hit target and overlap policies per control. Group only controls that must not overlap. Name real player input paths as required channels and record debug hooks as separate channels. Approved metrics support minimum FPS, maximum frame/CPU/GPU times, peak memory and memory growth.

Declare source and build IDs, device/OS, quality profile, area and units, sample period and metric statistic in raw evidence. For parity, group cases with the same canonical initial state, RNG seed and command sequence hash. Supply resulting logical state and RNG readback. At least two comparable cases are needed. Capture resize, locale overflow, Modal focus/cancel, hold, drag, multitouch, animation gating, suspend/resume and extended soak as applicable. Measure real device performance with platform tools and preserve source-backed traces. A declared observation origin is a data field; use the original artifact and existing execution/evidence gates to establish its provenance.
