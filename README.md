<h1 align="center"><img src="docs/readme/overview.svg" alt="AInvil" width="1080"></h1>

<p align="center"><strong>Design the mechanic. Test the decision. Check it in Unity.</strong></p>

<p align="center">
  <a href="https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1"><img alt="Release v2.9.1" src="https://img.shields.io/badge/Release-v2.9.1-2563eb"></a>
  <a href="#quick-start"><img alt="Codex local plugin" src="https://img.shields.io/badge/Codex-local_plugin-334155"></a>
  <a href="docs/readme/FIRST_RUN.md#unity-compatibility-and-connections"><img alt="Unity Bridge 0.7.0" src="https://img.shields.io/badge/Unity_Bridge-0.7.0-334155"></a>
  <a href="#what-was-verified"><img alt="MCP over stdio" src="https://img.shields.io/badge/MCP-stdio-334155"></a>
</p>

<p align="center">
  <a href="README.ko.md">한국어</a> ·
  <a href="https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1">Download 2.9.1</a> ·
  <a href="#see-it-in-action">Showcase</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#what-you-can-do">Workflows</a> ·
  <a href="docs/readme/INSTALL.md">Install guide</a>
</p>


**AInvil is a Codex toolkit for game design, strategy analysis and Unity development.** Ask whether a mechanic creates a real choice, try a change in a project copy, then check what the game actually did. Start with a design question; connect Unity when you need the Editor.

> **Try it first:** “Without editing files, tell me whether this repair-shop rule always makes the same choice best. Give me a counterexample or one playtest.”

## See it in action

### Unity · Can the player actually get there?

| First layout: spawn view | Second layout: after looking around |
|:---:|:---:|
| ![First-person view from spawn looking into a narrow passage](plugins/ainvil/reports/visual_review/screenshots/procedural_1226226135_spawn_initial.png) | ![Open room with yellow markers in view](plugins/ainvil/reports/visual_review/screenshots/procedural_1296144439_after_mouse_look.png) |

In the earlier **[Dungeon Recovery case study](docs/ainvil/CASE_STUDY_DUNGEON_RECOVERY.md)**, all three recovery targets were reachable on each of three fixed seeds. These real Unity captures are from **different generated layouts**, not a before/after pair or a 2.9.1 regression. A route can exist and still be hard for a new player to spot.

### Strategy · Is the forecast worth showing?

> Dry or wet, each equally likely. Opening wins in dry weather; covering wins in wet weather. The forecast is visible before the choice.

| Always open | Respond to the forecast |
|:---:|:---:|
| **1/2** chance to win | **1/1** chance to win |

