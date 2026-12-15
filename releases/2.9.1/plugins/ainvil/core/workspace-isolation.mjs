import { writeArtifact } from "./artifact-io.mjs";
import { mkdir, readFile, readdir, copyFile, access, realpath, rename, unlink } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { pluginRoot } from "./ainvil-paths.mjs";
import { normalizeProjectPath } from "./validation-coverage.mjs";
const adoptionAuthority = Symbol("workspace-adoption");

// REQ-AINVIL-WORKSPACE-001/002: one Unity project per operational store.
export async function initializeProjectWorkspace({ projectRoot, workspaceRoot = path.join(projectRoot, ".ainvil"), seedGraph = true, [adoptionAuthority]: adoptedIdentity = null }) {
  projectRoot = await realpath(path.resolve(projectRoot));
  workspaceRoot = await physicalDestination(path.resolve(workspaceRoot));
  await access(path.join(projectRoot, "Assets"));
  await access(path.join(projectRoot, "ProjectSettings/ProjectVersion.txt"));
  await assertWorkspaceBoundary(projectRoot, workspaceRoot);
  const manifestPath = path.join(workspaceRoot, "state/workspace_manifest.json");
  if (!adoptedIdentity && await optionalJson(path.join(workspaceRoot, "state/workspace_adoption_pending.json"))) throw new Error("Workspace adoption is incomplete; resume workspace-adopt before other operations");
  const existing = await optionalJson(manifestPath);
  if (existing && !await sameProjectIdentity(existing.unityProjectPath, projectRoot)) throw new Error("Workspace is already bound to a different Unity project.");
  const identityPath = path.join(projectRoot, "ProjectSettings/AInvilProjectIdentity.json");
  const authoredIdentity = await optionalJson(identityPath);
  const projectId = adoptedIdentity?.projectId || authoredIdentity?.projectId || existing?.projectId || `PROJECT-${randomUUID()}`;
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(projectId)) throw new Error("Invalid logical projectId");
  if (!adoptedIdentity && authoredIdentity?.projectId && existing?.projectId && authoredIdentity.projectId !== existing.projectId) throw new Error("Project identity changed; explicitly adopt or fork the workspace");
  const workspaceInstanceId = adoptedIdentity?.workspaceInstanceId || existing?.workspaceInstanceId || `INSTANCE-${randomUUID()}`;
  if (!authoredIdentity || adoptedIdentity) await writeArtifact(identityPath, `${JSON.stringify({ schemaVersion: "1.0.0", projectId }, null, 2)}\n`);
  for (const dir of ["state", "reports", "reviews", "validation/evidence", "validation/designs", "workflow/runs",
    "harness/reports", "harness/scenarios", "index", "memory", "playtests", "project-docs", "benchmarks/reports"]) {
    await mkdir(path.join(workspaceRoot, dir), { recursive: true });
  }
  const now = new Date().toISOString();
  const manifest = { schemaVersion: "1.0.0", workspaceId: existing?.workspaceId || `WS-${createHash("sha256").update(normalizeProjectPath(projectRoot)).digest("hex").slice(0, 16)}`,
    projectId, workspaceInstanceId, identityPolicyVersion: "1.0.0",
    product: "AInvil", language: "ko", pluginRoot, unityProjectPath: projectRoot, workspaceRoot,
    docsPath: path.join(workspaceRoot, "project-docs"), graphPath: path.join(workspaceRoot, "state/production_state_graph.json"),
    evidencePath: path.join(workspaceRoot, "validation/evidence"), reportsPath: path.join(workspaceRoot, "reports"),
    unityBridgePackagePath: path.join(pluginRoot, "unity-package/Packages/com.codex.unity-bridge"),
    unityBridgePackageRole: "Canonical source", createdAt: existing?.createdAt || now, lastOpenedAt: now };
  await writeArtifact(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  if (seedGraph && !await optionalJson(manifest.graphPath)) {
    const vision = { id: "VISION-Project", type: "Vision", title: "Project vision needs definition", status: "Proposed", owner: "User",
      summary: "Adopt the existing project; do not inherit another game's requirements or validation." };
    await writeArtifact(manifest.graphPath, `${JSON.stringify({ schemaVersion: "1.0.0", graphId: `GRAPH-${manifest.workspaceId}`,
      projectId: manifest.projectId, projectName: path.basename(projectRoot), version: "0.1.0", createdAt: now, updatedAt: now,
      currentVisionNodeId: vision.id, nodes: [vision], edges: [] }, null, 2)}\n`);
  }
  return { manifestPath, manifest };
}

