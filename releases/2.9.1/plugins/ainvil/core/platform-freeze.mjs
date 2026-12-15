import { readdir, readFile, realpath, mkdir, open, stat } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { pluginRoot } from "./ainvil-paths.mjs";
import { executionFingerprint } from "./execution-contract.mjs";

export const platformSourceScopes = Object.freeze(["plugins/ainvil/core", "plugins/ainvil/cli", "plugins/ainvil/mcp-server", "plugins/ainvil/schemas", "plugins/ainvil/templates", "plugins/ainvil/skills", "plugins/ainvil/scripts", "plugins/ainvil/ui-creator", "plugins/ainvil/docs", "plugins/ainvil/unity-package", "plugins/ainvil/.codex-plugin/plugin.json", "plugins/ainvil/.mcp.json", "plugins/ainvil/README.md", "Quickstart.ko.md"]);
const deploymentScopes = [".codex-plugin/plugin.json", ".mcp.json", "core", "cli", "mcp-server", "schemas", "templates", "skills", "scripts", "ui-creator", "unity-package", "docs", "README.md"];
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const inside = (root, target) => { const rel = path.relative(root, target); return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel); };
function versionId(version) { if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(version)) throw new Error("Freeze needs a safe semantic version"); return version; }
async function exclusive(file, data) { await mkdir(path.dirname(file), { recursive: true }); const fd = await open(file, "wx"); try { await fd.writeFile(data); } finally { await fd.close(); } }
async function physical(file) { try { return await realpath(file); } catch (e) { if (e.code !== "ENOENT") throw e; return path.join(await physical(path.dirname(file)), path.basename(file)); } }
async function contained(root, file) { if (!inside(root, await physical(file))) throw new Error("Release path escapes its source archive"); }
async function collect(root, scopes, { allowMissingScopes = false } = {}) {
  const files = [];
  for (const scope of scopes) {
    if (typeof scope !== "string" || !scope || path.isAbsolute(scope) || scope.split(/[\\/]/).includes("..")) throw new Error("Freeze scopes must stay in the platform source root");
    const target = path.join(root, scope);
    if (allowMissingScopes) {
      try { await stat(target); }
      catch (error) { if (error.code === "ENOENT") continue; throw error; }
    }
    await visit(target);
  }
  async function visit(file) {
    const physical = await realpath(file); if (!inside(root, physical)) throw new Error("Freeze source escapes its root");
    const info = await stat(file);
    if (info.isDirectory()) {
      for (const entry of await readdir(file, { withFileTypes: true })) {
        if (["node_modules", ".git", "Library", "Temp", "bin", "obj"].includes(entry.name)) continue;
        if (entry.isSymbolicLink()) throw new Error("Freeze source cannot contain symlinks");
        await visit(path.join(file, entry.name));
      }
    } else if (info.isFile()) {
      if (/^(\.env(?:\..*)?|credentials.*|secrets?.*)$/i.test(path.basename(file))) throw new Error("Credentials do not belong in a platform release source scope");
      const bytes = await readFile(file); files.push({ path: path.relative(root, file).replaceAll("\\", "/"), sha256: digest(bytes), bytes: bytes.length });
    }
  }
  const unique = new Map(files.map((file) => [file.path, file]));
  return [...unique.values()].sort((a, b) => a.path.localeCompare(b.path));
}

export async function inspectPlatformDeployment({ referenceRoot, installedRoot = pluginRoot } = {}) {
  const readPackage = async (root) => {
    if (typeof root !== "string" || !path.isAbsolute(root)) throw new Error("Deployment package roots must be absolute local paths.");
    root = await realpath(root);
    const file = path.join(root, ".codex-plugin", "plugin.json");
    await contained(root, file);
    const manifest = JSON.parse(await readFile(file, "utf8"));
    if (manifest.name !== "ainvil") throw new Error("Deployment package must be AInvil.");
    const files = await collect(root, deploymentScopes, { allowMissingScopes: true });
    const entrypointPaths = [".mcp.json", "mcp-server/platform-server.mjs", "mcp-server/server.mjs", "cli/ainvil-cli.mjs",
      "core/automation.mjs", "core/discovery-playtest.mjs", "core/goal-playtest.mjs", "core/improvement-loop.mjs", "core/visual-review.mjs"];
    const found = new Set(files.map(({ path }) => path));
    const missingEntrypoints = entrypointPaths.filter((entry) => !found.has(entry));
    const registrationIssues = [];
    if (found.has(".mcp.json")) {
      const config = JSON.parse(await readFile(path.join(root, ".mcp.json"), "utf8"));
      if (typeof manifest.mcpServers !== "string" || path.resolve(root, manifest.mcpServers) !== path.join(root, ".mcp.json")) {
        registrationIssues.push("Plugin manifest does not select the package MCP configuration");
      }
      for (const [name, target] of [["ainvil-platform", "mcp-server/platform-server.mjs"], ["unity-bridge", "mcp-server/server.mjs"]]) {
        const server = config.mcpServers?.[name];
        if (server?.command !== "node" || server.cwd !== "." || typeof server.args?.[0] !== "string"
          || path.resolve(root, server.args[0]) !== path.join(root, target)) registrationIssues.push(`Invalid package MCP registration: ${name}`);
      }
    }
    return { root, version: versionId(manifest.version), sourceDigest: executionFingerprint(files),
      fileCount: files.length, missingEntrypoints, registrationIssues, files };
  };
  const summarize = ({ files, ...summary }) => summary;
  const installed = await readPackage(installedRoot);
  const incomplete = installed.missingEntrypoints.length > 0 || installed.registrationIssues.length > 0;
  if (referenceRoot === undefined || referenceRoot === null) return {
    status: incomplete ? "Incomplete" : "Uncompared", installed: summarize(installed), reference: null, differences: [],
    unityVerified: false
  };
  const reference = await readPackage(referenceRoot);
  const indexed = new Map(installed.files.map((file) => [file.path, file.sha256]));
  const differences = [];
  for (const file of reference.files) {
    const installedHash = indexed.get(file.path);
    if (file.sha256 !== installedHash) differences.push({ path: file.path,
      kind: installedHash ? "Changed" : "Missing", installedHash: installedHash ?? null, referenceHash: file.sha256 });
    indexed.delete(file.path);
  }
  for (const [file, installedHash] of indexed) differences.push({ path: file, kind: "Extra", installedHash, referenceHash: null });
  differences.sort((a, b) => a.path.localeCompare(b.path));
  return { status: differences.length ? "Mismatch" : incomplete ? "Incomplete" : "Match",
    installed: summarize(installed), reference: summarize(reference), differences, unityVerified: false };
}

