import path from "node:path";
import { fileURLToPath } from "node:url";
import { freezePlatformVersion, verifyPlatformVersion } from "../core/platform-freeze.mjs";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const at = process.argv.indexOf("--verify");
const result = at >= 0 ? await verifyPlatformVersion({ manifestPath: process.argv[at + 1], root }) : await freezePlatformVersion({ version: process.argv[2] || "2.9.1", root });
console.log(JSON.stringify({ manifestPath: result.manifestPath, freezeId: result.manifest.freezeId, version: result.manifest.platformVersion,
  sourceDigest: result.manifest.sourceDigest, files: result.manifest.files.length, currentSourceMatches: result.currentSourceMatches, archivedSourceMatches: result.archivedSourceMatches }, null, 2));
if (!result.currentSourceMatches || !result.archivedSourceMatches) process.exitCode = 1;
