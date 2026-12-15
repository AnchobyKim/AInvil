import { readFile, writeFile } from "node:fs/promises";
const modules = [
  ["hash", "ui-sha256.mjs", "uiSha256"],
  ["design", "ui-design-system.mjs", "uiContentHash, resolveUiTokens, resolveUiDesign"],
  ["merge", "ui-roundtrip.mjs", "createUiMergeSnapshot, planUiRoundTripMerge, applyUiMergePlan"],
  ["ux", "ui-ux.mjs", "uiAuthoringHash, createUiUx, validateUiAuthoring, resolveUiAuthoring, diagnoseUi, applyUiPatch, undoUiPatch, uiRepairContext, runUiRepairSequence, createUiDiagnosticCache, uiPatterns, searchUiPatterns, insertUiPattern"]
];
let source = "// Generated from core UI contracts by build-ui-creator-contracts.mjs. Do not edit.\n(() => {\n'use strict';\n";
for (const [name, file, exports] of modules) {
  let code = await readFile(new URL(`../core/${file}`, import.meta.url), "utf8");
  code = code.replace(/^import .+;\r?\n/gm, "").replace(/^export /gm, "");
  const injected = name === "design" ? "const {uiSha256}=hash;\n" : name === "merge" ? "const {uiContentHash}=design;\n" : name === "ux" ? "const {uiContentHash,resolveUiDesign}=design;\n" : "";
  source += `const ${name}=(() => {\n${injected}${code}\nreturn {${exports}};\n})();\n`;
}
source += "window.AInvilUiContracts={...design,...merge,...ux};\n})();\n";
await writeFile(new URL("../ui-creator/contracts.js", import.meta.url), source);