// Explicit adoption changes operational ownership, never historical evidence or in-flight run identity.
export async function adoptProjectWorkspace(options) {
  if (!["clone", "relocate", "fork"].includes(options.mode) || !options.expectedProjectId) throw new Error("Adoption requires mode clone|relocate|fork and expectedProjectId");
  const projectRoot = await realpath(path.resolve(options.projectRoot));
  const workspaceRoot = await physicalDestination(path.resolve(options.workspaceRoot || path.join(projectRoot, ".ainvil")));
  await assertWorkspaceBoundary(projectRoot, workspaceRoot);
  const pendingPath = path.join(workspaceRoot, "state/workspace_adoption_pending.json");
  const pending = await optionalJson(pendingPath);
  const sourceRoot = pending?.sourceWorkspaceRoot || await realpath(path.resolve(options.sourceWorkspaceRoot || workspaceRoot));
  if (pending && (pending.mode !== options.mode || pending.expectedProjectId !== options.expectedProjectId || pending.projectRoot !== projectRoot)) throw new Error("A different adoption is pending; resume its original mode and identity");
  const source = pending?.source || await optionalJson(path.join(sourceRoot, "state/workspace_manifest.json"));
  if (!source?.projectId || source.projectId !== options.expectedProjectId) throw new Error("Adoption source logical project identity mismatch");
  const targetPath = path.join(workspaceRoot, "state/workspace_manifest.json"), target = await optionalJson(targetPath);
  if (target?.projectId && target.projectId !== source.projectId && target.projectId !== pending?.projectId) throw new Error("Destination belongs to another logical project");
  const authored = await optionalJson(path.join(projectRoot, "ProjectSettings/AInvilProjectIdentity.json"));
  if (authored?.projectId && authored.projectId !== source.projectId && authored.projectId !== pending?.projectId) throw new Error("Destination authored identity does not match source");
  if (options.mode === "relocate" && !await sameProjectIdentity(source.unityProjectPath, projectRoot)) {
    try { await access(source.unityProjectPath); throw new Error("Source project still exists; use clone rather than relocate"); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  const activeLease = await optionalJson(path.join(workspaceRoot, "state/production_execution_lease.json"));
  if (activeLease && await sameProjectIdentity(source.unityProjectPath, projectRoot)) {
    let alive = false; try { process.kill(activeLease.pid, 0); alive = true; } catch (error) { alive = error.code !== "ESRCH"; }
    if (alive) throw new Error("Cannot adopt a checkout with a live external execution lease");
  }
  const projectId = pending?.projectId || (options.mode === "fork" ? `PROJECT-${randomUUID()}` : source.projectId);
  const workspaceInstanceId = pending?.workspaceInstanceId || `INSTANCE-${randomUUID()}`;
  if (![projectId, workspaceInstanceId].every((id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(id))) throw new Error("Invalid adoption identity receipt");
  const receipt = pending || { schemaVersion: "1.0.0", mode: options.mode, expectedProjectId: options.expectedProjectId,
    projectRoot, projectId, workspaceInstanceId, source, sourceWorkspaceRoot: sourceRoot, createdAt: new Date().toISOString() };
  await writeArtifact(pendingPath, `${JSON.stringify(receipt, null, 2)}\n`);
  // Retain obsolete path-bound cache/session/lease files as history, rather than transferring live ownership.
  const archived = [];
  for (const prefix of ["memory", "index"]) {
    let entries = []; try { entries = await readdir(path.join(workspaceRoot, prefix), { withFileTypes: true }); } catch (error) { if (error.code !== "ENOENT") throw error; }
    for (const entry of entries) if (entry.isFile() && !entry.isSymbolicLink()) archived.push(`${prefix}/${entry.name}`);
  }
  if (activeLease) archived.push("state/production_execution_lease.json");
  for (const relative of archived) {
    const from = path.join(workspaceRoot, relative), to = path.join(workspaceRoot, "reports/adopted_workspace_history", workspaceInstanceId, relative);
    if (!within(workspaceRoot, await physicalDestination(from)) || !within(workspaceRoot, await physicalDestination(to))) throw new Error("Adoption archive must remain inside selected workspace");
    await mkdir(path.dirname(to), { recursive: true }); await rename(from, to);
  }
  // Preserve evidence files, but rotate the manifest first so copied active runs cannot execute.
  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeArtifact(targetPath, `${JSON.stringify({ ...(target || {}), projectId, workspaceInstanceId,
    unityProjectPath: projectRoot, workspaceRoot, createdAt: target?.createdAt || new Date().toISOString() }, null, 2)}\n`);
  const result = await initializeProjectWorkspace({ projectRoot, workspaceRoot, seedGraph: true, [adoptionAuthority]: { projectId, workspaceInstanceId } });
  const report = { schemaVersion: "1.0.0", mode: options.mode, previousProjectId: source.projectId,
    projectId, workspaceInstanceId, previousWorkspaceInstanceId: source.workspaceInstanceId || null,
    sourceWorkspaceRoot: sourceRoot, workspaceRoot, observedAt: new Date().toISOString(),
    evidenceStatus: "HistoricalOnly", activeOwnershipTransferred: false, archivedOperationalFiles: archived,
    limitations: ["Evidence retained, not revalidated. Copied active runs/leases cannot execute in the new instance.", "Index and source snapshots remain path-bound and must be rebuilt; no authored gameplay intent is changed."] };
  await writeArtifact(path.join(workspaceRoot, "reports/workspace_adoption.json"), `${JSON.stringify(report, null, 2)}\n`);
  await unlink(pendingPath);
  return { ...result, adoption: report };
}

export async function inspectProjectWorkspace({ projectRoot, workspaceRoot }) {
  const checks = [];
  try {
    projectRoot = await realpath(path.resolve(projectRoot));
    workspaceRoot = await physicalDestination(path.resolve(workspaceRoot));
    await assertWorkspaceBoundary(projectRoot, workspaceRoot);
    checks.push({ name: "workspaceBoundary", status: "Passed" });
  } catch (error) { checks.push({ name: "workspaceBoundary", status: "Blocked", nextAction: error.message }); }
  for (const [name, file] of [["assets", path.join(projectRoot, "Assets")], ["unityVersion", path.join(projectRoot, "ProjectSettings/ProjectVersion.txt")],
    ["manifest", path.join(workspaceRoot, "state/workspace_manifest.json")], ["graph", path.join(workspaceRoot, "state/production_state_graph.json")]]) {
    try { await access(file); checks.push({ name, status: "Passed", path: file }); }
    catch { checks.push({ name, status: "Blocked", path: file, nextAction: name === "assets" || name === "unityVersion" ? "Select a Unity project root." : "Run workspace-init with this project." }); }
  }
  const manifest = await optionalJson(path.join(workspaceRoot, "state/workspace_manifest.json"));
  if (manifest) checks.push({ name: "projectIdentity", status: await sameProjectIdentity(manifest.unityProjectPath, projectRoot) ? "Passed" : "Blocked" });
  if (manifest) {
    const identity = await optionalJson(path.join(projectRoot, "ProjectSettings/AInvilProjectIdentity.json"));
    checks.push({ name: "logicalAndInstanceIdentity", status: manifest.projectId && manifest.workspaceInstanceId && identity?.projectId === manifest.projectId ? "Passed" : "Blocked", nextAction: "Run workspace-init for legacy metadata or workspace-adopt for an intentional clone/fork." });
  }
  checks.push({ name: "adoptionComplete", status: await optionalJson(path.join(workspaceRoot, "state/workspace_adoption_pending.json")) ? "Blocked" : "Passed", nextAction: "Resume workspace-adopt if a prior adoption was interrupted." });
  return { schemaVersion: "1.0.0", projectRoot, workspaceRoot, checks, ready: checks.every((x) => x.status === "Passed"), liveUnityChecked: false };
}

export async function migrateLegacyWorkspace({ projectRoot, workspaceRoot, legacyRoot = pluginRoot }) {
  projectRoot = await realpath(path.resolve(projectRoot));
  workspaceRoot = await physicalDestination(path.resolve(workspaceRoot));
  legacyRoot = await realpath(path.resolve(legacyRoot));
  const legacy = await optionalJson(path.join(legacyRoot, "state/workspace_manifest.json"));
  if (!legacy || !await sameProjectIdentity(legacy.unityProjectPath, projectRoot)) throw new Error("Legacy workspace project identity does not match.");
  const { manifest } = await initializeProjectWorkspace({ projectRoot, workspaceRoot, seedGraph: false });
  const copied = [], skipped = [];
  for (const prefix of ["state", "reports", "reviews", "validation/evidence", "workflow/runs", "harness/reports"]) await copyArtifacts(path.join(legacyRoot, prefix), path.join(workspaceRoot, prefix), prefix);
  await initializeProjectWorkspace({ projectRoot, workspaceRoot });
  const report = { schemaVersion: "1.0.0", projectRoot, workspaceRoot, copied, skipped,
    note: "Copied retained records only. Absolute references retained; no evidence revalidated or promoted. Existing target files not overwritten." };
  await writeArtifact(path.join(manifest.reportsPath, "workspace_migration.json"), `${JSON.stringify(report, null, 2)}\n`);
  return report;
  async function copyArtifacts(source, dest, logical) {
    let entries;
    try { entries = await readdir(source, { withFileTypes: true }); } catch (error) { if (error.code === "ENOENT") return; throw error; }
    for (const entry of entries) {
      const rel = `${logical}/${entry.name}`, target = path.join(dest, entry.name);
      if (entry.isSymbolicLink() || rel === "state/workspace_manifest.json" || !entry.isDirectory() && !/\.(json|md|txt|jsonl|png|jpg|webp)$/i.test(entry.name)) continue;
      if (!within(workspaceRoot, await physicalDestination(target))) throw new Error("Migration destination symlink/junction must stay inside its workspace.");
      if (entry.isDirectory()) { await copyArtifacts(path.join(source, entry.name), target, rel); continue; }
      try { await access(target); skipped.push(rel); continue; } catch (error) { if (error.code !== "ENOENT") throw error; }
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(path.join(source, entry.name), target, 1);
      copied.push(rel);
    }
  }
}

async function sameProjectIdentity(left, right) {
  if (typeof left !== "string" || !left || typeof right !== "string" || !right) return false;
  try { return normalizeProjectPath(await realpath(path.resolve(left))) === normalizeProjectPath(await realpath(path.resolve(right))); }
  catch (error) { if (["ENOENT", "ENOTDIR"].includes(error.code)) return false; throw error; }
}

function within(root, target) {
  const relative = path.relative(root, target);
  return !relative || relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function assertWorkspaceBoundary(projectRoot, workspaceRoot) {
  const assetsRoot = await realpath(path.join(projectRoot, "Assets"));
  if (normalizeProjectPath(workspaceRoot) === normalizeProjectPath(projectRoot) || within(assetsRoot, workspaceRoot)) throw new Error("Keep the operational workspace separate from the project root and Unity Assets.");
  for (const dir of ["state", "reports", "reviews", "validation/evidence", "validation/designs", "workflow/runs", "harness/reports", "harness/scenarios", "index", "memory", "playtests", "project-docs", "benchmarks/reports"]) {
    const physical = await physicalDestination(path.join(workspaceRoot, dir));
    if (!within(workspaceRoot, physical)) throw new Error("Operational directory symlink/junction must stay inside its workspace.");
  }
}

async function physicalDestination(destination) {
  try { return await realpath(destination); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    const parent = path.dirname(destination);
    if (parent === destination) throw error;
    return path.join(await physicalDestination(parent), path.basename(destination));
  }
}

async function optionalJson(file) {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}
