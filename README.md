<h1 align="center"><img src="docs/readme/overview.svg" alt="AInvil" width="1080"></h1>

<p align="center"><strong>Design the mechanic. Test the decision. Check it in Unity.</strong></p>

<p align="center">
  <a href="README.ko.md">한국어</a> ·
  <a href="https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1">Download 2.9.1</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="docs/readme/INSTALL.md">Install guide</a>
</p>

AInvil is a Codex toolkit for game developers. Review game rules, compare strategies, and check what actually happened in Unity. Connect the Editor only when your task needs it.

## See it in action

### Does the forecast change the best move?

Try this in Codex with AInvil enabled:

```text
Use AInvil's strategy tool without editing any files. Dry and rainy weather
are equally likely. The player sees an accurate forecast before choosing.
Opening wins only in dry weather; covering wins only in rain. The game ends
after that choice. Compare always opening with choosing based on the
forecast. Give exact win probabilities and one losing case. Say whether
this came from a tool call or a manual calculation.
```

**Actual 2.9.1 result: always open → 1/2; follow the forecast → 1/1.** Rain is the losing case for always opening. The published strategy tool reproduced this on a five-state example without launching Unity. [Run the same example](docs/readme/FIRST_RUN.md#try-strategy-search-without-unity).

## Quick start

1. **Download** [AInvil-2.9.1.zip](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/AInvil-2.9.1.zip). [Check the SHA-256](docs/readme/INSTALL.md#1-download-and-verify), extract to a new folder and run the command below from that folder. Expect `"version":"2.9.1"`.

   ```powershell
   node .\plugins\ainvil\cli\ainvil-cli.mjs --version
   ```

2. **Enable in Codex.** In a trusted test repository, [register the extracted plugin in a local marketplace](docs/readme/INSTALL.md#2-enable-the-plugin-in-codex). Restart the desktop app and select **ainvil** from that local marketplace. In a new chat, check version **2.9.1** and the **nine skills**.
3. **Connect Unity when needed.** Embed the included Bridge in a new or copied project's `Packages` folder. After compilation, choose **Tools → Codex Unity Bridge → Start Server**. Ask for the project path, active scene and compile status before permitting edits. [Exact files, menu and read checks →](docs/readme/INSTALL.md#3-connect-a-unity-project-copy)

Checked on **Windows x64 / Node.js v24.15.0**. The [2.9.1 release](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1) and [versioned source](releases/2.9.1) are current; the root `plugins/ainvil` and `UnityPackage` are legacy reference material.

## What you can do

| Task | What to provide or ask | What you get |
|---|---|---|
| **Design review** | A draft GDD or rule. Ask which choice is always best. | Assumptions, a counterexample if found, or a playtest to try. No Unity Editor needed. |
| **Strategy and balance** | Game states, actions, odds, and what the player can see. | Policy-by-policy win chances and any losing branch found. Exact results require a supported finite-state model. |
| **Unity development** | A connected scene copy and a scoped request, such as “add a switch cooldown without changing scoring.” | The approved edit and checks like saving, reopening, and reading the value back. A Bridge connection and write permission are required. |
| **Input and visuals** | A reproducible click, a captured screen, or a prop to review at gameplay distance. | Separate input, UI and game-state checks, or a visual review grounded in the capture. Live input support depends on the project. |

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

**Live Unity check.** The installed 2.9.1 Bridge queried project and compile status in an isolated **Unity 6000.6.8f1** project and reported **0 compile errors**. This was a read check, not a scene edit, fresh compilation, or playtest. [Try the read-only checks](docs/readme/INSTALL.md#3-connect-a-unity-project-copy).

[2.9.1 verification details and limits](docs/readme/VERIFICATION.md) · [Earlier Dungeon Recovery case study](docs/ainvil/CASE_STUDY_DUNGEON_RECOVERY.md)

## Documentation

[Install and verify](docs/readme/INSTALL.md) · [First run and troubleshooting](docs/readme/FIRST_RUN.md) · [Release notes](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1) · [Earlier validation notes](docs/ainvil/VALIDATION.md)

When reporting an issue, include AInvil, host and Unity versions, the smallest steps to reproduce, and what you expected versus what happened. Remove private paths and project data. The [plugin manifest](releases/2.9.1/plugins/ainvil/.codex-plugin/plugin.json) lists MIT; there is no repository-wide LICENSE file.
