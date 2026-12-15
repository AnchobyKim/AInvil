# Unity Agent · Backend

## Unity Backend Policy

AInvil supports these Unity backend modes:

- `codex-unity-bridge`: default AInvil bridge via `plugins/ainvil/mcp-server/server.mjs` and `com.codex.unity-bridge`.
- `unity-official-mcp`: optional Unity official MCP relay exposed as a separate MCP server when Unity 6+ and the Unity AI Assistant package are installed.

When both are available:

- Prefer Codex Unity Bridge for AInvil live harness, compile gate, validation evidence, input bridge, and established `unity_*` tool workflows.
- Use Unity official MCP tools for Unity Editor inspection or operations that are better covered by Unity's official tool set.
- Record the backend used in validation evidence, handoffs, and remaining gaps.
- Do not assume official Unity MCP tool names match AInvil's `unity_*` tools. Inspect the connected tool list and schema before using them.

## Offline Unity Mode

If Unity is not running:

- Inspect project files statically.
- Treat scene/prefab YAML parsing as approximate.
- Prefer generating Editor scripts Unity can run later over direct YAML edits.
- Mark live scene application, compile, and runtime validation as pending.
- Still update planned registry/contracts and mark validation gaps.
