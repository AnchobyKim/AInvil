<h1 align="center"><img src="docs/readme/overview.svg" alt="AInvil" width="1080"></h1>

<p align="center"><strong>A model-led game development harness for Codex.</strong></p>

<p align="center">
  <a href="https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1"><img alt="Release v2.9.1" src="https://img.shields.io/badge/Release-v2.9.1-2563eb"></a>
  <a href="#quick-start"><img alt="Codex local plugin" src="https://img.shields.io/badge/Codex-local_plugin-334155"></a>
  <a href="#unity-integration"><img alt="Unity Bridge 0.7.0" src="https://img.shields.io/badge/Unity_Bridge-0.7.0-334155"></a>
  <a href="#validation-and-compatibility"><img alt="Verified on Windows x64" src="https://img.shields.io/badge/Verified_on-Windows_x64-334155"></a>
</p>

<p align="center">
  <a href="README.ko.md">한국어</a> ·
  <a href="https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1">Download 2.9.1</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#showcase">Showcase</a> ·
  <a href="#model-led-architecture">Architecture</a> ·
  <a href="#repository-and-documentation">Docs</a>
</p>

## What is AInvil?

**AInvil is a model-led game development harness for Codex.** It brings game-development knowledge, a strategy solver and a Unity Editor bridge together so you can test a design decision against rules, code and actual game state. Codex remains the model host. Start with the work you need; a design review does not require opening Unity.

| Capability | What it helps you do |
|---|---|
| **Game design** | Review the core loop, progression and whether choices are meaningful. |
| **Systems and strategy** | Compare policies, calculate exact outcomes in a declared public-state model and find counterexamples. |
| **Unity development** | Inspect scenes, make approved changes in a project copy and check what persisted. |
| **Gameplay and input QA** | Separate input requests, UI events and observed game responses. |
| **Art and visual review** | Use real game views or external renders to check readability, feedback and imported assets. |
| **Evidence and review** | Distinguish a plan, a completed edit, a verified result and work that was not tested. |

**What's in 2.9.1:** **9** specialist skills, **65** knowledge and contract entries, **3** platform MCP tools and **55** Unity Bridge tool definitions. Catalog entries are not independent agents, and tool discovery does not prove a live operation.

## Showcase

### Night Shift · From a factory rule to a clearer playtest

**Night Shift** is a small Unity strategy prototype: choose machines, manage power and heat, and meet shipment targets across three shifts. It illustrates a development workflow, not the output of one autonomous 2.9.1 run.

1. **Design:** Define the shift loop and the trade-off between running a machine now and preserving capacity for later.
2. **Analyze:** Compare a policy without a future forecast against one that sees future power and rush orders. The exact probability of clearing all shifts was **719/720** versus **1/1** in the declared settings; expected shipments rose from **95.07 to 98.88**. The forecast changed expected output more than survival. These are calculations checked against game rules, not win rates from playtesters.
3. **Build and observe:** The Unity prototype rendered the effects of power, heat and production. Actual game observations exposed a mismatch: at **5 power available and 6 required**, the furnace looked active even though the action was refused.
4. **Revise:** V2R stopped the blocked machines' effects while keeping the red selection indicators. The comparison below isolates that visual change; rule outcomes were checked separately.
5. **Retest:** In a later RC1 test of the unchanged V2R player, Windows software keyboard and mouse input produced a loss, a same-seed retry, completion of all three shifts, victory and a fresh start. This is separate from the scripted images and does not certify universal AInvil virtual input.

| Earlier UI (V0 drawing path) | Revised UI (V2R) |
|:---:|:---:|
| ![Night Shift earlier UI in a power shortage, with five power available and six required](docs/readme/showcase/night-shift-v0.jpg) | ![Night Shift V2R shows a blocked machine while retaining the red selection, in the same condition](docs/readme/showcase/night-shift-v2r.jpg) |

