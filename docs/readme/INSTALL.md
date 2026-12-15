# Install AInvil 2.9.1

[Back to AInvil](../../README.md) · [한국어](INSTALL.ko.md) · [First run and troubleshooting](FIRST_RUN.md)

Use the release ZIP for installation. A Git checkout can convert LF to CRLF and invalidate pinned reference digests. Do not normalize line endings in the extracted plugin.

## 1. Download and verify

Use a trusted [2.9.1 release](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1) download. The release was checked on **Windows x64 with Node.js v24.15.0**. Git, Codex and Unity are not needed for this CLI check.

Download [AInvil-2.9.1.zip](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/AInvil-2.9.1.zip) and [SHA256SUMS.txt](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/SHA256SUMS.txt) to the same folder. In PowerShell, from that folder:

```powershell
$expected = @(Get-Content -LiteralPath .\SHA256SUMS.txt | Where-Object {
  $_ -match '^[0-9a-fA-F]{64}\s+AInvil-2\.9\.1\.zip$'
})
if ($expected.Count -ne 1) { throw 'Expected one AInvil-2.9.1.zip checksum' }
$actual = (Get-FileHash -LiteralPath .\AInvil-2.9.1.zip -Algorithm SHA256).Hash
if ($actual -ne ($expected[0] -split '\s+')[0]) { throw 'SHA-256 mismatch. Do not extract.' }
'Checksum matches: AInvil-2.9.1.zip'
```

If the check passes, extract the named ZIP into a new folder. Open PowerShell in its root and run:

```powershell
node .\plugins\ainvil\cli\ainvil-cli.mjs --version
node .\plugins\ainvil\cli\ainvil-cli.mjs help
```

The version command returns JSON with `"name":"ainvil"` and `"version":"2.9.1"`. This checks the CLI files you extracted, not the plugin loaded by any Codex session. The checksum is not for GitHub's automatically generated source archive.

## 2. Enable the plugin in Codex

Use a Codex host with local plugin support. Start in a **trusted test repository** and copy the intact `plugins/ainvil` directory **from the extracted ZIP** to `plugins/ainvil` in that test repository. In the test repository's `.agents/plugins/marketplace.json`, set `source.path` relative to the **repository root**, not the directory containing the marketplace file. Follow [OpenAI's local marketplace setup](https://developers.openai.com/plugins/build/plugins#install-a-local-plugin-manually).

<details>
<summary><b>Example marketplace file</b></summary>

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

Merge the entry if the marketplace file already exists. Keep a single intended registration for AInvil. Do not overwrite the host's plugin cache or run the old root installers.

</details>

Fully quit and restart the desktop app. In the Plugins directory, choose the local **ainvil-local** marketplace and install or enable **ainvil**. Start a fresh Codex chat in the trusted test repository. Check for **2.9.1** and the [nine skills](../../README.md#what-you-can-do). If you see the old four-skill list, check which marketplace and plugin copy are selected rather than editing the cache.

The plugin configures two MCP servers: **`ainvil-platform`** exposes three platform tools and **`unity-bridge`** exposes 55 Editor tool definitions. Plugin discovery is not a live connection. For a first test without running Unity, try the [fully public strategy example](FIRST_RUN.md#try-strategy-search-without-unity).

## 3. Connect a Unity project copy

1. In a **new or copied** Unity project, copy `com.codex.unity-bridge` from the extracted package's `plugins/ainvil/unity-package/Packages` into the project's `Packages` directory. The package file should be at `Packages/com.codex.unity-bridge/package.json`. The [separate Bridge ZIP](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/AInvil-Bridge-2.9.1.zip) contains the same implementation; use one source, not both. Do not replace a pre-existing project package without checking its version and compatibility.
2. After compilation finishes, choose **Tools → Codex Unity Bridge → Start Server** in the intended Editor. The default listener is `http://127.0.0.1:17777/rpc`. Run one intended Editor listener on that port.
3. Ask Codex for `unity_get_status` and `unity_compile_status` with **no changes**. Check the returned project path, scene and compile state. If the wrong project or Bridge answers, stop before allowing writes. Use **Stop Server** when finished.

Unity Bridge **0.7.0** declares **Unity 2021.3** as its package minimum; the active read connection was verified on **Unity 6000.6.8f1**. An earlier dedicated input fixture used **Input System 1.20.1**, not every input path. See the [compatibility and troubleshooting guide](FIRST_RUN.md#unity-compatibility-and-connections) to check the Editor endpoint independently and diagnose transport, port or version mismatches.
