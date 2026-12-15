# AInvil

**English** · [한국어](README.ko.md) &nbsp; | &nbsp; [Quick start](#quick-start) · [Examples](#example-requests) · [Architecture](#architecture) · [Docs](#documentation)

**A game development harness for Codex that connects design decisions to playable results in Unity.**

Does a forecast actually change the best move? Did the button respond, or did the input request merely succeed? AInvil helps game designers and developers turn questions like these into checks against rules, code and game state.

![AInvil connects design intent, implementation and verification](docs/readme/overview.svg)

> **Which version can I use?** This repository contains the [0.6.0 prototype](plugins/ainvil/.codex-plugin/plugin.json). The **2.9.1** personal build described below is not included in this checkout or available here as a release. The quick start uses the public code only.

| | Public source · 0.6.0 | Personal build · 2.9.1 |
|---|---|---|
| Game development | Four skills for design, coordination, Unity and input | Nine skills and 65 catalog entries, including optional references and verification contracts |
| Analysis | Design reviews and project-specific checks | Three platform MCP tools for automation, context and bounded strategy search |
| Unity | 50 Bridge tool definitions, `Content-Length` framing | 55 definitions, `Content-Length` and newline-delimited JSON-RPC |
| Workflow | CLI, project state and validation reports | Model-led planning, scoped actions and review with a compatible host |

## From a rule to a playable check

**“The player must be able to reach every recovery target.”** A valid level graph is a start. The player can still spawn against a wall, miss a narrow opening or fail to interact with a target.

| Spawn view | After looking around |
|:---:|:---:|
| ![First-person view into a narrow passage at spawn](plugins/ainvil/reports/visual_review/screenshots/procedural_1226226135_spawn_initial.png) | ![An open room with yellow markers in view](plugins/ainvil/reports/visual_review/screenshots/procedural_1296144439_after_mouse_look.png) |

These are Unity captures from **different procedural layouts**, not a before/after comparison. In a separate [Dungeon Recovery case study](docs/ainvil/CASE_STUDY_DUNGEON_RECOVERY.md), checks found all three targets reachable on each of three fixed seeds. That leaves a different question for the person reviewing the screen: can a first-time player *see where to go*?

## Quick start

### 1. Explore the public prototype

Use Git and a recent Node.js runtime with built-in `fetch`. No Unity project or plugin installation is needed for these commands.

```sh
git clone https://github.com/AnchobyKim/AInvil.git
cd AInvil
node plugins/ainvil/cli/ainvil-cli.mjs help
node plugins/ainvil/cli/ainvil-cli.mjs status
```

Look for `AInvil CLI Prototype` in the help output. `status` reads the bundled workflow state and reports. It does **not** inspect a running Editor or certify your project.

<details>
<summary><b>2. Make the four skills available to Codex</b></summary>

For a host with local plugin support, follow the [local marketplace guide](https://developers.openai.com/plugins/build/plugins#install-a-local-plugin-manually). In a fresh clone, a repository-scoped `.agents/plugins/marketplace.json` can point to the plugin like this:

```json
{
  "name": "ainvil-local",
  "plugins": [{
    "name": "ainvil",
    "source": { "source": "local", "path": "./plugins/ainvil" },
    "policy": { "installation": "AVAILABLE", "authentication": "ON_INSTALL" },
    "category": "Productivity"
  }]
}
```

Use one marketplace entry. If a file already exists, merge the entry instead of replacing it. Reopen the host in the repository, install **ainvil** from **ainvil-local** and check that the four [skills](plugins/ainvil/skills) appear. Host support varies. The legacy setup scripts can change personal settings and caches; they are not needed for this route.

Try a design-only request with your own game design document (GDD):

> Review my GDD without editing files. Identify one choice where the same action always looks best. Give me a counterexample or explain what information is missing.

</details>

<details>
<summary><b>3. Connect a disposable Unity project and check it before editing</b></summary>

1. In a project copy, use Package Manager → **Add package from disk**. Select [the Bridge package.json](plugins/ainvil/unity-package/Packages/com.codex.unity-bridge/package.json). It declares Unity 2021.3 as its minimum, not a guarantee for every Editor version.
2. Let compilation finish. In the intended Editor choose **Tools → Codex Unity Bridge → Start Server**. Keep only that instance on the default loopback port.
3. For a direct, read-only status check, run this in PowerShell:

```powershell
$response = Invoke-RestMethod -Uri 'http://127.0.0.1:17777/rpc' -Method Post -ContentType 'application/json' -Body '{"method":"unity_get_status","params":{}}'
$response.result | Select-Object projectPath, activeScene, unityVersion, isCompiling
```

Check that `projectPath` points to the intended project’s `Assets` directory and that the scene matches. Stop if either is wrong. The HTTP response verifies the Editor endpoint, **not** the Model Context Protocol (MCP) connection.

4. For MCP, inspect the [plugin configuration](plugins/ainvil/.mcp.json), not the machine-specific root configuration. The [Node server](plugins/ainvil/mcp-server/server.mjs) needs a client that supports `Content-Length` on standard input/output. A newline-only client cannot use this public transport. Ask the host to read `unity_get_status` and `unity_compile_status` before authorizing any change. Use **Stop Server** when finished.

</details>

## Example requests

Start with the smallest question that could change your decision. Supply the rules, files or screenshots the model needs. Live actions require a connected Editor and permission to make the requested changes.

| Task | Try asking |
|---|---|
| System design | “Design a repair shop where spending now competes with saving for the next stage. Show two turns where the better choice changes.” |
| Balance | “From these public rules, compare expected payouts with and without one reroll. Show the probabilities and assumptions.” |
| Unity implementation | “In this scene copy, add a cooldown to the switch. Leave the scoring code alone. Save, reopen and check the value.” |
| Playtesting | “I clicked Start but nothing happened. Trace the input, the button event and the game state separately. Tell me which steps you could observe.” |
| UI | “Compare these two captures. Can a new player tell why production stopped? Mark the part of the screen that supports your answer.” |
| 3D art | “Compare this prop in Blender and Unity at gameplay distance. Check scale, material response and silhouette before suggesting more geometry.” |
| Pixel art | “The icons shimmer when the camera moves. Inspect the source pixels, import settings and UI scale. Suggest the smallest change to test.” |

These are requests to the model, not one-click commands. A screenshot review does not require an automatic Blender connection. The strategy solver below is specific to the personal build.

## Architecture

The **2.9.1** design lets the model choose whether to inspect, propose a change or revise a plan. A task contract records scope, permissions and required checks. A wording fix may stop at a diff. An input fix needs evidence that the game reacted.

```mermaid
flowchart TB
  H["Codex / model host"] --> C["Model-led Core · task contract"]
  C <--> S["Skills and selected references"]
  C --> P["Platform MCP"]
  P --> A["Strategy search"]
  C --> U["Unity Bridge"]
  U --> E["Unity Editor"]
  H -.-> X["External tools · Blender, build host"]
  E --> R["Evidence and review"]
  A --> R
  X -.-> R
  R --> H
```

This is a map of responsibilities, not a mandatory sequence. Dotted links involve external tools. Some development runs used a manual relay between the model and the host, not a native model connection. See the [public prototype architecture](docs/ainvil/ARCHITECTURE.md) for the code in this checkout.

### Specialist knowledge

| Available in | Skills and decisions |
|---|---|
| Both | `orchestrator` coordinates dependencies and handoffs. `gdd-agent` reviews loops, progression and economy. |
| Both | `unity-agent` handles Editor work. `input-agent` checks the path from a device action to a game response. |
| 2.9.1 | `game-systems` checks state transitions. `game-feel` reviews timing and feedback. `qa-root-cause` tests competing explanations for a failure. |
| 2.9.1 | `deterministic-content-qa` compares reproducible event traces. `face-asset-qa` checks that physical faces on a 3D asset map to the right logical values. |

A skill can select a reference for a specific task, such as pixel-art handoff or visual review. The 65 catalog entries are neither 65 agents nor a reading list for every request.

### Unity and strategy in practice

The Bridge groups Editor work into project and scene inspection, object and component edits, assets and materials, UI and animation, Play Mode and input, and compilation and test checks. The personal build adds four UI layout operations and a content pipeline operation. **Tool discovery does not prove every action ran successfully.**

- **A forecast can change score more than survival.** In *Night Shift*, a power-management prototype, a policy without future forecasts won 719 of 720 modeled cases. With forecasts it won 720, but expected shipments rose from 95.07 to 98.88. Comparing only wins would have hidden the trade-off. These are model calculations checked against game rules, not player-study results.
- **A render can hide an import problem.** The K-17 meter went through Blender render reviews, then separate Unity checks for materials, level of detail and collision. The authoring tools were external. A successful Blender render alone could not verify the Unity asset.

## Support and evidence

| Status | Scope |
|---|---|
| **Supported** | Public CLI inspection and skill source. In the separate 2.9.1 installation, all 432 plugin files matched the release manifest and the active Bridge returned project and compile status in Unity 6000.6.8f1. |
| **Conditional** | Live Editor actions depend on transport, project and permissions. Virtual input was checked in a dedicated Input System 1.20.1 setup. Exact strategy results require a bounded, trusted model of public game states. |
| **Experimental** | Model-led edit, build and replay cycles, independent review and checkpoint recovery with specific hosts and projects. |
| **Not yet supported** | Native model or automatic cloud-agent connections, universal input handling, automatic resume across arbitrary projects or fully autonomous production of any game. |

Strategy calls were independently checked in 2.9.0, not rerun after the 2.9.1 switch. The responding platform MCP process could not be directly tied to its script path. Neither lower model token usage nor statistically superior model performance has been established.

## Documentation

[Core](plugins/ainvil/core) · [Skills](plugins/ainvil/skills) · [CLI](plugins/ainvil/cli) · [Unity package](plugins/ainvil/unity-package) · [Validation](docs/ainvil/VALIDATION.md) · [Release levels](docs/ainvil/RELEASE_LEVELS.md)

**Next areas to investigate:** lighter workflows, more selective context, shader and source discovery, independent review, broader input and runtime compatibility, and reproducible evaluations.

**Contributing:** Include the public revision, host and Editor versions, minimal reproduction steps, expected behavior and observed result. Remove private project data from logs and screenshots.

**License:** The [plugin manifest](plugins/ainvil/.codex-plugin/plugin.json) lists MIT. This checkout has no repository-wide license file. Confirm applicable terms before redistributing code or assets.
