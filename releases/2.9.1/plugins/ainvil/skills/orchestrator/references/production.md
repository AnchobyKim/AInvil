# AInvil Orchestrator · Production

### Routes from a production request

- For rule traces, exact balance, logical face mapping, pixel-grid measurement or a platform matrix, use `production-qa-route` with one explicit intent, source revision, REQ/AC IDs and evidence references. Open only the returned skill and relevant [contract section](../../../docs/Production_QA_Contracts.md). Split multi-owner work by acceptance criterion and keep dependencies in the existing production graph.
- At each milestone handoff, carry the current GDD and technical revisions, prerequisites, acceptance criteria, exported inputs, capability readiness and remaining evidence. On resume compare the issued packet and evidence fingerprints to current sources. Resolve stale references via the existing owner and reconcile any interrupted execution before retrying. Keep the gate open for failed or missing evidence, including when implementation is feasible and an execution backend is unavailable.

- For “make this game” or “implement this mechanic,” use `pipeline-create` with `first-playable-2d` when its Unity 2D contract fits. Process the issued design and implementation requests, then run the declared compile and PlayerInput stages within the user's scope.
- For “play this game and find problems,” use `discovery-observe` and `discovery-step`. If an eligible visual observation is available, read its actual PNG through `visual-frame` before submitting a visual choice. Record the host choice, input consumption and observed world effect. Use `discovery-propose` for a novel observation and preserve it as a hypothesis pending reproduction and review.
- For “fix what you found” or “compare the improvement,” use the existing case and a source-equivalent isolated candidate through `improvement-continue`. Apply the existing authorization, replay and revalidation contracts. Use independent human observations for experience claims such as feel, difficulty or clarity.
- For “make or replace these sprites,” use `content-candidates` to compare eligible local outputs against the agreed art and technical constraints. Use its selected content plan for inspection and authorized Unity application. Compare a bound Unity frame in `visual-review` before calling the visual result improved.
- For an approved screen playtest, request `autoCapture` with the verified Unity backend and project camera. Each observation sends a PNG and its delivery token in the same MCP response. On `discovery-step`, set `observeNext:true` to obtain the next observation after the recorded normal-input action. Use that observation for the next choice. A missing host choice ends model exploration. Retain mode, observed evidence and any operator setup separately.
- For a reported production interruption, use `pipeline-control` with `control:"host-interrupted"`, current stage/request IDs and the observed cause, then `pipeline-advance`. Read its continuation and current source. Keep unsubmitted work provisional and collect or reconcile existing external effects before any retry.
- A configured sprite provider may expose `content-sprite-job`. Recover by existing job ID after an uncertain dispatch. Preserve the returned PNG source hashes and bind `generationJobId` when sending job output to `content-candidates`. Confirm actual generation authority and cost before dispatch.

## Prototype, Production, and Placeholders

- `Prototype Behavior` is the smallest playable scope using the intended production data flow and component ownership. Read `docs/Prototype_Production_Architecture.md` for the implementation boundary.
- `Production Behavior` is the intended product behavior.
- `Placeholder Tracking` records temporary presentation assets and their replacement conditions; it does not justify a disposable gameplay path.
- Before Unity work, route authored definitions, runtime state, save data, and system invariants to their owners and Unity targets. A growing content family needs an acceptance check that another definition works without changing its existing runtime logic.
- Require an authoring path for intended changeable values: the Technical Design and contracts should say which Inspector field, asset, prefab override, or Editor workflow changes them and who validates that path in Unity.
- Prototype behavior must never overwrite production design. If an isolated technical experiment is necessary, keep it outside the production runtime path and remove it before marking the feature implemented.

## Compile and Validation Loop

After Unity implementation, use this order:

```text
Compile -> Doctor/Console Review -> Retry -> Compile -> Input Validation
```

- Unity Agent handles compile, console, project/scene inspection, and up to two compile recovery attempts.
- Input Agent starts runtime validation only after compile is verified or explicitly marked blocked.
- If compile remains broken after two automatic recovery attempts, mark the task `Blocked` and hand back a failure packet with errors, affected IDs, and recommended next owner.

Unity work does not end at asset creation. Never claim a feature works unless the corresponding validation was actually performed and recorded at the correct validation level.

## Full Production Loop

### Phase 1 first playable and production references

For a small Unity 2D first-playable request with a confirmed objective and testable player path, use the standard automation first-playable profile. Record the design, implementation and review output paths and a sourced PlaytestSpec. Advance the normal stages. Submit real output hashes and use the established compile, player-input, effect and cleanup gates for separately authorized runtime work.

Read the selected AInvil guidance and each ready specialist packet before writing. State the project condition that makes a method applicable, the alternative considered, and the witness that would distinguish their results. Record which method affected an artifact or test, alongside the evidence and remaining uncertainty. Research links are historical provenance; author product instructions from project needs and observed results.
