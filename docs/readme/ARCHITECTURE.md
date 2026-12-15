# Model-led architecture

[English README](../../README.md) · [한국어](ARCHITECTURE.ko.md) · [Skill catalog](SKILL_CATALOG.md) · [Unity tools](UNITY_TOOLS.md) · [Strategy analysis](STRATEGY_ANALYSIS.md)

AInvil is a **game-development harness for Codex**. The host supplies the model and the user interaction. AInvil supplies game-development guidance, bounded tools and contracts for checking the work. The model can choose how to solve the task; it does not choose its own permissions, ratify changes to the user's game design, or decide that unobserved gameplay passed.

## Default tools vs. optional profiles

```mermaid
flowchart TB
  H["Codex / approved host: model and user"]
  subgraph BASE["Default package configuration"]
    SK["Nine entry skills"]
    P["ainvil-platform MCP"]
    C["CLI and project workspace"]
    W["Bounded public-graph worker"]
    B["Unity Bridge MCP · stdio"]
    U["Project-local Unity Editor · HTTP"]
    P -->|"automation / context"| C
    P -->|"strategy search"| W
    B <-->|"loopback RPC"| U
  end
  subgraph OPT["Opt-in / explicitly bound"]
    T["Task Contract / Plan Validator"]
    K["Selective context + ledger"]
    A["Pre-bound host adapter"]
    R["Evidence / review / replan"]
    T <--> K
    T --> A --> R
    R -->|"remaining work"| T
  end
  H --- SK
  H <-->|"stdio"| P
  H <-->|"stdio"| B
  H -.->|"explicit profile / operator relay"| T
  style BASE fill:none,stroke:#4F8F72,stroke-width:2px
  style OPT fill:none,stroke:#9672AE,stroke-width:2px,stroke-dasharray:5 4
```

The arrows describe configured interfaces, not an unconditional chain. A host must actually load a skill or connect a server. The optional part is not automatically called by the two default MCP entries. A Unity-specific private host can bind a clone, its own tools, build functions and observation callbacks; the diagram does not imply native model dispatch or a default path from Core to every Unity action.

| Layer | Responsibilities in 2.9.1 |
| --- | --- |
| Codex / model host | Interprets the request and selects capabilities within host and user approval. AInvil is not a bundled model or model provider. |
| Skills and references | Nine entry skills cover design, coordination, implementation and verification. Relevant material is chosen per task; mandatory checks are not suggestions. |
| `ainvil_automation` | Dispatches named actions through the CLI against the selected project and workspace: work/meaning queues, production graph/pipeline, recovery and scoped validation, among others. It does not automatically start another model. An explicitly selected independent-review action can use an authorized, separately configured review host adapter. Goal-playtest and integrated validation can require `executeValidation: true` and the relevant scope. Actions can write. |
| `ainvil_context` | Refreshes the project source index and semantic queue, then retrieves bounded context without stale meanings. It can write workspace/index state. It is not the Model-Led context packet ledger. |
| `ainvil_strategy_search` | Analyzes data-only public state graphs without project paths or Unity. It checks a pinned worker and strategy dependencies; limits and actual analysis scope are [documented separately](STRATEGY_ANALYSIS.md). |
| `unity-bridge` | A Node stdio server advertises 55 tools and relays Editor work to a separate project-side package over loopback. Stdio may be line-delimited JSON-RPC or `Content-Length` framed; this is distinct from the HTTP link to Unity. Inspect the actual project, active scene and capability revision before authoring. |

The [default plugin registration](../../releases/2.9.1/plugins/ainvil/.mcp.json), [platform server](../../releases/2.9.1/plugins/ainvil/mcp-server/platform-server.mjs) and [Unity server](../../releases/2.9.1/plugins/ainvil/mcp-server/server.mjs) are the public entry points. The [installation guide](INSTALL.md) shows how to attach them; installing the package or discovering server descriptors does not certify a working Editor, test, input path or permission.

## How a bounded model-led session works

