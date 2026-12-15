import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, realpathSync } from "node:fs";

const coreDir = path.dirname(fileURLToPath(import.meta.url));

export const pluginRoot = path.resolve(coreDir, "..");

function argument(name) {
  const at = process.argv.indexOf(name);
  if (at < 0) return null;
  const value = process.argv[at + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a path.`);
  return value;
}

const selectedProject = argument("--project") || process.env.AINVIL_PROJECT_PATH;
export const projectRoot = selectedProject ? path.resolve(selectedProject) : null;
const selectedWorkspace = argument("--workspace") || process.env.AINVIL_WORKSPACE || (projectRoot ? path.join(projectRoot, ".ainvil") : null);
export const workspaceRoot = selectedWorkspace ? path.resolve(selectedWorkspace) : null;
// Only the explicitly requested adoption entry point may inspect an old/copy manifest.
// The adopter itself checks logical identity, boundaries and rotates local ownership.
export const isExplicitWorkspaceAdoption = (() => {
  if (process.argv[2] !== "automation") return false;
  const inline = argument("--request"), file = argument("--file");
  if (!inline && !file) return false;
  const request = JSON.parse(inline || readFileSync(path.resolve(file), "utf8"));
  return request?.action === "workspace-adopt";
})();
// Apply the identity guard to direct scripts/API clients as well as the CLI.
if (workspaceRoot && projectRoot && !isExplicitWorkspaceAdoption) {
  let manifest;
  try { manifest = JSON.parse(readFileSync(path.join(workspaceRoot, "state/workspace_manifest.json"), "utf8")); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const identity = (value) => { const resolved = realpathSync.native(value); return process.platform === "win32" ? resolved.toLowerCase() : resolved; };
  if (manifest && (!manifest.unityProjectPath || identity(manifest.unityProjectPath) !== identity(projectRoot))) {
    throw new Error("Selected workspace belongs to a different project.");
  }
}
const operationalPrefixes = ["state", "reports", "reviews", "workflow", "experiments", "validation/evidence", "validation/designs",
  "benchmarks/reports", "harness/reports", "harness/scenarios", "index", "memory", "playtests", "project-docs"];

export const ainvilPaths = {
  root: pluginRoot,
  state: resolveAInvilPath("state"),
  reports: resolveAInvilPath("reports"),
  reviews: resolveAInvilPath("reviews"),
  docs: path.join(pluginRoot, "docs"),
  templates: path.join(pluginRoot, "templates"),
  schemas: path.join(pluginRoot, "schemas"),
  benchmarkDatasets: path.join(pluginRoot, "benchmarks/datasets"),
  benchmarkReports: resolveAInvilPath("benchmarks/reports"),
  scripts: path.join(pluginRoot, "scripts"),
  cli: path.join(pluginRoot, "cli"),
  core: path.join(pluginRoot, "core")
};

export function resolveAInvilPath(...segments) {
  const raw = segments.join("/").replaceAll("\\", "/");
  const logical = path.posix.normalize(raw);
  const operational = operationalPrefixes.some((prefix) => logical === prefix || logical.startsWith(`${prefix}/`) || raw.startsWith(`${prefix}/`));
  if (workspaceRoot && operational) {
    const resolved = path.resolve(workspaceRoot, ...segments);
    const relative = path.relative(workspaceRoot, resolved);
    if (relative.startsWith(`..${path.sep}`) || relative === ".." || path.isAbsolute(relative)) throw new Error(`Operational artifact escapes workspace: ${logical}`);
    return resolved;
  }
  return path.resolve(pluginRoot, ...segments);
}

export function relativeAInvilPath(filePath) {
  if (workspaceRoot) {
    const relative = path.relative(workspaceRoot, filePath);
    if (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) return relative.replaceAll(path.sep, "/");
  }
  return path.relative(pluginRoot, filePath).replaceAll(path.sep, "/");
}
