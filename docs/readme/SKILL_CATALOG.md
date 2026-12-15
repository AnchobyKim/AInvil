# Specialist skills and knowledge catalog

[English README](../../README.md) · [한국어 README](../../README.ko.md) · [Architecture](ARCHITECTURE.md) · [Unity tools](UNITY_TOOLS.md)

AInvil publishes **nine entry skills**. Its selectively prepared catalog contains **65 pinned sources**, including those entry points, specialist references, preflight checks and operating contracts. These are not 65 separate skills or model calls. The source of truth for selection is [the released catalog](../../releases/2.9.1/plugins/ainvil/core/phase3-catalog.json), not this editorial grouping.

> **한국어 요약:** 전문 스킬은 9개이며 카탈로그 65개는 관련 참조·사전 점검·권한 계약까지 포함합니다. 요청에 맞는 자료를 고르되 필수 계약은 생략하지 않습니다. 검색 결과, 참조를 준비했다는 기록, 모델이 실제로 이해했다는 증거는 서로 다릅니다.

## Nine entry skills

| Skill | Good request | What it contributes and how to verify it |
| --- | --- | --- |
| [`orchestrator`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/SKILL.md) | A rule change affects design, a scene and an input test. Which parts can proceed independently? | Reconcile source of truth, assign work to the existing design/Unity/input owners and trace the handoff. Single-owner work can stay with its owner; route and review are not permission or proof. |
| [`gdd-agent`](../../releases/2.9.1/plugins/ainvil/skills/gdd-agent/SKILL.md) | Explain why a player might save money rather than invest now, with two reachable states. | Draft or critique loops, rules, economy and clear acceptance conditions. Preserve confirmed intent; hand over an implementation target and an observable test rather than claiming a playtest. |
| [`unity-agent`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/SKILL.md) | Implement this confirmed cooldown in a scene copy and check the saved value. | Inspect existing assets and serialized ownership, edit within scope, read back and check compilation/logs. Input acceptance remains separate from import, write or compile success. |
| [`input-agent`](../../releases/2.9.1/plugins/ainvil/skills/input-agent/SKILL.md) | Press the documented pause key and show whether the correct panel opened and game timing changed. | Record the setup, delivery route and before/after runtime evidence against an acceptance criterion. A debug hook or direct callback is not equivalent to front-end player input. |
| [`game-systems`](../../releases/2.9.1/plugins/ainvil/skills/specialists/game-systems/SKILL.md) | Define what happens when a scored item copies an effect which can trigger again. | Under the GDD owner, model definition/instance identity, causal event ancestry, transitions and invariants. Compare alternatives and give a validation plan with explicit gaps. |
| [`game-feel`](../../releases/2.9.1/plugins/ainvil/skills/specialists/game-feel/SKILL.md) | A jump feels late. Measure where input, animation or feedback diverges. | Under the GDD owner, map action to feedback and recovery; compare timings with units and source-scoped observations. Do not infer enjoyment or standardize timings from compile success. |
| [`qa-root-cause`](../../releases/2.9.1/plugins/ainvil/skills/specialists/qa-root-cause/SKILL.md) | Same-seed runs diverge after a reload. Find the first differing event and test candidate causes. | Under the Input owner, distinguish actual defects from observation, harness and environment limitations. Reproduce a minimal failure from fresh state and state what would falsify each hypothesis. |
| [`deterministic-content-qa`](../../releases/2.9.1/plugins/ainvil/skills/deterministic-content-qa/SKILL.md) | Compare effect order and RNG draws before and after save/resume. | Compare build/seed-bound traces with independently approved expectations. Report checked/uncovered IDs and the first differing step, not just a total of passing tests. |
| [`face-asset-qa`](../../releases/2.9.1/plugins/ainvil/skills/face-asset-qa/SKILL.md) | On this imported die, does the marked top face match the logical face ID after settling? | Check canonical basis, pose/face mapping, collider and import readback. Runtime support and settling require repeated observations; identical display values do not imply identical face IDs. |

For example, a reported replay divergence can combine **Deterministic Content QA** (trace vs. approved expectations) with **QA Root Cause** (smallest distinguishing experiment). This is a recommended combination, not evidence of automatic routing in every Codex session. The three named specialist skills operate under existing owners and do not by themselves create a second agent or model.

## How selection works

[The pinned context module](../../releases/2.9.1/plugins/ainvil/core/phase3-context.mjs) expands task/stage aliases to source IDs, checks the catalog and referenced bytes, and prepares scoped packets with a ledger. Mandatory inputs that are missing, drifted or cannot fit are held or split; optional sources may be omitted under time or size limits. In the scoped delivery path, receipts acknowledge a transport boundary, not comprehension, approval or execution. The normal `ainvil_context` MCP call queries a project's source index and semantic queue; it is not the 65-entry catalog loader. See [Architecture](ARCHITECTURE.md).

