import { readFile, access, realpath, lstat, mkdir, open, unlink } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { pluginRoot } from "./ainvil-paths.mjs";
import { writeArtifact } from "./artifact-io.mjs";
import { initializeProjectWorkspace } from "./workspace-isolation.mjs";
import { normalizeProjectPath } from "./validation-coverage.mjs";

const hash = (text) => text === null ? null : createHash("sha256").update(text).digest("hex");
const same = (a, b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));
const packageName = "com.codex.unity-bridge";

export async function planProjectInstallation({ projectRoot, workspaceRoot, packageRoot = path.join(pluginRoot, "unity-package/Packages/com.codex.unity-bridge") }) {
  projectRoot = await realpath(path.resolve(projectRoot));
  packageRoot = await realpath(path.resolve(packageRoot));
  workspaceRoot = await canonicalDestination(workspaceRoot || path.join(projectRoot, ".ainvil"));
  assertWorkspaceLocation(projectRoot, workspaceRoot, packageRoot);
  await access(path.join(projectRoot, "Assets")); await access(path.join(projectRoot, "ProjectSettings/ProjectVersion.txt"));
  const packageInfo = parseObject(await readFile(path.join(packageRoot, "package.json"), "utf8"), "package.json");
  if (packageInfo.name !== packageName) throw new Error("Expected the canonical AInvil Unity Bridge package.");
  const paths = managedPaths(projectRoot, workspaceRoot);
  for (const [name, file] of Object.entries(paths)) await assertManagedFile(file, ["manifest", "mcp"].includes(name) ? projectRoot : workspaceRoot);
  const workspaceBefore = await optionalText(paths.workspaceManifest);
  if (workspaceBefore !== null && await projectIdentity(parseObject(workspaceBefore, "workspace manifest").unityProjectPath) !== await projectIdentity(projectRoot)) throw new Error("Workspace is already bound to a different Unity project.");
  const before = await readFile(paths.manifest, "utf8"), manifest = parseObject(before, "package manifest");
  manifest.dependencies ??= {}; requireObject(manifest.dependencies, "package manifest dependencies");
  const previousReference = manifest.dependencies[packageName] ?? null;
  manifest.dependencies[packageName] = `file:${packageRoot.replaceAll("\\", "/")}`;
  const after = JSON.stringify(JSON.parse(before)) === JSON.stringify(manifest) ? before : json(manifest);
  const mcpBefore = await optionalText(paths.mcp), mcp = mcpBefore === null ? {} : parseObject(mcpBefore, ".mcp.json");
  mcp.mcpServers ??= {}; requireObject(mcp.mcpServers, "mcpServers");
  const registrations = [];
  for (const [base, script] of [["ainvil-unity-bridge", "server.mjs"], ["ainvil-platform", "platform-server.mjs"]]) {
    const entry = { command: process.execPath, args: [path.join(pluginRoot, "mcp-server", script)],
      env: { AINVIL_PROJECT_PATH: projectRoot, AINVIL_WORKSPACE: workspaceRoot, UNITY_BRIDGE_URL: "http://127.0.0.1:17777/rpc" } };
    let name = base, suffix = 0;
    while (Object.hasOwn(mcp.mcpServers, name) && !same(mcp.mcpServers[name], entry)) name = `${base}-local${++suffix === 1 ? "" : `-${suffix}`}`;
    if (!Object.hasOwn(mcp.mcpServers, name)) { mcp.mcpServers[name] = entry; registrations.push({ name, installed: entry }); }
  }
  const mcpAfter = registrations.length ? json(mcp) : mcpBefore;
  const recoveryBefore = await optionalText(paths.recovery);
  if (recoveryBefore !== null) parseObject(recoveryBefore, "bridge recovery configuration");
  const recoveryAfter = recoveryBefore ?? json({ schemaVersion: "1.0.0", allowLaunch: false, maxAttempts: 6, initialDelayMs: 1000, maxDelayMs: 30000,
    probeTimeoutMs: 3000, totalTimeoutMs: 120000, unityUrl: "http://127.0.0.1:17777/rpc" });
  const plan = { schemaVersion: "1.0.0", planId: `INSTALL-${randomUUID()}`, projectRoot, workspaceRoot, packageRoot, packageVersion: packageInfo.version,
    manifestPath: paths.manifest, beforeHash: hash(before), before, after, previousReference, mcpBefore, mcpAfter, recoveryBefore, recoveryAfter,
    registrations, workspaceBefore, graphBefore: await optionalText(paths.graph), receiptBefore: await optionalText(paths.receipt),
    steps: ["Validate all inputs and workspace binding", "Back up all managed files", "Bind isolated workspace", "Register package and collision-safe MCP entries", "Write recovery settings and receipt"], liveUnityChecked: false, applied: false };
  plan.planDigest = digest(plan); return plan;
}

