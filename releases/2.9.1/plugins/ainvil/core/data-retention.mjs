import { readdir, readFile, realpath, lstat, unlink } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { semanticWorkspace, withSemanticWorkspaceLock } from "./semantic-lifecycle.mjs";
const digest = (v) => createHash("sha256").update(typeof v === "string" || Buffer.isBuffer(v) ? v : JSON.stringify(v)).digest("hex");
const inside = (root, target) => { const rel = path.relative(root, target); return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel); };

export async function planDataRetention(options) {
  const c = await semanticWorkspace(options), files = [], maxAgeDays = options.maxAgeDays ?? 30;
  if (!Number.isFinite(maxAgeDays) || maxAgeDays < 0) throw new Error("maxAgeDays must be non-negative");
  const now = options.now ?? Date.now(), root = await realpath(c.workspaceRoot);
  for (const category of ["index", "generated"]) await visit(path.join(root, category));
  async function visit(directory) {
    let entries; try { entries = await readdir(directory, { withFileTypes: true }); } catch (e) { if (e.code === "ENOENT") return; throw e; }
    if (!inside(root, await realpath(directory))) throw new Error("Cache directory escapes workspace");
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) { await visit(file); continue; }
      if (!entry.isFile()) continue;
      const physical = await realpath(file); if (!inside(root, physical)) throw new Error("Cache file escapes workspace");
      const stat = await lstat(file);
      if (now - stat.mtimeMs < maxAgeDays * 86400000) continue;
      files.push({ path: path.relative(root, file).replaceAll("\\", "/"), sha256: digest(await readFile(file)), bytes: stat.size });
    }
  }
  const plan = { schemaVersion: "1.0.0", workspaceRoot: c.workspaceRoot, projectRoot: c.projectRoot, createdAt: new Date(now).toISOString(), maxAgeDays,
    files: files.sort((a, b) => a.path.localeCompare(b.path)), protected: ["state", "memory", "workflow", "validation", "playtests", "reviews", "project-docs", "installation backups", "all authored project assets"], applied: false };
  return { ...plan, planHash: digest(plan) };
}

export const applyDataRetentionPlan = (options) => withSemanticWorkspaceLock(options, async () => {
  const c = await semanticWorkspace(options), { planHash, ...plan } = options.plan || {};
  if (!planHash || digest(plan) !== planHash || plan.workspaceRoot !== c.workspaceRoot || plan.projectRoot !== c.projectRoot || !Array.isArray(plan.files)) throw new Error("Retention plan identity/integrity mismatch");
  const root = await realpath(c.workspaceRoot), targets = [];
  // Preflight every target before deletion; a stale plan cannot partially start deleting caches.
  for (const file of plan.files) {
    if (typeof file.path !== "string" || !/^(index|generated)\//.test(file.path) || file.path.includes("\\") || file.path.split("/").includes("..")) throw new Error("Only planned regenerable cache files can be removed");
    const target = path.resolve(root, file.path);
    if (!inside(root, target) || !inside(root, await realpath(target)) || (await lstat(target)).isSymbolicLink() || digest(await readFile(target)) !== file.sha256) throw new Error("Cache changed or escapes workspace; create a fresh retention plan");
    targets.push(target);
  }
  const removed = [];
  for (let i = 0; i < targets.length; i++) { await unlink(targets[i]); removed.push(plan.files[i].path); }
  return { schemaVersion: "1.0.0", planHash, removed, applied: true, evidenceDeleted: false };
}, "cache-retention");