These are two matched Windows renders from the **same scripted power-shortage state in one comparison build**; V0 is the earlier drawing path, not a second executable. They are not footage of live input. The development work combined model decisions with manual relay and authorized Windows host actions for builds, renders and retesting. The default 2.9.1 plugin does not run that development workflow automatically.

### K-17 · Check the asset where it will be used

<p align="center"><a href="docs/readme/CASE_STUDIES.md"><img src="docs/readme/showcase/k17-blender.jpg" width="300" alt="Actual Blender render of the K-17 industrial meter"></a><br><sub>Blender render of a fictional game prop. See the separate Unity import in the case study.</sub></p>

The industrial meter was modeled in Blender, reviewed from actual renders, revised and separately checked after import in Unity. The tested mesh levels were **11,486 triangles** at LOD0 and **2,446** at LOD1, about **78.7% fewer triangles** at the lower level. Unity checks covered materials, body collision and LOD selection at fixed near and far test positions. [See the separate Unity view and exact LOD distances](docs/readme/CASE_STUDIES.md). Triangle count is not a frame-rate result. Blender authoring used external tools, not a Blender service bundled with AInvil.

In the earlier [Dungeon Recovery case study](https://github.com/AnchobyKim/AInvil/blob/f802abddcf2f753e4d202a2a44d9f56f9da9e3fb/docs/ainvil/CASE_STUDY_DUNGEON_RECOVERY.md), all three targets were reachable on each of three fixed seeds. A route existing and a route being easy to spot are different checks.

[Case notes, methods and evidence boundaries](docs/readme/CASE_STUDIES.md)

## Quick start

1. **Download and verify.** Get [AInvil-2.9.1.zip](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/AInvil-2.9.1.zip), [compare its SHA-256](docs/readme/INSTALL.md#1-download-and-verify) and extract it into a new folder. Run from the extracted root:

   ```powershell
   node .\plugins\ainvil\cli\ainvil-cli.mjs --version
   ```

   Expect `"version":"2.9.1"`. This checks the extracted CLI, not the host's loaded plugin. The separate [Bridge ZIP](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/AInvil-Bridge-2.9.1.zip) contains the same Bridge implementation as the basic release; do not install both.

2. **Enable in Codex.** In a trusted test repository, [register the extracted plugin in a local marketplace](docs/readme/INSTALL.md#2-enable-the-plugin-in-codex). Fully restart the desktop app, enable **ainvil** from the intended local marketplace, then check **2.9.1** and the **nine skills** in a fresh chat. Keep existing plugin caches intact when installing.
3. **Try the forecast example.** In Codex with AInvil enabled, paste this request. It does not need Unity or project files.

   ```text
   Use AInvil's strategy tool without editing any files. Dry and rainy weather
   are equally likely. The player sees an accurate forecast before choosing.
   Opening wins only in dry weather; covering wins only in rain. The game ends
   after that choice. Compare always opening with choosing based on the
   forecast. Give exact win probabilities and one losing case. Say whether
   this came from a tool call or a manual calculation.
   ```

   **Actual 2.9.1 result: always open → 1/2; follow the forecast → 1/1.** In the losing branch, the player sees rain and opens anyway. A standalone test of the published 2.9.1 platform MCP reproduced it on a five-state graph, without launching Codex or Unity. [Run the same example](docs/readme/FIRST_RUN.md#try-strategy-search-without-unity).

4. **Connect Unity when the task needs it.** Copy the bundled Bridge into a new or copied project's `Packages` folder. After compilation, choose **Tools → Codex Unity Bridge → Start Server**. First ask for the project path, active scene and compile status, with **no edits yet**. [Exact paths and connection checks](docs/readme/INSTALL.md#3-connect-a-unity-project-copy).

Release checks used **Windows x64 / Node.js v24.15.0**. [Installation](docs/readme/INSTALL.md) · [First run and troubleshooting](docs/readme/FIRST_RUN.md)

## What you can do

| Your task | Ask something like | What to check |
|---|---|---|
| **Game design** | “Review this roguelite's progression. When does one build beat every alternative?” | Assumptions, game loops, exceptions and a proposed counterexample or playtest. No Editor needed. |
| **Systems and balance** | “For my current hand, compare scoring now with rerolling two dice.” | Define the actual outcomes, what the player can see and the success target. Compare declared probabilities or rewards, not an invented game model. |
| **Unity development** | “In this copy, add a cooldown to the switch without changing scoring.” | Inspect first, then verify the approved edit after saving and reopening the scene. Requires the Bridge and write permission. |
| **Input and gameplay QA** | “The button highlights but doesn't trigger the skill. Where does the signal stop?” | Separate input dispatch, UI events and game-state changes. Real input verification depends on the project and instrumentation. |
| **Art and visual review** | “Can a new player tell from this screenshot why production stopped?” or “Compare this prop in Blender and Unity at gameplay distance.” | Use the actual capture, import settings or render. External art tools need their own access; a render is not a Unity import test. |
| **Root cause analysis** | “The same seed diverges after loading a save. Find the first different event.” | Reproduce, compare traces and isolate RNG, effect order or serialized state before proposing a fix. |

### A workflow sized to the task

![Workflow from understanding the request and selecting expertise to scoped action, observation, review and replanning](docs/readme/showcase/workflow.svg)

For a design discussion, stop once the uncertainty and next test are clear. For a small UI change, compare the same game state before and after. For a cross-system change, agree on the protected rules and regression cases first. A plan can change when new evidence contradicts it; a method is not proved merely because it was proposed.

## Model-led architecture

**The model chooses the work. Contracts and evidence set its boundaries.** The ordinary Codex path uses the plugin, skills and two MCP servers. The repository also ships model-led Core modules for an explicit plan-and-review flow. The default Codex path does not automatically run that experimental flow for every request.

![AInvil architecture: default Codex plugin and MCP paths, with a separate opt-in model-led Core path](docs/readme/showcase/architecture.svg)

| Layer | Responsibility |
|---|---|
| **Codex host** | Runs the model, exposes tools and prompts for permissions. Installing AInvil does not install a new model provider or start cloud subagents. |
| **Skills and context** | Provide domain guidance and select relevant references. The staged context path preserves required references and can stop when critical material is missing rather than silently dropping it. |
| **Model-led Core** | Task contracts carry scopes, allowed operations, constraints and completion checks. The entry points validate plan steps, can record observations, and support revision and review in compatible host paths. |
| **Platform MCP** | `ainvil_automation` carries supported project actions; `ainvil_context` can index and retrieve bounded relevant context; `ainvil_strategy_search` evaluates a self-contained public graph. Context and automation are **not** generally read-only. |
| **Unity Bridge** | Runs Editor RPC via the project package. Tool discovery, actual project identity, action permissions and execution evidence are distinct checks. |
| **Evidence and review** | Compare state, fingerprints or traces where supported. Records can be stale after a source or project change; a previous success is not evidence for a different run. |

The planning profile is opt-in; the Unity replay/edit profiles additionally need a compatible execution host. External Blender work, player input fixtures and manual model relay are not native connections provided by a standard install. [Source map and runtime boundaries](docs/readme/ARCHITECTURE.md)

## Specialist knowledge

A prompt can use several perspectives without starting several agents. “Jumping feels floaty” can call for game feel, input observation and a small Unity experiment. “The same seed diverges” points toward deterministic QA and root-cause testing. These are **routing examples**, not a claim that arbitrary text always selects the same references.

| Skill | Use it to |
|---|---|
| `orchestrator` | Coordinate design, Unity and input handoffs when more than one area owns the work. |
| `gdd-agent` | Turn design intent into loops, progression, economy and checkable design requirements. |
| `unity-agent` | Inspect, implement and verify an approved Unity change. |
| `input-agent` | Specify input behavior; distinguish input dispatch, UI action and runtime response. |
| `game-systems` | Inspect rules, state transitions, invariants and alternative systems. |
| `game-feel` | Review control response, feedback, timing and recovery. |
| `qa-root-cause` | Propose competing failure hypotheses and experiments that separate them. |
| `deterministic-content-qa` | Compare seeded effect order, RNG draws, replay and save/resume traces against expectations. |
| `face-asset-qa` | Verify that a physical face and settlement pose map to the correct game value, even with repeated display values. |

The **65 catalog entries** include specialist reference material, shared instructions and execution/verification contracts, not 65 independent skills. Task-specific examples include economy and scoring, visual review, pixel-art handoff, Unity implementation and deterministic acceptance checks. The staged design keeps required material distinct from optional references. No model-token reduction has been measured. [Browse the skill and knowledge catalog](docs/readme/SKILL_CATALOG.md)

## Strategic analysis engine

Use the solver when you can describe states, legal actions and weighted outcomes. It evaluates finite **fully public** graphs through a pinned, data-only adapter rather than loading caller code or reading hidden game state.

| Question | Supported analysis |
|---|---|
| “What can I do if I react to what is visible?” | Solve for the best state-dependent policy by win probability in the declared graph. |
| “What if I always follow this plan?” | Evaluate a fixed action sequence or state-to-action policy. |
| “Where does the fixed plan fail?” | Compare the fixed sequence and adaptive policy; inspect a losing branch when present. |
| “Do other short sequences work?” | Enumerate in a bounded range, subject to state, depth, operation and time limits. |

Results can include exact rational win probability, expected reward and cost. The public graph tool **optimizes for winning**; reporting reward does not make it a general expected-reward optimizer. Exact means exact for the submitted graph within supported bounds. It does not establish hidden-information optimality, game rules-to-code equivalence, or real-player outcomes. [Modes, schema and model limits](docs/readme/STRATEGY_ANALYSIS.md)

## Unity integration

The bundled **0.7.0** Node Bridge receives MCP over stdio using `Content-Length` or newline-delimited UTF-8 JSON-RPC. It forwards requests to the project's Unity Editor package at the matching local HTTP endpoint. The package's capability identifier is **`0.7.0-content-ui`**. Check that the actual response comes from the intended project before allowing any write.

| Area | Examples from the 55 tool definitions |
|---|---|
| **Project, scenes and hierarchy** | `unity_get_status`, `unity_list_scenes`, `unity_get_hierarchy`, `unity_open_scene`, `unity_save_scene` |
| **Objects and components** | `unity_get_game_object`, `unity_add_component`, `unity_set_component_property` |
| **Assets, prefabs and UI** | `unity_find_assets`, `unity_create_prefab_instance`, `unity_assign_material`, `unity_apply_ui_layout` |
| **Editor and runtime checks** | `unity_compile_status`, `unity_get_console_logs`, `unity_run_editor_tests`, `unity_enter_play_mode`, `unity_exit_play_mode` |
| **Input and observations** | `unity_get_debug_state`, `unity_probe_validation_observation`, `unity_input_test_bridge` |

The first read check needs neither virtual input nor a fresh compile. Earlier isolated write/save/reopen/Play Mode and input tests are separate evidence from the final 2.9.1 read check. Input tests used a dedicated **Input System 1.20.1** fixture; arbitrary UI and input backends are not certified. [All 55 Unity tool definitions and conditions](docs/readme/UNITY_TOOLS.md)

## Evidence-based development

**A file edit is not a working game feature.** Check the evidence needed for the outcome you asked for:

- **Change:** Confirm the expected file or Editor object changed in the intended project and scope. Reopen saved work when persistence matters.
- **Execution:** Check compilation and the actual Play Mode or build that ran. An acknowledged input request is not a consumed input or a changed game state.
- **Behavior:** Compare the same seed, scene or state before and after, as appropriate. Use deterministic tests for rules and separate visual checks for readability.
- **Review:** Record procedures not run, whether a host was simulated, and which tasks need independent review. Do not carry old observations over to a different project or build.

The design priorities follow from that separation: give the model room to choose a method, load relevant knowledge rather than all of it, calculate what can be calculated, and stop at the approved project boundary. Gameplay quality still needs design judgment and real play.

## Validation and compatibility

| Status | What that means in 2.9.1 |
|---|---|
| **Supported** | CLI and local Codex plugin; the active plugin matched its **432-file** manifest and selected **nine skills**. Two MCP server registrations expose **three platform** and **55 Unity** tool definitions. The standalone published package initialized and listed Bridge tools under both supported framing styles. |
| **Conditional** | The final active Bridge queried the intended copy in **Unity 6000.6.8f1** and read back **zero reported compile errors**. This was a read check, not a fresh compile or live test of all 55 tools. Unity **2021.3** is the declared package minimum, not a compatibility matrix. Live changes and inputs require the matching Editor, project, tools and approvals. |
| **Experimental** | Host-specific model-led building, editing, replay, visual iteration and checkpoint continuation. |
| **Not supported or not established** | Native model or automatic cloud-agent linkage, universal input, general automatic resume and fully autonomous game production. Direct process-to-script attribution for the active platform MCP and rollback of the final active installation were unverified. No measured token savings or statistical model-quality advantage. |

The active strategy call was independently checked on **2.9.0** and was not repeated after switching the active installation to **2.9.1**. The forecast example above verified the standalone 2.9.1 platform MCP separately.

[What was tested, what was not](docs/readme/VERIFICATION.md)

## Repository and documentation

| Start here | Contents |
|---|---|
| [Release v2.9.1](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1) | Named ZIPs and published checksums. |
| [`releases/2.9.1`](releases/2.9.1) | Versioned source: [Core](releases/2.9.1/plugins/ainvil/core), [skills](releases/2.9.1/plugins/ainvil/skills), [MCP](releases/2.9.1/plugins/ainvil/mcp-server) and [Unity package](releases/2.9.1/plugins/ainvil/unity-package). The [legacy source and guides](https://github.com/AnchobyKim/AInvil/tree/f802abddcf2f753e4d202a2a44d9f56f9da9e3fb) are available in the repository history. |
| [Regression tests](tests/ainvil) | Run the checks against the published source with `node --test tests/ainvil/*.test.mjs`. |
| [Install](docs/readme/INSTALL.md) · [First run](docs/readme/FIRST_RUN.md) | Set up a trusted copy, confirm CLI/MCP/Editor independently and troubleshoot. |
| [Architecture](docs/readme/ARCHITECTURE.md) · [Skill catalog](docs/readme/SKILL_CATALOG.md) | Product boundaries, task contracts and selectable references. |
| [Strategy analysis](docs/readme/STRATEGY_ANALYSIS.md) · [Unity tools](docs/readme/UNITY_TOOLS.md) | Supported inputs, actions, limits and verification expectations. |
| [Case studies](docs/readme/CASE_STUDIES.md) · [Verification](docs/readme/VERIFICATION.md) | Historical demonstrations, released product checks and evidence limits. |

**Roadmap:** Improve context selection and light workflows, shader and source discovery, independent review, input compatibility, runtime continuation and reproducible evaluation. These are areas to explore, not release commitments.

**Contributing:** [Report an issue](https://github.com/AnchobyKim/AInvil/issues) with the AInvil, host and Unity versions, the smallest reproduction, and expected and actual results. Remove private project data, paths and credentials.

**License:** The [2.9.1 plugin manifest](releases/2.9.1/plugins/ainvil/.codex-plugin/plugin.json) lists MIT. There is no repository-wide LICENSE file; this README does not grant additional rights to code or assets.
