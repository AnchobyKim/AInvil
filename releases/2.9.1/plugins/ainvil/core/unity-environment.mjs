import path from "node:path";
import { stat, readFile, readdir } from "node:fs/promises";

async function optionalJson(file) {
  try { return JSON.parse(await readFile(file,"utf8")); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

async function present(file) {
  try { await stat(file); return true; }
  catch (error) { if (["ENOENT","ENOTDIR"].includes(error.code)) return false; throw error; }
}

export async function resolveUnityPackageVersion(projectRoot, name, locked) {
  if (!/^[a-z0-9]+(?:[.-][a-z0-9]+)+$/.test(name)) return null;
  if (locked?.source === "embedded" || locked?.version === "file:" + name) {
    if (locked.version !== "file:" + name) return null;
    const metadata = await optionalJson(path.join(projectRoot,"Packages",name,"package.json"));
    return metadata?.name === name && typeof metadata.version === "string" ? metadata.version : null;
  }
  return /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(locked?.version || "") ? locked.version : null;
}

export async function inspectUnityEnvironment({ projectRoot, unityEditorPath, requiredUnityModules = [] }) {
  const packages = path.join(projectRoot,"Packages");
  const manifest = await optionalJson(path.join(packages,"manifest.json"));
  const lock = await optionalJson(path.join(packages,"packages-lock.json"));
  const issues = [];
  const resolved = {};
  if (!manifest) issues.push({ level:"Unknown", check:"manifest", reason:"Project package manifest is missing" });
  if (!lock) issues.push({ level:"Unknown", check:"lock", reason:"No resolved package lock; verify at import" });
  const entries = await readdir(packages,{withFileTypes:true}).catch(error => {
    if (error.code === "ENOENT") return []; throw error;
  });
  const embedded = [];
  for (const entry of entries.filter(entry => entry.isDirectory())) {
    const metadata = await optionalJson(path.join(packages,entry.name,"package.json"));
    if (!metadata?.name) continue;
    embedded.push({ name:metadata.name, directory:entry.name, version:metadata.version ?? null, minimumEditor:metadata.unity ?? null });
    if (!await present(path.join(packages,entry.name,"Tests"))) continue;
    if (!manifest?.dependencies?.["com.unity.test-framework"] && !lock?.dependencies?.["com.unity.test-framework"])
      issues.push({ level:"Warning", check:"embedded-tests", package:metadata.name, reason:"Embedded Tests directory without resolved Unity Test Framework; inspect the asmdef references before compiling" });
  }
  for (const [name, locked] of Object.entries(lock?.dependencies || {})) {
    const version = await resolveUnityPackageVersion(projectRoot,name,locked);
    if (version) resolved[name] = version;
    const declared = manifest?.dependencies?.[name];
    if (locked.source === "embedded" && !version || declared && /^\d+\.\d+\.\d+$/.test(declared) && locked.depth === 0 && version && declared !== version)
      issues.push({ level:"Warning", check:"lock", package:name, declared:declared ?? null, resolved:version, reason:"Manifest and lock or embedded identity require resolution" });
  }
  for (const name of requiredUnityModules) {
    if (!manifest?.dependencies?.[name] && !lock?.dependencies?.[name])
      issues.push({ level:"Blocked", check:"required-module", package:name, reason:"Required module is absent from manifest and lock" });
  }
  const requiredVersion = (await readFile(path.join(projectRoot,"ProjectSettings/ProjectVersion.txt"), "utf8").catch(error => {
    if (error.code === "ENOENT") return ""; throw error;
  })).match(/^m_EditorVersion:\s*(\S+)/m)?.[1] ?? null;
  const base = unityEditorPath ? path.dirname(path.resolve(unityEditorPath)) : null;
  const editorFound = base && await present(unityEditorPath);
  const editorFolderVersion = base ? path.basename(path.dirname(base)) : null;
  const builtin = base ? await optionalJson(path.join(base,"Data/Resources/PackageManager/BuiltInPackages/com.unity.ugui/package.json")) : null;
  const ugui = embedded.find(entry => entry.name === "com.unity.ugui");
  if (ugui && builtin?.version && ugui.version !== builtin.version)
    issues.push({ level:"Warning", check:"builtin-override", package:ugui.name, reason:"Embedded UGUI overrides the version shipped by this Editor; check API compatibility" });
  if (base && !editorFound) issues.push({ level:"Blocked", check:"editor", reason:"Specified Unity executable does not exist" });
  if (base && requiredVersion && /^\d+\.\d+\.\d+/.test(editorFolderVersion) && requiredVersion !== editorFolderVersion)
    issues.push({ level:"Warning", check:"editor-version", reason:"Editor folder version differs from ProjectVersion.txt; verify the executable version" });
  const playbackModulePresent = base ? await present(path.join(base,"Data/PlaybackEngines/WindowsStandaloneSupport")) : null;
  const dotNetSdkPresent = base ? await present(path.join(base,"Data/DotNetSdk")) : null;
  return { requiredVersion, editorFolderVersion, editorExecutablePresent: editorFound ?? null,
    actualEditorVersion:"Unknown (observe executable metadata or running Editor)", windowsStandaloneModulePresent:playbackModulePresent,
    bundledUguiVersion:builtin?.version ?? null, dotNetSdkPresent, packageVersions:resolved, embedded,
    beeArtifactsPresent:await present(path.join(projectRoot,"Library/Bee/artifacts")), issues,
    bridgeSourcePresent:await present(path.join(packages,"com.codex.unity-bridge/package.json")), bridgeRuntimeIdentity:"Unverified" };
}
