# AInvil 2.9.1: first run and troubleshooting

[Back to README](../../README.md) · [한국어](FIRST_RUN.ko.md)

Work through the checks in order. A passed check proves only that layer works.

| Layer | What to check | What it does not prove |
|---|---|---|
| Downloaded package | SHA-256 matches the [release checksums](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/SHA256SUMS.txt); `node ./plugins/ainvil/cli/ainvil-cli.mjs --version` returns `2.9.1` from the extracted folder. | That Codex loaded that copy. |
| Codex plugin | In a fresh trusted session, verify the selected local marketplace, AInvil `2.9.1` and the nine skills. | That either MCP server initialized. |
| Platform MCP | `ainvil-platform` reports version `2.9.1` and lists `ainvil_automation`, `ainvil_context` and `ainvil_strategy_search`. | A connection to an Editor. |
| Unity MCP | The bundled `unity-bridge` stdio server reports `0.7.0` and lists 55 tools. | That the intended Editor answered, or that all 55 operations work. |
| Live Editor | Read the project path, active scene, capability revision and compile status before allowing changes. | A fresh compile, Play Mode, or player input. |

The MCP commands in the [2.9.1 plugin config](../../releases/2.9.1/plugins/ainvil/.mcp.json) resolve from the **plugin directory**. The marketplace `source.path` resolves from the **marketplace root** (the repository root for a repo marketplace). These are different paths. No legacy root scripts, global MCP registration or cache edits are required for the repository-scoped test.

## Try strategy search without Unity

The strategy tool takes a finite, fully observable graph as data. It does not open your game or read hidden RNG. The other platform tools are **not** read-only by default: `ainvil_context` can update indexes or a meaning queue, and `ainvil_automation` depends on the action. Use only an approved project path and workspace for those tools.

In a Codex session with the 2.9.1 platform MCP available, try:

> Use AInvil's strategy tool without opening or modifying a project. A forecast reveals either dry or wet weather, equally likely. After seeing the forecast, the player may open or cover. Opening wins in dry weather and loses in wet weather; covering does the reverse. Each game ends after this choice. Compare the fixed sequence “observe, then always open” with a policy that uses the visible forecast. Give exact probabilities, a losing branch for the fixed sequence and the limits of the calculation. Don't claim a tool call if you calculated the answer yourself.

**Expected:** the fixed sequence wins **1/2**; adapting wins **1/1**. The fixed sequence loses when the visible forecast is wet and the player opens anyway. This was reproduced against the published 2.9.1 platform server in an isolated stdio test, using a five-state graph and no Unity Editor or active Codex session. It demonstrates a small declared ruleset, not actual game balance. If the tool is unavailable, the arithmetic is still checkable; treat that as a manual result.

## Unity compatibility and connections

| Item | Scope |
|---|---|
| AInvil release and Bridge identities | AInvil **2.9.1**, Node-side and Unity packages **0.7.0**, Editor status capability revision **`0.7.0-content-ui`**. The Editor revision is not the AInvil plugin version. |
| Unity Editor | Package minimum **2021.3**; final active read link verified on **6000.6.8f1**. No full compatibility matrix was tested. |
| Unity Input System | **1.20.1** in a dedicated earlier virtual-input fixture. Not required just to read Editor status and not a guarantee for other input setups. |
| Host to Node | MCP over stdio. The 2.9.1 bundled Bridge accepts `Content-Length` frames and one UTF-8 JSON message per line. |
| Node to Unity | Local HTTP JSON RPC at `http://127.0.0.1:17777/rpc` by default. The Node server and Editor must be able to reach that same loopback endpoint. |

Once the intended Editor's Bridge is running, these optional PowerShell calls check its **local HTTP endpoint** directly, without going through the Codex plugin:

```powershell
$uri = 'http://127.0.0.1:17777/rpc'
$status = Invoke-RestMethod -Uri $uri -Method Post -ContentType 'application/json' -Body '{"method":"unity_get_status","params":{}}'
$compile = Invoke-RestMethod -Uri $uri -Method Post -ContentType 'application/json' -Body '{"method":"unity_compile_status","params":{}}'
if (-not $status.result -or -not $compile.result) { throw 'Editor status check failed' }
$status.result | Select-Object projectPath, capabilityVersion, unityVersion
$status.result.activeScene.path
$compile.result | Select-Object isCompiling, compileErrorCount
```

Check that `projectPath` is the test project's `Assets` folder and `activeScene.path` is the scene you expect. A zero `compileErrorCount` means no errors were reported in that status call, not that the check triggered a build. Then compare with the two read-only MCP responses in Codex to confirm the host-to-Editor chain.

### If something does not match

| Symptom | Check before retrying |
|---|---|
| CLI cannot find `node` | Try `Get-Command node` and `node --version`. Confirm the host can start the intended Node runtime. The package was verified on Node v24.15.0. |
| Codex exposes old skills or version `0.6.0` | Verify the selected local marketplace and its source path, fully exit/restart and start a fresh chat. Keep the old cache intact; do not copy 2.9.1 files into it. |
| The platform tool list works, but Unity does not connect | These are separate servers. Confirm the project-only Unity package compiled, **Start Server** was used and the loopback endpoint responds. A cloud host's `127.0.0.1` is not automatically your Windows PC's. Do not expose the port or change firewall settings. |
| `initialize` times out or framing is invalid | Confirm the host selected the bundled 2.9.1 Bridge, not an old standalone registration. For a custom stdio client, send one UTF-8 JSON object followed by a newline, or a `Content-Length` frame whose length is in **UTF-8 bytes**, not characters. Do not send line-delimited MCP messages to the Editor's HTTP URL. |
| Port is in use, or a different project answers | Do not write to it. Check the Editor that owns `127.0.0.1:17777` and the selected Bridge registration. Stop a known test listener using that Editor's **Stop Server** command, with the owner's permission. For isolation, both the Editor listener port and the Node client's `UNITY_BRIDGE_URL` must agree. |
| Editor responds but scene or compile status is wrong | Compare the two returned paths with your project copy and wait for compilation to finish. Resolve compiler errors in the intended Editor before any changes. Do not infer input readiness from a status response. |