1. **The request owner establishes a Task Contract.** It binds project and instance, source revision, goal, optional implementation fingerprint, confirmed requirements, mapped acceptance IDs, owners, modifiable and protected paths, declared tools, permissions, required evidence and budget. Creation and validation are in [`model-led.mjs`](../../releases/2.9.1/plugins/ainvil/core/model-led.mjs). Recommendations do not grant authority.
2. **The model proposes a plan.** The validator checks the contract fingerprint, file and tool scope, permissions, acceptance coverage, checked prerequisites and dependency order; conflicting parallel steps are rejected. `PlanValidated` still means `NotRun` in plan-only mode.
3. **Prepare only the applicable sources.** [`phase3-context.mjs`](../../releases/2.9.1/plugins/ainvil/core/phase3-context.mjs) selects pinned references by stage, explicit scopes and mandatory specialist duties, checks their boundaries and digests, and assembles context with a scoped ledger. A missing or changed required reference holds the action; a required packet that cannot fit is split for confirmed delivery or held. Optional sources can be omitted under budget. [`phase4-session.mjs`](../../releases/2.9.1/plugins/ainvil/core/phase4-session.mjs) manages scoped delivery; its receipts do not establish the model's comprehension or token use.
4. **Authorize, execute and verify separately.** A [host adapter](../../releases/2.9.1/plugins/ainvil/core/phase3-host.mjs) correlates returned proposals and tool requests, and the Core can use only separately supplied, approved callbacks. It binds the work to the original scope and records the operation before effects. An applied receipt needs matching verification, and an unknown effect is held for reconciliation rather than automatically repeated. The generic Core's offline path does not grant live execution, production verification or release approval.
5. **Replan around observed results.** If the remaining approach changes, the plan can be revised within budget and scope while preserving verified steps and required evidence. A late screenshot, old build or unverified callback does not move an acceptance criterion to passed. Policy can require user approval, independent review or a release gate separately.

### These profiles are not default MCP tools

| Optional profile | Scope and boundary |
| --- | --- |
| [Document-only model-led design](../../releases/2.9.1/plugins/ainvil/core/product-design.mjs) | A separately launched `--model-led-design` profile exposes `ainvil_design_session` in place of the normal tool list. It binds an inline public brief by hash and accepts bounded design analysis. The review-first path can finish after a sufficient first proposal; it may ask for one revision. It is an operator-mediated workflow, not project/file access or verified gameplay. |
| [Private Unity review and playtest profiles](../../releases/2.9.1/plugins/ainvil/core/product-unity.mjs) | `ainvil_unity_ui_review` and `ainvil_unity_playtest` are optional, specifically host-bound profiles. The latter can be limited to inspection, visual observation, input or a bounded repair. Source inspection, a fresh frame, permitted test input, a one-file change and a validation build depend on the trusted callbacks bound by the host. The code does not expose a general default Unity runtime. |
| [Playtest and workflow policy](../../releases/2.9.1/plugins/ainvil/core/playtest-harness.mjs) | A scoped game observation can check a relevant state transition and preserve a before/after witness. [Workflow evidence](../../releases/2.9.1/plugins/ainvil/core/workflow-policy.mjs) and [independent review](../../releases/2.9.1/plugins/ainvil/core/independent-review.mjs) remain distinct from a host callback or command response. The relevant contract determines what must be checked for a particular claim. |

## Read the evidence at the right level

| Observation | What it establishes | What still needs separate proof |
| --- | --- | --- |
| Package digest and a tool list | The inspected package matched its manifest and the server advertised definitions. | The intended process, Editor or scene actually handled a request. |
| Source edit, scene save and readback | The scoped artifact or serialized value changed and can be read back under those conditions. | Compilation, runtime behavior, visual quality or player acceptance. |
| Build/compile receipt | That a specific source/build checked out under the recorded configuration. | A target player consumed input or saw the intended outcome. |
| Input request or direct UI callback | That this route made the request or invoked the handler. | Player-device consumption, focus/raycast handling, the real state effect and restoration. |
| Source-bound state or screen evidence | A specific observed effect for the declared route, revision and setup. | Universal input, standalone regression, independent approval or release readiness. |

2.9.1's active Unity verification was a read connection to a specific test project. Earlier isolated writes, builds and playtests remain scoped to their original hosts and fixtures. Direct native model binding, generalized automatic recovery and statistical model improvement are not established. See [verification](VERIFICATION.md) for the release boundary.