// root/scopes are explicit for packaging/tests; public automation supplies the installed platform root.
export async function freezePlatformVersion({ version = "2.9.1", root = path.resolve(pluginRoot, "../.."), scopes = platformSourceScopes } = {}) {
  versionId(version); root = await realpath(root);
  const releaseRoot = path.join(root, ".ainvil", "releases", version), manifestPath = path.join(releaseRoot, "manifest.json");
  await contained(root, releaseRoot);
  await contained(releaseRoot, manifestPath);
  const files = await collect(root, scopes), sourceDigest = executionFingerprint(files);
  if (!files.length) throw new Error("Cannot freeze an empty source release");
  try {
    const existing = JSON.parse(await readFile(manifestPath, "utf8"));
    if (existing.sourceDigest !== sourceDigest) throw new Error("Frozen version content changed; assign a new version instead of replacing the baseline");
    return { ...await verifyPlatformVersion({ manifestPath, root }), manifest: existing, manifestPath, reused: true };
  } catch (error) { if (error.code !== "ENOENT") throw error; }
  await mkdir(releaseRoot, { recursive: true });
  if (!inside(root, await realpath(releaseRoot))) throw new Error("Release directory escapes platform root");
  for (const file of files) {
    const bytes = await readFile(path.join(root, file.path));
    if (digest(bytes) !== file.sha256) throw new Error("Source changed during release capture");
    const target = path.join(releaseRoot, "source", file.path);
    await contained(path.join(releaseRoot, "source"), target);
    try { await exclusive(target, bytes); }
    catch (error) { if (error.code !== "EEXIST" || digest(await readFile(target)) !== file.sha256) throw error; }
  }
  if (executionFingerprint(await collect(root, scopes)) !== sourceDigest) throw new Error("Source changed while freezing; no release manifest published");
  const manifest = { schemaVersion: "1.0.0", platformVersion: version, freezeId: `AINVIL-${version}-${sourceDigest.slice(0, 12)}`, sourceDigest,
    capturedAt: new Date().toISOString(), scopes: [...scopes], files, verificationStatus: "TechnicalBaseline", gddApplied: false,
    limitations: ["Source scope includes code, skills, contracts, plugin reference docs, Bridge and portable quickstart; excludes generated reports, repository overview/completion docs and external games", "A source freeze is not proof of game quality, model cost or independent reasoning"] };
  await exclusive(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return { manifestPath, manifest, currentSourceMatches: true, archivedSourceMatches: true, reused: false };
}
export async function verifyPlatformVersion({ manifestPath, root = path.resolve(pluginRoot, "../..") } = {}) {
  root = await realpath(root);
  if (!manifestPath) throw new Error("A published freeze manifest path is required");
  manifestPath = await realpath(path.resolve(manifestPath));
  const releases = path.join(root, ".ainvil", "releases");
  if (!inside(releases, manifestPath)) throw new Error("Freeze manifest must belong to the selected platform's releases");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  versionId(manifest.platformVersion);
  if (manifest.schemaVersion !== "1.0.0" || !Array.isArray(manifest.files) || !manifest.files.length || executionFingerprint(manifest.files) !== manifest.sourceDigest) throw new Error("Release manifest integrity mismatch");
  const changed = [], archiveErrors = [], seen = new Set();
  for (const file of manifest.files) {
    if (typeof file.path !== "string" || path.isAbsolute(file.path) || file.path.split(/[\\/]/).includes("..") || seen.has(file.path)) throw new Error("Invalid/duplicate release source path");
    seen.add(file.path);
    const archived = path.join(path.dirname(manifestPath), "source", file.path), current = path.join(root, file.path);
    for (const [target, list] of [[archived, archiveErrors], [current, changed]]) {
      try { if (!inside(target === archived ? path.join(path.dirname(manifestPath), "source") : root, await realpath(target)) || digest(await readFile(target)) !== file.sha256) list.push(file.path); }
      catch (error) { if (error.code !== "ENOENT") throw error; list.push(file.path); }
    }
  }
  // Additions/removals in the declared scope are changes too, not just edits to old files.
  try { if (executionFingerprint(await collect(root, manifest.scopes)) !== manifest.sourceDigest && !changed.length) changed.push("SourceScopeInventoryChanged"); }
  catch (error) { changed.push(`SourceScopeUnavailable: ${error.message}`); }
  return { schemaVersion: "1.0.0", manifestPath, manifest, freezeId: manifest.freezeId, sourceDigest: manifest.sourceDigest,
    currentSourceMatches: changed.length === 0, archivedSourceMatches: archiveErrors.length === 0, changed, archiveErrors, gddApplied: false };
}