The published **2.9.1 strategy tool** reproduced these exact results on a five-state graph without launching Unity. [Try the same example](docs/readme/FIRST_RUN.md#try-strategy-search-without-unity). It checks the declared rules, not whether real players understand or enjoy the choice.

## Quick start

1. **Download** [AInvil-2.9.1.zip](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/AInvil-2.9.1.zip). [Check the SHA-256](docs/readme/INSTALL.md#1-download-and-verify), extract to a new folder and run the command below from that folder. Expect `"version":"2.9.1"`.

   ```powershell
   node .\plugins\ainvil\cli\ainvil-cli.mjs --version
   ```

2. **Enable in Codex.** In a trusted test repository, [register the extracted plugin in a local marketplace](docs/readme/INSTALL.md#2-enable-the-plugin-in-codex). Restart the desktop app and select **ainvil** from that local marketplace. In a new chat, check version **2.9.1** and the **nine skills**.
3. **Connect Unity when needed.** Embed the included Bridge in a new or copied project's `Packages` folder. After compilation, choose **Tools → Codex Unity Bridge → Start Server**. Ask for the project path, active scene and compile status before permitting edits. [Exact files, menu and read checks →](docs/readme/INSTALL.md#3-connect-a-unity-project-copy)

Checked on **Windows x64 / Node.js v24.15.0**. The [2.9.1 release](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1) and [versioned source](releases/2.9.1) are current; the root `plugins/ainvil` and `UnityPackage` are legacy reference material.

## What you can do

| Workflow | Start with a request like this |
|---|---|
| **Design and systems** | “Review this GDD without editing it. Which choice is always best? Find a counterexample or propose a playtest.” |
| **Balance and strategy** | “Compare a fixed action sequence with a policy that uses only what the player can see. Show an exact losing branch if there is one.” |
| **Unity production** | “In this scene copy, add a cooldown to the switch. Leave scoring alone. Save, reopen and check the value.” |
| **Playability and presentation** | “The click was sent but the button didn't react. Trace input, UI and game state separately.” Or: “Can a new player tell from this capture why production stopped?” |
| **3D and pixel art** | “Compare this prop in Blender and Unity at gameplay distance.” Or: “Check pixel-art import and UI scale before redrawing these blurry icons.” |

**How the pieces fit:** Codex chooses the work, the [skills](releases/2.9.1/plugins/ainvil/skills) supply relevant expertise, and the task contract can specify permissions and evidence. The [plugin configuration](releases/2.9.1/plugins/ainvil/.mcp.json) connects two MCP servers: `ainvil-platform` for automation, context and bounded strategy search; `unity-bridge` for local Editor operations. A simple design review does not need a running Editor or a production pipeline.

<details>
<summary><strong>Nine specialist skills and their roles</strong></summary>

| Skills | Role |
|---|---|
| `orchestrator`, `gdd-agent` | Coordinate work and review the game loop, progression and economy. |
| `game-systems`, `game-feel`, `qa-root-cause` | Check rules and state transitions, tune timing and feedback, and distinguish failure causes. |
| `unity-agent`, `input-agent` | Work in the Editor and trace input through to the game. |
| `deterministic-content-qa`, `face-asset-qa` | Check reproducible game traces and map physical asset faces to logical values. |

The knowledge catalog has **65 entries**, including optional references and verification requirements, not 65 agents. Use the references that fit the work.

</details>

## What was verified

| Check | Evidence |
|---|---|
| **2.9.1 in Codex** | The active plugin matched its **432-file** manifest, and all **nine skills** were selected. |
| **Platform and Bridge tool discovery** | In a standalone test of the published snapshot, the platform listed **three** tools and the Bridge listed **55** using both `Content-Length` and newline-delimited JSON-RPC. This did not launch Unity. |
| **Live Unity read connection** | The installed Bridge queried project and compile status in an isolated **Unity 6000.6.8f1** project. The package declares 2021.3 as the minimum; other versions were not all tested. |

<details>
<summary><strong>Limits and conditions</strong></summary>

- Editor changes require the correct project, the right Bridge and explicit permission. The **55 definitions** are not 55 live operation tests. Earlier virtual-input work was scoped to an **Input System 1.20.1** fixture, not universal input.
- The earlier active strategy tool call was verified on 2.9.0. The 2.9.1 example above ran against standalone platform MCP, not the active Codex installation. Direct process-to-script attribution for the active platform MCP and rollback of the final active installation were not verified.
- Model-led edit, build, replay and checkpoint continuation were explored with specific hosts and projects. The default release does not provide native model linkage, automatic cloud-agent dispatch, general automatic resume or universal autonomous game production. No measured token savings or statistically established model-performance gain is claimed.

</details>

## Documentation

[Install and verify](docs/readme/INSTALL.md) · [First run and troubleshooting](docs/readme/FIRST_RUN.md) · [Release notes](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1) · [Earlier validation notes](docs/ainvil/VALIDATION.md)

When reporting an issue, include AInvil, host and Unity versions, the smallest steps to reproduce, and what you expected versus what happened. Remove private paths and project data. The [plugin manifest](releases/2.9.1/plugins/ainvil/.codex-plugin/plugin.json) lists MIT; there is no repository-wide LICENSE file.