## Full inventory · 65 entries

Catalog types: **37 professional**, **25 preflight**, **1 authority**, **1 detail**, **1 search**. Project-specific sources are outside this inventory. The linked path is the catalog's plugin-relative source. “Related role” is a reading aid, not a permission or a runtime router map.

### Coordination · 13

| Catalog ID | Kind | Purpose | Related role | Source |
| --- | --- | --- | --- | --- |
| `O:entry` | professional | Cross-owner coordination entry | Orchestrator | [`skills/orchestrator/SKILL.md`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/SKILL.md) |
| `O:operations` | preflight | Routing, specialist, content, analysis and review operations | Orchestrator | [`skills/orchestrator/references/operations.md`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/references/operations.md) |
| `O:production` | professional | First playable, compile/playtest, content delivery and recovery | Orchestrator | [`skills/orchestrator/references/production.md`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/references/production.md) |
| `O:director` | professional | Critique weak designs and review major decisions, implementations or milestones | Orchestrator | [`skills/orchestrator/references/director.md`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/references/director.md) |
| `O:project` | professional | Project discovery, context selection and pre-edit reconciliation | Orchestrator | [`skills/orchestrator/references/project.md`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/references/project.md) |
| `O:strategy` | professional | Compare workflow capabilities and extend AInvil itself | Orchestrator | [`skills/orchestrator/references/strategy.md`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/references/strategy.md) |
| `O:design` | professional | Resolve incomplete/conflicting design or production inputs | Orchestrator, GDD | [`skills/orchestrator/references/design.md`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/references/design.md) |
| `O:handoff` | preflight | Assign owners and trace handoffs, implementation and validation | Orchestrator | [`skills/orchestrator/references/handoff.md`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/references/handoff.md) |
| `O:resume` | professional | Resume long-running work and reconcile status across owners | Orchestrator | [`skills/orchestrator/references/resume.md`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/references/resume.md) |
| `O:reviews` | preflight | Review risky, disputed, major or milestone work | Orchestrator | [`skills/orchestrator/references/reviews.md`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/references/reviews.md) |
| `O:ui` | professional | Coordinate detailed UI production and synchronization | Orchestrator, Unity | [`skills/orchestrator/references/ui.md`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/references/ui.md) |
| `O:delivery` | preflight | Report decisions, risks, blocked work and handoff | Orchestrator | [`skills/orchestrator/references/delivery.md`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/references/delivery.md) |
| `O:pipeline` | preflight | Manage the production pipeline, persistent jobs and evidence | Orchestrator | [`skills/orchestrator/references/pipeline.md`](../../releases/2.9.1/plugins/ainvil/skills/orchestrator/references/pipeline.md) |

### Design · 12

| Catalog ID | Kind | Purpose | Related role | Source |
| --- | --- | --- | --- | --- |
| `G:entry` | professional | Game design, critique and design handoff | GDD | [`skills/gdd-agent/SKILL.md`](../../releases/2.9.1/plugins/ainvil/skills/gdd-agent/SKILL.md) |
| `G:operations` | preflight | Use supported analysis, content, review and automation operations | GDD, specialists | [`skills/gdd-agent/references/operations.md`](../../releases/2.9.1/plugins/ainvil/skills/gdd-agent/references/operations.md) |
| `G:balance` | professional | Rules, economy, probability, RNG, progression and balance | GDD, Game Systems | [`skills/gdd-agent/references/balance.md`](../../releases/2.9.1/plugins/ainvil/skills/gdd-agent/references/balance.md) |
| `G:state` | professional | Keep decision records and design graph views aligned | GDD | [`skills/gdd-agent/references/state.md`](../../releases/2.9.1/plugins/ainvil/skills/gdd-agent/references/state.md) |
| `G:requirements` | professional | Define design requirements and observable acceptance criteria | GDD | [`skills/gdd-agent/references/requirements.md`](../../releases/2.9.1/plugins/ainvil/skills/gdd-agent/references/requirements.md) |
| `G:critique` | professional | Find weak player choices and propose playable alternatives | GDD | [`skills/gdd-agent/references/critique.md`](../../releases/2.9.1/plugins/ainvil/skills/gdd-agent/references/critique.md) |
| `G:documents` | professional | Choose and maintain appropriate design and handoff documents | GDD | [`skills/gdd-agent/references/documents.md`](../../releases/2.9.1/plugins/ainvil/skills/gdd-agent/references/documents.md) |
| `G:research` | professional | Ground external or time-sensitive comparisons | GDD | [`skills/gdd-agent/references/research.md`](../../releases/2.9.1/plugins/ainvil/skills/gdd-agent/references/research.md) |
| `G:technical` | professional | Translate design and nonfunctional requirements into an implementation handoff | GDD, Unity | [`skills/gdd-agent/references/technical.md`](../../releases/2.9.1/plugins/ainvil/skills/gdd-agent/references/technical.md) |
| `G:live` | professional | Plan season/event, PvP, remote config and rotating content | GDD | [`skills/gdd-agent/references/live.md`](../../releases/2.9.1/plugins/ainvil/skills/gdd-agent/references/live.md) |
| `G:ui` | professional | Plan UI flow, comprehension and accessibility | GDD | [`skills/gdd-agent/references/ui.md`](../../releases/2.9.1/plugins/ainvil/skills/gdd-agent/references/ui.md) |
| `G:delivery` | preflight | Separate design output or handoff from runtime claims | GDD | [`skills/gdd-agent/references/delivery.md`](../../releases/2.9.1/plugins/ainvil/skills/gdd-agent/references/delivery.md) |

