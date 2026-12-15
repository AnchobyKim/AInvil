# AInvil 2.9.1 verification and limits

[한국어](VERIFICATION.ko.md) · [Back to README](../../README.md)

| Check | Evidence |
|---|---|
| **2.9.1 in Codex** | The active plugin matched its **432-file** manifest, and all **nine skills** were selected. |
| **Platform and Bridge tool discovery** | In a standalone test of the published snapshot, the platform listed **three** tools and the Bridge listed **55** using both `Content-Length` and newline-delimited JSON-RPC. This did not launch Unity. |
| **Live Unity read connection** | The installed Bridge queried project and compile status in an isolated **Unity 6000.6.8f1** project. The package declares 2021.3 as the minimum; other versions were not all tested. |

## Limits and conditions

- Editor changes require the correct project, the right Bridge and explicit permission. The **55 definitions** are not 55 live operation tests. Earlier virtual-input work was scoped to an **Input System 1.20.1** fixture, not universal input.
- The earlier active strategy tool call was verified on 2.9.0. The [2.9.1 first-run example](FIRST_RUN.md#try-strategy-search-without-unity) ran against standalone platform MCP, not the active Codex installation. Direct process-to-script attribution for the active platform MCP and rollback of the final active installation were not verified.
- Model-led edit, build, replay and checkpoint continuation were explored with specific hosts and projects. The default release does not provide native model linkage, automatic cloud-agent dispatch, general automatic resume or universal autonomous game production. No measured token savings or statistically established model-performance gain is claimed.
