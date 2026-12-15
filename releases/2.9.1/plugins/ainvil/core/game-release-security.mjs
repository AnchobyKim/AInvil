import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { executionFingerprint } from "./execution-contract.mjs";

const sha256 = /^[a-f0-9]{64}$/;
const severities = ["Critical", "High", "Medium", "Low"];
const sourceChecks = ["credentials", "network", "input-and-files", "dependencies", "permissions",
  "logs", "authentication", "developer-features", "asset-licenses"];
const runtimeChecks = ["core-loop", "input", "ui", "save", "major-features"];
const bridgeMarkers = ["CodexUnityBridgeServer", "AInvilInputTestBridge",
  "AInvilRuntimeInputTestBridge", "AInvilVirtualInputDriver"];
const compiledExtensions = new Set([".dll", ".exe", ".so", ".dylib", ".dat", ".wasm"]);
const compiledMarkers = bridgeMarkers.flatMap((name) =>
  [Buffer.from(name, "utf8"), Buffer.from(name, "utf16le")]);
const markerOverlap = Math.max(...compiledMarkers.map((marker) => marker.length)) - 1;

function detail(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function currentRecord(record, timestamp, startKey) {
  const start = typeof record?.[startKey] === "string" ? Date.parse(record[startKey]) : NaN;
  const end = typeof record?.validUntil === "string" ? Date.parse(record.validUntil) : NaN;
  return start <= timestamp && timestamp < end;
}

async function inspectFile(file, scanCompiled) {
  const hash = createHash("sha256");
  let bytes = 0;
  let tail = Buffer.alloc(0);
  const markerIndexes = new Set();
  for await (const chunk of createReadStream(file)) {
    hash.update(chunk);
    bytes += chunk.length;
    if (scanCompiled) {
      const window = Buffer.concat([tail, chunk]);
      compiledMarkers.forEach((marker, index) => {
        if (window.includes(marker)) markerIndexes.add(Math.floor(index / 2));
      });
      tail = window.subarray(Math.max(0, window.length - markerOverlap));
    }
  }
  return { bytes, sha256: hash.digest("hex"), markers: [...markerIndexes].sort().map((i) => bridgeMarkers[i]) };
}

export async function auditGameRelease({ packageRoot, evidenceRoot, record = {}, approvals = [],
  expectedSourceDigest, expectedPackageDigest } = {}, { verifyUserApproval } = {}) {
  if (!detail(packageRoot)) throw new Error("A staged release package directory is required");
  const root = path.resolve(packageRoot);
  const files = [];
  const findings = [];
  const auditedAt = Date.now();
  const issue = (id, severity, evidence) => findings.push({ id, severity, evidence });
  const evidenceBase = evidenceRoot ? await realpath(evidenceRoot).catch(() => null) : null;
  const verifiedEvidence = new Map();
  async function verifyEvidence(evidence) {
    const ref = evidence?.ref;
    if (!evidenceBase || !detail(ref) || !sha256.test(evidence?.sha256) || /[\\:]/.test(ref) ||
      ref.split("/").some((part) => !part || part === "." || part === "..")) return false;
    if (!verifiedEvidence.has(ref)) {
      const target = path.resolve(evidenceBase, ref);
      const digest = await realpath(target).then(async (physical) => {
        const relative = path.relative(evidenceBase, physical);
        if (!relative || relative.startsWith(`..${path.sep}`) || relative === ".." || path.isAbsolute(relative) ||
          physical !== target) return null;
        const info = await lstat(physical);
        if (!info.isFile() || info.size === 0 || info.size > 16 * 1024 * 1024) return null;
        return (await inspectFile(physical, false)).sha256;
      }).catch(() => null);
      verifiedEvidence.set(ref, digest);
    }
    return verifiedEvidence.get(ref) === evidence.sha256;
  }

  async function collect(file, relative) {
    const state = await lstat(file);
    if (state.isSymbolicLink() || (!state.isFile() && !state.isDirectory())) {
      issue(`package-entry:${relative}`, "High", "Only regular files and directories can be inspected.");
      return;
    }
    if (state.isDirectory()) {
      for (const name of (await readdir(file)).sort()) {
        await collect(path.join(file, name), relative ? `${relative}/${name}` : name);
      }
      return;
    }
    const name = path.basename(file);
    if (/^(?:\.env(?:\..*)?|steam_appid\.txt|credentials\.json|id_ed25519|id_rsa)$/i.test(name) ||
      /\.(?:pfx|p12|key)$/i.test(name)) {
      issue(`prohibited-file:${relative}`, "High", "Staging contains a prohibited credential or developer configuration file.");
    }
    if (/\.(?:pdb|debug|mdb|sym)$/i.test(name) ||
      /(?:^|\/)[^/]*(?:\.dsym|_BackUpThisFolder_ButDontShipItWithYourGame)(?:\/|$)/i.test(relative)) {
      issue(`debug-symbols:${relative}`, "High", "Keep debug symbols or Unity debug output outside the distribution package.");
    }
    const { bytes, sha256: digest, markers } = await inspectFile(file, compiledExtensions.has(path.extname(name).toLowerCase()));
    const after = await lstat(file);
    if (state.ino !== after.ino || state.size !== bytes || state.size !== after.size ||
      state.mtimeMs !== after.mtimeMs || state.ctimeMs !== after.ctimeMs) {
      issue(`staging-changed:${relative}`, "High", "The staged file changed while it was being inspected.");
    }
    files.push({ path: relative, bytes, sha256: digest });
    if (markers.length || /^Codex\.UnityBridge\.Editor\.dll$/i.test(name)) {
      issue(`validation-code:${relative}`, "High", markers.length
        ? `Compiled marker requires review: ${markers.join(", ")}`
        : "The Editor bridge assembly is present in the distribution package.");
    }
  }

  const rootState = await lstat(root);
  if (!rootState.isDirectory() || rootState.isSymbolicLink()) throw new Error("Package root must be a staged directory");
  await collect(root, "");
  files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const packageDigest = executionFingerprint(files);
  if (expectedPackageDigest !== undefined && expectedPackageDigest !== packageDigest)
    issue("package-drift", "High", "Staged bytes differ from the previously reviewed package digest.");
  const recordMatches = files.length > 0 && record?.packageDigest === packageDigest && sha256.test(record?.sourceDigest) &&
    record.sourceDigest === expectedSourceDigest;
  if (!recordMatches) issue("package-provenance", "High", "Supply the current package digest and a source snapshot digest.");

  const build = record?.build;
  const validUnity = build?.engine === "Unity" && build.target === "StandaloneWindows64" &&
    build.scriptingBackend === "IL2CPP" && build.result === "Succeeded" && build.errors === 0;
  if (!recordMatches || !validUnity || build.profile !== "Release" || build.development !== false ||
    build.debugging !== false || !detail(build.engineVersion) || !detail(build.target) ||
    !await verifyEvidence(build.evidence) || !files.some((file) => file.path === build.entrypoint)) {
    issue("release-build", "High", "Supply a Unity IL2CPP release build record and a staged player entry point.");
  }
  if (validUnity && detail(build.entrypoint)) {
    const dataFolder = `${build.entrypoint.replace(/\.exe$/i, "")}_Data`;
    const requiredFiles = [build.entrypoint, "UnityPlayer.dll", "GameAssembly.dll",
      `${dataFolder}/il2cpp_data/Metadata/global-metadata.dat`];
    if (!/^[^/\\]+\.exe$/i.test(build.entrypoint) ||
      requiredFiles.some((required) => !files.some((file) =>
        file.path.toLowerCase() === required.toLowerCase() && file.bytes > 0))) {
      issue("unity-player-layout", "High", "The staged Windows IL2CPP player is missing expected executable, runtime, or metadata files.");
    }
  }

  for (const [scope, required] of [["sourceReview", sourceChecks], ["runtimeReview", runtimeChecks]]) {
    const review = record?.[scope];
    for (const id of required) {
      const item = review?.checks?.[id];
      if (!recordMatches || !detail(review?.reviewer) || !currentRecord(review, auditedAt, "reviewedAt") || review.packageDigest !== packageDigest ||
        review.sourceDigest !== record.sourceDigest || item?.status !== "Passed" || !await verifyEvidence(item.evidence)) {
        issue(`${scope}:${id}`, "High", `Missing or failed ${scope} evidence for ${id} on this release.`);
      }
    }
  }

  const findingIds = new Set();
  const reportedFindings = record?.sourceReview?.findings;
  if (!Array.isArray(reportedFindings)) issue("source-findings", "High", "Record source findings explicitly, including an empty list when none were found.");
  for (const item of Array.isArray(reportedFindings) ? reportedFindings : []) {
    if (!detail(item?.id) || findingIds.has(item.id) || !severities.includes(item.severity) || !await verifyEvidence(item.evidence)) {
      issue("invalid-source-finding", "High", "Source findings require unique IDs, evidence and a supported severity.");
      continue;
    }
    findingIds.add(item.id);
    const findingDigest = executionFingerprint({ id: item.id, severity: item.severity, evidence: item.evidence });
    const candidate = recordMatches && Array.isArray(approvals) && approvals.find((candidate) =>
      candidate?.packageDigest === packageDigest && candidate.sourceDigest === record.sourceDigest &&
      candidate.findingDigest === findingDigest && detail(candidate.approvedBy) &&
      detail(candidate.rationale) && currentRecord(candidate, auditedAt, "approvedAt"));
    const approval = candidate && typeof verifyUserApproval === "function" &&
      await verifyEvidence(candidate.authorizationRef) &&
      await verifyUserApproval(candidate) === true ? candidate : null;
    findings.push({ id: `source-finding:${item.id}`, severity: item.severity, evidence: item.evidence,
      findingDigest, approval: approval || null });
  }
  const blockers = findings.filter((finding) =>
    ["Critical", "High"].includes(finding.severity) && !finding.approval);
  return {
    decision: blockers.length ? "Blocked" : "Passed",
    auditedAt: new Date(auditedAt).toISOString(),
    packageDigest,
    sourceDigest: recordMatches ? expectedSourceDigest : null,
    observedEvidence: [...verifiedEvidence].filter(([, digest]) => digest).map(([ref, sha256]) => ({ ref, sha256 })),
    files,
    findings,
    blockers: blockers.map((finding) => finding.id),
    scope: "Staged package checks and reviewer-supplied, digest-bound source and player evidence"
  };
}