export async function applyProjectInstallation({ plan, write = writeArtifact, initializeWorkspace = initializeProjectWorkspace } = {}) {
  if (!/^INSTALL-[a-f0-9-]{36}$/i.test(plan?.planId || "")) throw new Error("An installation plan is required.");
  const trusted = await planProjectInstallation({ projectRoot: plan.projectRoot, workspaceRoot: plan.workspaceRoot, packageRoot: plan.packageRoot });
  if (trusted.planDigest !== plan.planDigest || plan.beforeHash !== trusted.beforeHash || plan.after !== trusted.after) throw new Error("Installation plan is stale or was modified; create a fresh plan.");
  const previousReceipt = trusted.receiptBefore === null ? null : parseObject(trusted.receiptBefore, "installation receipt");
  if (previousReceipt && !previousReceipt.restoredAt) {
    if (trusted.before === trusted.after && trusted.mcpBefore === trusted.mcpAfter && trusted.recoveryBefore === trusted.recoveryAfter) return previousReceipt;
    throw new Error("An active installation receipt already exists. Restore it before changing this installation.");
  }
  const paths = managedPaths(trusted.projectRoot, trusted.workspaceRoot);
  return withLock(trusted.workspaceRoot, async () => {
    const latest = await planProjectInstallation({ projectRoot: trusted.projectRoot, workspaceRoot: trusted.workspaceRoot, packageRoot: trusted.packageRoot });
    if (latest.planDigest !== trusted.planDigest) throw new Error("Installation inputs changed while acquiring the lock.");
    const backupDirectory = path.join(trusted.workspaceRoot, "backups", plan.planId);
    await mkdir(path.dirname(backupDirectory), { recursive: true });
    await assertManagedFile(path.join(backupDirectory, "placeholder"), trusted.workspaceRoot);
    await mkdir(backupDirectory);
    const originals = { manifest: trusted.before, mcp: trusted.mcpBefore, recovery: trusted.recoveryBefore, workspaceManifest: trusted.workspaceBefore, graph: trusted.graphBefore, receipt: trusted.receiptBefore };
    const backups = {};
    for (const [name, contents] of Object.entries(originals)) if (contents !== null) {
      const backup = path.join(backupDirectory, `${name}.json`); await write(backup, contents); backups[name] = backup;
    }
    const changes = [];
    try {
      let manifest;
      try { ({ manifest } = await initializeWorkspace({ projectRoot: trusted.projectRoot, workspaceRoot: trusted.workspaceRoot })); }
      finally {
        for (const name of ["workspaceManifest", "graph"]) {
          const after = await optionalText(paths[name]); if (after !== originals[name]) changes.push({ path: paths[name], before: originals[name], after });
        }
      }
      for (const [name, after] of [["manifest", trusted.after], ["mcp", trusted.mcpAfter], ["recovery", trusted.recoveryAfter]]) await changeFile(changes, paths[name], originals[name], after, write);
      const files = ["manifest", "mcp", "recovery"].filter((name) => originals[name] !== trusted[name === "manifest" ? "after" : `${name}After`]).map((name) => ({ name, path: paths[name], beforeHash: hash(originals[name]), installedHash: hash(trusted[name === "manifest" ? "after" : `${name}After`]), backupPath: backups[name] || null }));
      const receipt = { schemaVersion: "1.0.0", receiptVersion: "2.0.0", installationId: plan.planId, projectRoot: trusted.projectRoot, workspaceRoot: trusted.workspaceRoot,
        packageRoot: trusted.packageRoot, manifestPath: trusted.manifestPath, installedHash: hash(trusted.after), backupPath: backups.manifest, backupDirectory, files, registrations: trusted.registrations,
        appliedAt: new Date().toISOString(), manifest: manifest.workspaceId, mcpPath: paths.mcp, liveUnityChecked: false };
      await changeFile(changes, paths.receipt, originals.receipt, json(receipt), write); return receipt;
    } catch (error) {
      const rollbackErrors = await rollback(changes);
      if (rollbackErrors.length) throw new AggregateError([error, ...rollbackErrors], "Installation failed; rollback encountered concurrent changes or file errors.");
      throw new Error(`Installation failed and managed files were rolled back: ${error.message}`, { cause: error });
    }
  });
}

