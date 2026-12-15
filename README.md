# AInvil

**English** · [한국어](README.ko.md) · [Get 2.9.1](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1) · [Quick start](#quick-start) · [Examples](#example-requests) · [Architecture](#architecture)

**A game development harness for Codex that connects design decisions to playable results in Unity.**

Does a forecast change the best move? Did the button respond, or did the input request merely succeed? AInvil helps game developers answer these questions with game rules, code and observations from a running project.

![AInvil connects design intent, implementation and verification](docs/readme/overview.svg)

**Latest release: [AInvil 2.9.1](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1).** Start with the release ZIP or browse the [versioned source snapshot](releases/2.9.1). The older root-level `plugins/ainvil` and `UnityPackage` are legacy reference material, not installation sources for 2.9.1.

| Capability | What you can do |
|---|---|
| **Game design and specialist guidance** | Use nine skills to review design, systems, game feel, art assets, implementation, input and QA. The 65 catalog entries include selective references and verification requirements, not 65 agents. |
| **Strategy analysis** | Compare fixed and adaptive policies over a bounded graph of public game states. The platform MCP exposes three tools for automation, context and strategy search. |
| **Unity integration** | Inspect projects and scenes, work on approved assets and components, and check compilation or Play Mode. Unity Bridge 0.7.0 exposes 55 tool definitions and accepts both `Content-Length` and newline-delimited JSON-RPC. |
| **Evidence before completion** | Keep a model's plan, an action request and a verified result distinct. Model-led edit and playtest workflows require the appropriate host, project setup and permissions. |

## Quick start

### 1. Download and check the package

The release was checked on **Windows x64 with Node.js v24.15.0**. Git is optional. You do not need Codex or Unity to check the CLI.

1. Download [AInvil-2.9.1.zip](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/AInvil-2.9.1.zip) and [SHA256SUMS.txt](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/SHA256SUMS.txt). Compare the hash before extracting:

   ```powershell
   Get-FileHash .\AInvil-2.9.1.zip -Algorithm SHA256
   ```

2. Extract to a new folder. From its root, run:

   ```powershell
   node .\plugins\ainvil\cli\ainvil-cli.mjs --version
   node .\plugins\ainvil\cli\ainvil-cli.mjs help
   ```

   The version output should identify AInvil `2.9.1`. This checks the extracted CLI, not which plugin your host loaded. Use the named release asset rather than GitHub's automatically generated source ZIP for the checksummed package.

### 2. Use the skills in Codex

Use a Codex host that supports local plugins, such as Codex in the ChatGPT desktop app. Follow the [local marketplace setup](https://developers.openai.com/plugins/build/plugins#install-a-local-plugin-manually).

<details>
<summary><b>Example: a separate repository-scoped marketplace</b></summary>

Copy the intact `plugins/ainvil` directory **from the extracted 2.9.1 package** into `plugins/ainvil` in a trusted test repository. Add the following to that repository's `.agents/plugins/marketplace.json`, or merge the entry if a marketplace file already exists.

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

Reopen the desktop app and enable the local entry. Use a single registration for the copy you intend to test. Verify the **2.9.1** version and visible skills before proceeding. Do not overwrite the host's plugin cache or run the legacy installers at the root of this repository. Showing up in the marketplace does not verify MCP or a live Editor connection.

</details>

Try a design-only request without granting write access:

> Review my game design document without editing it. Identify one choice where the same action always seems best. Give me a counterexample or tell me what information is missing.

### 3. Connect Unity only when you need it

1. In a **new or copied** Unity project, embed `plugins/ainvil/unity-package/Packages/com.codex.unity-bridge` from the extracted package under the project's `Packages` directory. The [separate Bridge ZIP](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/AInvil-Bridge-2.9.1.zip) contains the same Bridge; do not install both. Its package declares Unity 2021.3 as the minimum. The active Bridge read test was on Unity **6000.6.8f1**, not on every version between the two.
2. After compilation finishes, choose **Tools → Codex Unity Bridge → Start Server** in the intended Editor. The default endpoint is local: `http://127.0.0.1:17777/rpc`. Run only one Editor listener on that port.
3. Ask Codex to read the project, active scene and compilation state before letting it make changes. Check the returned project path and scene against the intended copy. The plugin's `.mcp.json` starts the Node servers from the plugin root; the root-level legacy configuration in this repository is not used. If the wrong Editor answers or two Bridge entries compete, stop and check which ones are loaded before retrying.

<details>
<summary><b>Optional: check the Editor endpoint directly</b></summary>

```powershell
$response = Invoke-RestMethod -Uri 'http://127.0.0.1:17777/rpc' -Method Post -ContentType 'application/json' -Body '{"method":"unity_get_status","params":{}}'
$response.result | Select-Object projectPath, activeScene, unityVersion, isCompiling
```

`projectPath` should point to the intended project's `Assets` folder. The HTTP result checks the local Editor endpoint, not the MCP transport or which host plugin is loaded. When finished, use **Stop Server**. No firewall changes or non-local listener are needed for this local check.

</details>

## Example requests

Provide the rules, files or screenshots the model needs. Use a live Editor only for tasks that require it.

| Task | Try asking |
|---|---|
| System design | “Design a repair shop where spending now competes with saving for the next stage. Show two turns where the better choice changes.” |
| Balance | “From these public rules, compare the expected payout with and without a reroll. Show the assumptions, probabilities and any cases where the answer changes.” |
| Unity implementation | “In this scene copy, add a cooldown to the switch. Leave scoring alone. Save, reopen and verify the value.” |
| Playtesting | “I clicked Start but nothing happened. Trace the input, the button event and the game state separately. Tell me what you actually observed.” |
| UI | “Compare these captures. Can a new player tell why production stopped? Point to the part of the screen that supports your answer.” |
| 3D art | “Compare this prop in Blender and Unity at gameplay distance. Check scale, material response and silhouette before suggesting more geometry.” |
| Pixel art | “The icons shimmer when the camera moves. Inspect the source pixels, import settings and UI scale. Suggest the smallest change to test.” |

A text prompt does not grant tools, permissions or an automatic Blender connection. Exact strategy results require a supported, bounded model of the game.

## Architecture

The model chooses whether to investigate, propose changes or revise a plan. A task contract can specify scope, permissions and required checks. A text edit may stop at a diff. An input fix needs evidence that the game responded.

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

This is a map of responsibilities, not a mandatory sequence. Dotted paths require external tools. Some development trials relayed requests and results manually between the model and the host. Native model linkage and automatic cloud-agent dispatch are not part of the standard setup.

| Specialist skills | Role |
|---|---|
| `orchestrator`, `gdd-agent` | Coordinate dependencies and review loops, growth and economy. |
| `unity-agent`, `input-agent` | Work in the Editor and trace the path from an input action to a game response. |
| `game-systems`, `game-feel`, `qa-root-cause` | Review state transitions, timing and feedback; test competing explanations for a failure. |
| `deterministic-content-qa`, `face-asset-qa` | Compare reproducible event traces and verify that an asset's physical faces map to the right game values. |

## From a rule to a playable check

| Spawn view | After looking around |
|:---:|:---:|
| ![First-person view into a narrow passage at spawn](plugins/ainvil/reports/visual_review/screenshots/procedural_1226226135_spawn_initial.png) | ![An open room with yellow markers in view](plugins/ainvil/reports/visual_review/screenshots/procedural_1296144439_after_mouse_look.png) |

“Can the player reach every recovery target?” In the earlier [Dungeon Recovery case study](docs/ainvil/CASE_STUDY_DUNGEON_RECOVERY.md), checks found all three targets reachable on each of three fixed seeds. The Unity captures above show **different procedural layouts**, not a before/after comparison or a 2.9.1 regression. Reachability still does not tell you whether a new player can *see where to go*.

- **Forecasts can change score more than survival.** In the *Night Shift* prototype, a policy without future forecasts won 719 of 720 modeled cases. With forecasts it won 720, but expected shipments rose from 95.07 to 98.88. These are calculations checked against game rules, not a player study or a comparison of AI models.
- **An asset needs two checks.** The K-17 meter was revised using Blender renders, then separately checked for materials, level of detail and collision in Unity. Blender authoring was done with external tools, not by the default Unity Bridge.

## Support and evidence

| Status | Scope |
|---|---|
| **Supported** | The released CLI and skills, platform MCP, and the active Bridge read path. In the final installation, the 432 plugin files matched the manifest, nine skills were selected, 55 Bridge tools appeared, and the active Bridge returned project and compile status. |
| **Conditional** | Live edits and playtesting depend on host, project identity and permissions. Dedicated virtual input used Input System 1.20.1; it does not certify every input setup. Exact strategy analysis requires trusted public-state inputs within the tool's supported scope. |
| **Experimental** | Model-led edit, build and replay cycles, independent review, and checkpoint continuation with specific hosts and projects. |
| **Not yet supported** | Native model/automatic cloud-agent connections, universal input, automatic continuation in arbitrary projects, or general fully autonomous game production. |

Strategy calls were independently checked on 2.9.0 and not repeated after the 2.9.1 switch. Direct linkage from the responding platform MCP process to its script path and rollback of the final active installation were not verified. No measured model token savings or statistically established model performance gains are claimed.

## Documentation

[Release and downloads](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1) · [2.9.1 source](releases/2.9.1) · [2.9.1 skills](releases/2.9.1/plugins/ainvil/skills) · [2.9.1 MCP configuration](releases/2.9.1/plugins/ainvil/.mcp.json) · [Earlier validation notes](docs/ainvil/VALIDATION.md)

Potential next steps include lighter workflows and more selective context, shader and source discovery, independent review, broader input and runtime compatibility, and reproducible evaluation.

**Contributing:** Include the version, host and Editor versions, reproduction steps, expected behavior and observed result. Remove private paths and project data from logs or screenshots.

**License:** The [2.9.1 plugin manifest](releases/2.9.1/plugins/ainvil/.codex-plugin/plugin.json) lists MIT. This repository has no repository-wide LICENSE file. Check applicable terms before redistributing code or assets.