### Unity production · 23

| Catalog ID | Kind | Purpose | Related role | Source |
| --- | --- | --- | --- | --- |
| `U:entry` | professional | Unity implementation and inspection entry | Unity | [`skills/unity-agent/SKILL.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/SKILL.md) |
| `U:content` | professional | Prepare/import gameplay assets, meshes and prototype content | Unity | [`skills/unity-agent/references/content.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/content.md) |
| `U:operations` | preflight | Route analysis, independent review and improvement work | Unity, specialists | [`skills/unity-agent/references/operations.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/operations.md) |
| `U:state` | professional | Align source, project records, review and graph updates | Unity | [`skills/unity-agent/references/state.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/state.md) |
| `U:implementation` | professional | Inspect, implement and hand off a confirmed project change | Unity | [`skills/unity-agent/references/implementation.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/implementation.md) |
| `U:scene` | professional | Plan scene changes and hierarchy contracts | Unity | [`skills/unity-agent/references/scene.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/scene.md) |
| `U:component` | professional | Define responsibilities and bindings of a component | Unity | [`skills/unity-agent/references/component.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/component.md) |
| `U:prefab` | professional | Create or revise reusable prefabs and variants | Unity | [`skills/unity-agent/references/prefab.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/prefab.md) |
| `U:code` | professional | Implement scripts, assemblies, data authoring and runtime wiring | Unity | [`skills/unity-agent/references/code.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/code.md) |
| `U:animation` | professional | Set up animation, avatars and animated interactions | Unity | [`skills/unity-agent/references/animation.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/animation.md) |
| `U:ui` | professional | Build responsive UI and preserve authoring round-trip | Unity | [`skills/unity-agent/references/ui.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/ui.md) |
| `U:backend` | preflight | Select and verify backend capabilities before Unity work | Unity | [`skills/unity-agent/references/backend.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/backend.md) |
| `U:bridge` | preflight | Use the approved canonical Bridge within its declared scope | Unity, Input | [`skills/unity-agent/references/bridge.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/bridge.md) |
| `U:official` | preflight | Check conditions for an optional, separately configured official MCP sidecar | Unity | [`skills/unity-agent/references/official.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/official.md) |
| `U:input` | preflight | Prepare the production input path, player-facing effects and validation handoff | Unity, Input | [`skills/unity-agent/references/input.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/input.md) |
| `U:compile` | preflight | Compile, inspect dependency problems and recover within budget | Unity | [`skills/unity-agent/references/compile.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/compile.md) |
| `U:delivery` | preflight | Report what changed, what was checked and who owns the remaining checks | Unity | [`skills/unity-agent/references/delivery.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/delivery.md) |
| `U:rendering` | professional | Review lighting, material, shader, camera and pixel-grid rendering | Unity | [`skills/unity-agent/references/rendering.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/rendering.md) |
| `U:modeling` | professional | Review geometry, scale, rig, orientation and imports | Unity, Face Asset QA | [`skills/unity-agent/references/modeling.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/modeling.md) |
| `U:persistence` | preflight | Validate save/load, migration, replays and deterministic state | Unity, Deterministic Content QA | [`skills/unity-agent/references/persistence.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/persistence.md) |
| `U:performance` | preflight | Require scoped measurements for frame time, memory or other cost claims | Unity | [`skills/unity-agent/references/performance.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/performance.md) |
| `U:visual-review` | professional | Critique observed gameplay visuals or compare real captures on explicit request | Unity, Input | [`skills/unity-agent/references/visual-review.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/visual-review.md) |
| `U:pixel-handoff` | professional | Prepare pixel art, sprite sampling or stylized render handoff on explicit request | Unity | [`skills/unity-agent/references/pixel-handoff.md`](../../releases/2.9.1/plugins/ainvil/skills/unity-agent/references/pixel-handoff.md) |