export async function restoreProjectInstallation({ projectRoot, workspaceRoot, write = writeArtifact }) {
  projectRoot = await realpath(path.resolve(projectRoot)); workspaceRoot = await canonicalDestination(workspaceRoot);
  const paths = managedPaths(projectRoot, workspaceRoot);
  for (const [name, file] of Object.entries(paths)) await assertManagedFile(file, ["manifest", "mcp"].includes(name) ? projectRoot : workspaceRoot);
  return withLock(workspaceRoot, async () => {
    const receiptBefore = await readFile(paths.receipt, "utf8"), receipt = parseObject(receiptBefore, "installation receipt");
    if (receipt.receiptVersion !== "2.0.0" || !Array.isArray(receipt.files)) throw new Error("This receipt does not contain a transactional installation record.");
    if (normalizeProjectPath(projectRoot) !== normalizeProjectPath(receipt.projectRoot) || normalizeProjectPath(workspaceRoot) !== normalizeProjectPath(receipt.workspaceRoot)) throw new Error("Installation receipt belongs to another project/workspace.");
    if (receipt.restoredAt) return { restored: true, alreadyRestored: true, manifestPath: paths.manifest };
    if (!/^INSTALL-[a-f0-9-]{36}$/i.test(receipt.installationId || "")) throw new Error("Invalid installation receipt ID.");
    const expectedBackupDirectory = path.join(workspaceRoot, "backups", receipt.installationId);
    if (path.resolve(receipt.backupDirectory) !== expectedBackupDirectory) throw new Error("Backup path does not belong to this installation.");
    const edits = [], preserved = [];
    for (const file of receipt.files) {
      if (!["manifest", "mcp", "recovery"].includes(file.name) || path.resolve(file.path) !== paths[file.name]) throw new Error("Receipt contains an unsupported managed file.");
      let before = null;
      if (file.backupPath) {
        const expectedBackup = path.join(expectedBackupDirectory, `${file.name}.json`);
        if (path.resolve(file.backupPath) !== expectedBackup) throw new Error("Receipt backup path was modified.");
        await assertManagedFile(expectedBackup, workspaceRoot); before = await readFile(expectedBackup, "utf8");
        if (hash(before) !== file.beforeHash) throw new Error("Installation backup hash does not match.");
      } else if (file.beforeHash !== null) throw new Error("Installation backup is missing.");
      const current = await optionalText(paths[file.name]); let after;
      if (hash(current) === file.installedHash) after = before;
      else if (file.name === "manifest") {
        const value = parseObject(current, "current package manifest"), old = parseObject(before, "original package manifest"); requireObject(value.dependencies, "current dependencies");
        if (value.dependencies[packageName] !== `file:${receipt.packageRoot.replaceAll("\\", "/")}`) throw new Error("Bridge package reference changed after installation; refusing to overwrite it.");
        if (Object.hasOwn(old.dependencies || {}, packageName)) value.dependencies[packageName] = old.dependencies[packageName]; else delete value.dependencies[packageName];
        after = json(value); preserved.push("Unrelated package manifest changes preserved.");
      } else if (file.name === "mcp") {
        const value = parseObject(current, "current MCP configuration"); requireObject(value.mcpServers, "current mcpServers");
        for (const entry of receipt.registrations || []) {
          if (!Object.hasOwn(value.mcpServers, entry.name)) continue;
          if (!same(value.mcpServers[entry.name], entry.installed)) throw new Error(`Installed MCP entry ${entry.name} was modified; refusing to overwrite it.`);
          delete value.mcpServers[entry.name];
        }
        after = json(value); preserved.push("Unrelated MCP configuration changes preserved.");
      } else { preserved.push("User-modified recovery settings preserved."); continue; }
      if (current !== after) edits.push({ path: paths[file.name], before: current, after });
    }
    const changes = [];
    try {
      for (const edit of edits) await changeFile(changes, edit.path, edit.before, edit.after, write);
      await changeFile(changes, paths.receipt, receiptBefore, json({ ...receipt, restoredAt: new Date().toISOString(), preserved }), write);
    } catch (error) {
      const rollbackErrors = await rollback(changes);
      if (rollbackErrors.length) throw new AggregateError([error, ...rollbackErrors], "Restore failed and rollback encountered conflicts.");
      throw new Error(`Restore failed and managed files were rolled back: ${error.message}`, { cause: error });
    }
    return { restored: true, manifestPath: paths.manifest, mcpPath: paths.mcp, preserved, note: "Package/MCP/recovery installation changes restored. Project workspace, backups and validation history retained." };
  });
}

