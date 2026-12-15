import { readFile, realpath, mkdir, open, unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { buildProjectIndex, canonicalProject, sourceHash } from "./index-store.mjs";
import { loadSemanticMetadata, recordSemanticMetadata } from "./retrieval.mjs";
import { writeArtifact } from "./artifact-io.mjs";
import { normalizeProjectPath } from "./validation-coverage.mjs";

const meaningful = (node) => node.kind === "NamedType" || node.kind === "UnityObject" && ["GameObject", "MonoBehaviourOrScriptableObject"].includes(node.unityType)
  || node.kind === "Method" && node.accessibility === "Public";
const active = new Set(["Pending", "Claimed", "NeedsRequirements"]);

export async function semanticWorkspace(options) {
  if (!options.projectRoot || !options.workspaceRoot) throw new Error("projectRoot and workspaceRoot are required.");
  const projectRoot = await canonicalProject(options.projectRoot), workspaceRoot = path.resolve(options.workspaceRoot);
  const manifest = JSON.parse(await readFile(path.join(workspaceRoot, "state/workspace_manifest.json"), "utf8"));
  try { await readFile(path.join(workspaceRoot, "state/workspace_adoption_pending.json")); throw new Error("Workspace adoption is incomplete; resume workspace-adopt"); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  let boundProject;
  try { boundProject = await canonicalProject(manifest.unityProjectPath); } catch { throw new Error("Semantic workspace belongs to another project."); }
  if (normalizeProjectPath(boundProject) !== normalizeProjectPath(projectRoot)) throw new Error("Semantic workspace belongs to another project.");
  const authored = await readFile(path.join(projectRoot, "ProjectSettings/AInvilProjectIdentity.json"), "utf8").then(JSON.parse).catch((error) => { if (error.code === "ENOENT") return null; throw error; });
  if (manifest.projectId && authored?.projectId && manifest.projectId !== authored.projectId) throw new Error("Semantic workspace logical identity mismatch; explicit workspace adoption required.");
  const storePath = path.resolve(options.storePath || path.join(workspaceRoot, "index/project-index.json"));
  const relative = path.relative(workspaceRoot, storePath);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error("Semantic index must be inside its workspace.");
  const physicalWorkspace = await realpath(workspaceRoot), physicalStore = await physicalDestination(storePath);
  const physicalRelative = path.relative(physicalWorkspace, physicalStore);
  if (physicalRelative === ".." || physicalRelative.startsWith(`..${path.sep}`) || path.isAbsolute(physicalRelative)) throw new Error("Semantic store symlink escapes its workspace.");
  for (const dir of ["memory", "state", "reports", "validation/evidence", "playtests"]) {
    const relative = path.relative(physicalWorkspace, await physicalDestination(path.join(workspaceRoot, dir)));
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error("Operational directory symlink escapes its workspace.");
  }
  return { projectRoot, workspaceRoot, storePath, excludedRoots: [workspaceRoot],
    projectId: manifest.projectId || null, workspaceInstanceId: manifest.workspaceInstanceId || null };
}

async function stateOf(settings) {
  const file = path.join(settings.workspaceRoot, "memory/semantic-lifecycle.json");
  try {
    const state = JSON.parse(await readFile(file, "utf8"));
    if (state.projectRoot !== settings.projectRoot || state.schemaVersion !== "1.0.0") throw new Error("Invalid semantic lifecycle identity/schema.");
    return state;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { schemaVersion: "1.0.0", projectRoot: settings.projectRoot, sessions: [], jobs: [], staleMetadata: [], observedFiles: {} };
  }
}
const save = (settings, state) => writeArtifact(path.join(settings.workspaceRoot, "memory/semantic-lifecycle.json"), `${JSON.stringify(state, null, 2)}\n`);
const ids = (values = []) => [...new Set(values)].sort();

async function beginSemanticWorkUnlocked(options) {
  const settings = await semanticWorkspace(options), state = await stateOf(settings);
  const workId = options.workId || `WORK-${randomUUID()}`;
  if (state.sessions.some((item) => item.workId === workId)) throw new Error("workId already exists.");
  const requirementIds = ids(options.requirementIds);
  if (requirementIds.some((id) => !/^REQ-[A-Za-z0-9-]+$/.test(id))) throw new Error("Invalid requirement ID.");
  const { index } = await (options.indexBuilder || buildProjectIndex)(settings);
  const baseline = Object.fromEntries(Object.entries(index.files).map(([file, value]) => [file, value.hash]));
  const session = { workId, status: "InProgress", requirementIds, startedAt: new Date().toISOString(),
    baseline, baselineSymbols: index.nodes.filter(meaningful).map((node) => node.id), completedAt: null };
  state.sessions.push(session);
  if (!Object.keys(state.observedFiles).length) state.observedFiles = baseline;
  await save(settings, state);
  return session;
}

async function refreshSemanticLifecycleUnlocked(options) {
  const settings = await semanticWorkspace(options), state = await stateOf(settings);
  const { index, statistics } = await (options.indexBuilder || buildProjectIndex)(settings);
  const currentFiles = Object.fromEntries(Object.entries(index.files).map(([file, value]) => [file, value.hash]));
  const changedFiles = ids([...Object.keys(state.observedFiles), ...Object.keys(currentFiles)]
    .filter((file) => state.observedFiles[file] !== currentFiles[file]));
  const metadata = await loadSemanticMetadata(settings);
  state.staleMetadata = metadata.records.filter((record) => currentFiles[record.file] !== record.sourceHash
    || !index.nodes.some((node) => node.id === record.symbolId)).map((record) => ({ id: record.id, symbolId: record.symbolId,
    file: record.file, sourceHash: record.sourceHash, status: currentFiles[record.file] ? "Stale" : "Removed" }));
  const now = Date.now();
  for (const job of state.jobs) {
    if (!active.has(job.status)) continue;
    if (!index.nodes.some((node) => node.id === job.symbolId && node.sourceHash === job.sourceHash)) {
      job.status = currentFiles[job.file] ? "Superseded" : "Removed";
    } else if (job.status === "Claimed" && Date.parse(job.leaseUntil) <= now) { job.status = job.requirementIds.length ? "Pending" : "NeedsRequirements"; job.claimant = null; }
  }
  const sessions = state.sessions.filter((session) => session.status !== "Complete");
  for (const node of index.nodes.filter((node) => meaningful(node) || metadata.records.some((record) => record.symbolId === node.id))) {
    const affectedSessions = sessions.filter((session) => session.baseline[node.file] !== currentFiles[node.file]);
    if (!changedFiles.includes(node.file) && !affectedSessions.length && !state.staleMetadata.some((record) => record.symbolId === node.id)) continue;
    const requirements = ids([...affectedSessions.flatMap((session) => session.requirementIds), ...(options.requirementIds || []),
      ...metadata.records.filter((record) => record.symbolId === node.id).flatMap((record) => record.requirementIds || [])]);
    const fresh = metadata.records.find((record) => record.symbolId === node.id && record.file === node.file && record.sourceHash === node.sourceHash
      && requirements.every((id) => record.requirementIds?.includes(id)));
    const jobId = `SEM-${sourceHash(`${node.id}|${node.file}|${node.sourceHash}`).slice(0, 24)}`;
    let job = state.jobs.find((item) => item.jobId === jobId);
    if (!job) {
      job = { jobId, symbolId: node.id, file: node.file, sourceHash: node.sourceHash, name: node.name,
        requirementIds: requirements, workIds: affectedSessions.map((session) => session.workId),
        status: fresh ? "Complete" : requirements.length ? "Pending" : "NeedsRequirements", createdAt: new Date().toISOString(), claimant: null, leaseUntil: null };
      state.jobs.push(job);
    } else {
      job.requirementIds = ids([...job.requirementIds, ...requirements]); job.workIds = ids([...job.workIds, ...affectedSessions.map((session) => session.workId)]);
      if (fresh) job.status = "Complete";
      else if (job.status === "Complete") job.status = job.requirementIds.length ? "Pending" : "NeedsRequirements";
      else if (job.status === "NeedsRequirements" && job.requirementIds.length) job.status = "Pending";
    }
  }
  state.observedFiles = currentFiles; state.refreshedAt = new Date().toISOString();
  await save(settings, state);
  return { schemaVersion: "1.0.0", projectRoot: settings.projectRoot, statistics, changedFiles,
    staleMetadata: state.staleMetadata, jobs: state.jobs.filter((job) => active.has(job.status)),
    removedOrSuperseded: state.jobs.filter((job) => ["Removed", "Superseded"].includes(job.status)).map((job) => job.jobId) };
}

async function claimSemanticJobsUnlocked(options) {
  if (!options.claimant?.trim()) throw new Error("A claimant is required.");
  const limit = options.limit ?? 8, leaseMs = options.leaseMs ?? 300000;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isFinite(leaseMs) || leaseMs < 1000 || leaseMs > 3600000) throw new Error("Invalid claim limit or lease.");
  await refreshSemanticLifecycleUnlocked(options);
  const settings = await semanticWorkspace(options), state = await stateOf(settings);
  const jobs = state.jobs.filter((job) => job.status === "Pending" && (!options.workId || job.workIds.includes(options.workId))).slice(0, limit);
  for (const job of jobs) { job.status = "Claimed"; job.claimant = options.claimant; job.leaseUntil = new Date(Date.now() + leaseMs).toISOString(); }
  await save(settings, state);
  return { jobs, instructions: "Read the indexed source. Submit concise meaning with exact symbolId/file/sourceHash and linked requirements. Do not infer runtime verification from code." };
}

async function completeSemanticJobUnlocked(options) {
  const settings = await semanticWorkspace(options), state = await stateOf(settings);
  const job = state.jobs.find((item) => item.jobId === options.jobId);
  if (!job || !active.has(job.status)) throw new Error("Semantic job is not active.");
  if (job.status === "Claimed" && (job.claimant !== options.claimant || Date.parse(job.leaseUntil) <= Date.now())) throw new Error("Claim does not belong to this worker or has expired.");
  if (options.record?.symbolId !== job.symbolId || options.record?.file !== job.file || options.record?.sourceHash !== job.sourceHash) throw new Error("Semantic record does not match the queued source version.");
  if (job.requirementIds.some((id) => !options.record.requirementIds?.includes(id))) throw new Error("Semantic record must preserve the work's requirement links.");
  const record = await recordSemanticMetadata({ ...settings, record: options.record });
  job.status = "Complete"; job.completedAt = new Date().toISOString(); job.recordId = record.id;
  await save(settings, state);
  return { job, record };
}

async function finishSemanticWorkUnlocked(options) {
  if (!options.workId) throw new Error("workId is required.");
  // Rechecking a completed work item after edits must attach new jobs to that work.
  const initialSettings = await semanticWorkspace(options), initialState = await stateOf(initialSettings);
  const prior = initialState.sessions.find((item) => item.workId === options.workId);
  if (!prior) throw new Error("Unknown work session.");
  if (prior.status === "Complete") { prior.status = "InProgress"; prior.completedAt = null; await save(initialSettings, initialState); }
  const refreshed = await refreshSemanticLifecycleUnlocked(options);
  const settings = await semanticWorkspace(options), state = await stateOf(settings);
  const session = state.sessions.find((item) => item.workId === options.workId);
  if (!session) throw new Error("Unknown work session.");
  const missing = state.jobs.filter((job) => job.workIds.includes(options.workId) && active.has(job.status));
  session.status = missing.length ? "NeedsSemanticUpdates" : "Complete";
  session.completedAt = missing.length ? null : new Date().toISOString();
  await save(settings, state);
  return { complete: !missing.length, workId: session.workId, status: session.status, missingJobs: missing, changedFiles: refreshed.changedFiles,
    validation: "Semantic completion only; no game behavior was validated." };
}

export async function watchSemanticLifecycle(options) {
  const intervalMs = options.intervalMs ?? 1000;
  if (!Number.isFinite(intervalMs) || intervalMs < 100 || intervalMs > 60000) throw new Error("Invalid watch interval.");
  while (!options.signal?.aborted) {
    const result = await refreshSemanticLifecycle(options);
    await options.onRefresh?.(result);
    if (options.once) return result;
    await new Promise((resolve) => { const timer = setTimeout(done, intervalMs); const signal = options.signal; function done() { clearTimeout(timer); signal?.removeEventListener("abort", done); resolve(); } signal?.addEventListener("abort", done, { once: true }); });
  }
}

export async function readSemanticLifecycle(options) {
  const settings = await semanticWorkspace(options);
  return stateOf(settings);
}

export const beginSemanticWork = (options) => withSemanticWorkspaceLock(options, () => beginSemanticWorkUnlocked(options));
export const refreshSemanticLifecycle = (options) => withSemanticWorkspaceLock(options, () => refreshSemanticLifecycleUnlocked(options));
export const claimSemanticJobs = (options) => withSemanticWorkspaceLock(options, () => claimSemanticJobsUnlocked(options));
export const completeSemanticJob = (options) => withSemanticWorkspaceLock(options, () => completeSemanticJobUnlocked(options));
export const finishSemanticWork = (options) => withSemanticWorkspaceLock(options, () => finishSemanticWorkUnlocked(options));

export async function withSemanticWorkspaceLock(options, operation, name = "semantic-lifecycle") {
  const settings = await semanticWorkspace(options), file = path.join(settings.workspaceRoot, "memory", `${name}.lock`);
  await mkdir(path.dirname(file), { recursive: true });
  const token = randomUUID(), deadline = Date.now() + 30000;
  while (true) {
    try { const handle = await open(file, "wx"); await handle.writeFile(JSON.stringify({ token, pid: process.pid, createdAt: Date.now() })); await handle.close(); break; }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      await recoverAbandonedLock(file);
      if (Date.now() >= deadline) throw new Error(`Workspace operation is busy: ${name}`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  try { return await operation(); }
  finally { try { const owned = JSON.parse(await readFile(file, "utf8")); if (owned.token === token) await unlink(file); } catch (error) { if (error.code !== "ENOENT") throw error; } }
}

async function recoverAbandonedLock(file) {
  const recoveryFile = `${file}.recovery`;
  let guard;
  try { guard = await open(recoveryFile, "wx"); }
  catch (error) { if (error.code === "EEXIST") return; throw error; }
  try {
    let value; try { value = JSON.parse(await readFile(file, "utf8")); } catch (error) { if (error.code === "ENOENT") return; throw error; }
    if (!Number.isInteger(value.pid) || value.pid <= 0 || !value.token) return;
    let dead = false;
    try { process.kill(value.pid, 0); } catch (error) { dead = error.code === "ESRCH"; }
    if (dead) await unlink(file).catch((error) => { if (error.code !== "ENOENT") throw error; });
  } finally { await guard.close(); await unlink(recoveryFile).catch((error) => { if (error.code !== "ENOENT") throw error; }); }
}

async function physicalDestination(file) {
  try { return await realpath(file); }
  catch (error) { if (error.code !== "ENOENT") throw error; const parent = path.dirname(file); if (parent === file) throw error; return path.join(await physicalDestination(parent), path.basename(file)); }
}