### Input, specialist, shared and inline sources · 17

| Catalog ID | Kind | Purpose | Related role | Source |
| --- | --- | --- | --- | --- |
| `authority` | authority | Preserve authority and evidence in every scoped packet | All relevant skills | [`docs/skill-contracts/authority.md`](../../releases/2.9.1/plugins/ainvil/docs/skill-contracts/authority.md) |
| `campaign` | preflight | Define comparative evaluation boundaries, source provenance and evidence | Orchestrator, GDD, Input | [`docs/skill-contracts/campaign.md`](../../releases/2.9.1/plugins/ainvil/docs/skill-contracts/campaign.md) |
| `I:entry` | preflight | Plan and validate playability and the input path | Input | [`skills/input-agent/SKILL.md`](../../releases/2.9.1/plugins/ainvil/skills/input-agent/SKILL.md) |
| `game-systems` | professional | Model states, transitions, invariants and exceptional paths | Game Systems | [`skills/specialists/game-systems/SKILL.md`](../../releases/2.9.1/plugins/ainvil/skills/specialists/game-systems/SKILL.md) |
| `game-feel` | professional | Review the action-to-feedback path, timings and recovery | Game Feel | [`skills/specialists/game-feel/SKILL.md`](../../releases/2.9.1/plugins/ainvil/skills/specialists/game-feel/SKILL.md) |
| `qa-root-cause` | professional | Distinguish product, input, observation, harness and environment failures | QA Root Cause | [`skills/specialists/qa-root-cause/SKILL.md`](../../releases/2.9.1/plugins/ainvil/skills/specialists/qa-root-cause/SKILL.md) |
| `face-asset-qa` | preflight | Check physical face IDs and settled outcomes against the requirement | Face Asset QA | [`skills/face-asset-qa/SKILL.md`](../../releases/2.9.1/plugins/ainvil/skills/face-asset-qa/SKILL.md) |
| `deterministic-content-qa` | preflight | Check deterministic effect, RNG, replay and save/resume traces | Deterministic Content QA | [`skills/deterministic-content-qa/SKILL.md`](../../releases/2.9.1/plugins/ainvil/skills/deterministic-content-qa/SKILL.md) |
| `routing` | preflight | Prepare and validate specialist artifacts and independent review | Orchestrator, specialists, Input | [`docs/Specialist_Routing_Independent_Review.md`](../../releases/2.9.1/plugins/ainvil/docs/Specialist_Routing_Independent_Review.md) |
| `records` | preflight | Track ownership, invocation receipts and uncertain outcomes | Orchestrator, Unity, Input | [`docs/Ownership_Invocation_Receipts.md`](../../releases/2.9.1/plugins/ainvil/docs/Ownership_Invocation_Receipts.md) |
| `pipeline` | preflight | Coordinate multistage production, latest sources and follow-up evidence | Orchestrator, Unity, Input | [`docs/Automation_Production_Pipeline.md`](../../releases/2.9.1/plugins/ainvil/docs/Automation_Production_Pipeline.md) |
| `playbook` | professional | Shared decision and production policy | Orchestrator, GDD, Unity, Input | [`docs/Studio_Playbook.md`](../../releases/2.9.1/plugins/ainvil/docs/Studio_Playbook.md) |
| `asset-contract` | preflight | Govern content plans, inspection, application and readback | Unity, Input | [`docs/Content_Production_Pipeline.md`](../../releases/2.9.1/plugins/ainvil/docs/Content_Production_Pipeline.md) |
| `pixel-contract` | preflight | Define pixel-grid, asset and deterministic QA evidence | Unity, Input, Face Asset QA, Deterministic Content QA | [`docs/Production_QA_Contracts.md`](../../releases/2.9.1/plugins/ainvil/docs/Production_QA_Contracts.md) |
| `quality` | detail | Look up production review criteria on demand | Orchestrator, GDD, Unity, Input | [`docs/Production_Core_Review_Criteria.md`](../../releases/2.9.1/plugins/ainvil/docs/Production_Core_Review_Criteria.md) |
| `playbook-index` | search | Search integration guidance without treating a hit as a read | Orchestrator, GDD, Unity, Input | [`docs/Studio_Playbook_Integration_Guide.md`](../../releases/2.9.1/plugins/ainvil/docs/Studio_Playbook_Integration_Guide.md) |
| `planning` | professional | Prepare a no-effect proposal and identify missing scope or requirements | Model-Led planning stage | [Inline in catalog](../../releases/2.9.1/plugins/ainvil/core/phase3-catalog.json) |