function managedPaths(projectRoot, workspaceRoot) { return { manifest: path.join(projectRoot, "Packages/manifest.json"), mcp: path.join(projectRoot, ".mcp.json"), recovery: path.join(workspaceRoot, "state/bridge_recovery.json"), workspaceManifest: path.join(workspaceRoot, "state/workspace_manifest.json"), graph: path.join(workspaceRoot, "state/production_state_graph.json"), receipt: path.join(workspaceRoot, "state/installation_receipt.json") }; }
async function changeFile(changes, file, before, after, write) {
  if (before === after) return;
  if (await optionalText(file) !== before) throw new Error(`Managed file changed concurrently: ${file}`);
  changes.push({ path: file, before, after }); if (after === null) await unlink(file); else await write(file, after);
}
async function rollback(changes) {
  const errors = [];
  for (const change of [...changes].reverse()) try {
    const current = await optionalText(change.path); if (current === change.before) continue;
    if (current !== change.after) throw new Error(`Rollback refused concurrent changes: ${change.path}`);
    if (change.before === null) await unlink(change.path); else await writeArtifact(change.path, change.before);
  } catch (error) { errors.push(error); }
  return errors;
}
async function withLock(workspaceRoot, callback) {
  const lockPath = path.join(workspaceRoot, "state/installation.lock"); await assertManagedFile(lockPath, workspaceRoot); await mkdir(path.dirname(lockPath), { recursive: true });
  const lock = await open(lockPath, "wx"); try { return await callback(); } finally { await lock.close(); await unlink(lockPath); }
}
async function optionalText(file) { try { return await readFile(file, "utf8"); } catch (error) { if (error.code === "ENOENT") return null; throw error; } }
async function canonicalDestination(file) { file = path.resolve(file); try { return await realpath(file); } catch (error) { if (error.code !== "ENOENT") throw error; return path.join(await canonicalDestination(path.dirname(file)), path.basename(file)); } }
function within(root, file) { const relative = path.relative(root, file); return relative === "" || !relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative); }
function assertWorkspaceLocation(projectRoot, workspaceRoot, packageRoot) {
  const relative = path.relative(projectRoot, workspaceRoot).replaceAll("\\", "/");
  if (!relative || /^(Assets|Packages|ProjectSettings|Library)(?:\/|$)/i.test(relative) || within(workspaceRoot, projectRoot) || within(packageRoot, workspaceRoot)) throw new Error("Workspace must be separate from project root, Unity source/generated folders, and the package source.");
}
async function assertManagedFile(file, root) {
  try { if ((await lstat(file)).isSymbolicLink()) throw new Error(`Managed file must not be a symbolic link: ${file}`); } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (!within(root, await canonicalDestination(file))) throw new Error(`Managed path escapes its root: ${file}`);
}
function parseObject(text, label) { const value = JSON.parse(text); requireObject(value, label); return value; }
function requireObject(value, label) { if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`); }
async function projectIdentity(value) { const normalized = normalizeProjectPath(value); if (!normalized) return null; try { return normalizeProjectPath(await realpath(normalized)); } catch (error) { if (error.code === "ENOENT") return normalized; throw error; } }
function json(value) { return `${JSON.stringify(value, null, 2)}\n`; }
function stable(value) { if (Array.isArray(value)) return value.map(stable); if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])])); return value; }
function digest(plan) { return hash(JSON.stringify(stable(Object.fromEntries(Object.entries(plan).filter(([key]) => !["planId", "planDigest", "steps"].includes(key)))))); }
