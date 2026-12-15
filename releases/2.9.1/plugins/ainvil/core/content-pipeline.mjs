// REQ-AINVIL21-CONTENT-001: source-bound content production, independent of a particular game/GDD.
import { readFile, realpath, mkdir, stat } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createHash } from "node:crypto";
import { semanticWorkspace, withSemanticWorkspaceLock } from "./semantic-lifecycle.mjs";
import { boundedExecutionCall, executionFingerprint } from "./execution-contract.mjs";
import { writeArtifact, writeImmutableArtifact } from "./artifact-io.mjs";
import { readSealedRasterForMeasurement } from "./visual-review.mjs";

const kinds = new Set(["Texture2D", "Sprite", "AudioClip", "Material", "Prefab", "AnimationClip"]);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const inside = (root, file) => { const rel = path.relative(root, file); return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel); };
const safeId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id);
const safeAsset = (file) => typeof file === "string" && /^Assets\/.+/.test(file) && !file.includes("\\") && !file.includes(":") && !file.split("/").some((p) => ["", ".", ".."].includes(p));
const positive = (n, max = 100000) => Number.isFinite(n) && n > 0 && n <= max;
const runFile = promisify(execFile);
const rasterInspector = fileURLToPath(new URL("../scripts/prepare-sprite-raster.py", import.meta.url));
const roiInspector = fileURLToPath(new URL("../scripts/measure-content-roi.py", import.meta.url));

async function readReportedTimeline({ projectRoot, workspaceRoot, timelineRef }) {
  if (!timelineRef) return null;
  if (typeof timelineRef !== "string" || !/^validation\/evidence\/[A-Za-z0-9_.-]+\.json$/.test(timelineRef))
    throw new Error("Timeline must be an explicit workspace evidence JSON file.");
  const workspace = await semanticWorkspace({ projectRoot, workspaceRoot });
  const root = await realpath(workspace.workspaceRoot), file = await realpath(path.join(root, timelineRef));
  if (!inside(root, file) || (await stat(file)).size > 128 * 1024) throw new Error("Timeline exceeds workspace or size boundary.");
  const bytes = await readFile(file);
  const data = JSON.parse(bytes);
  if (data.projectId !== workspace.projectId || data.workspaceInstanceId !== workspace.workspaceInstanceId
    || !safeId(data.runId) || !/^[a-f0-9]{64}$/.test(data.sourceVersion || "")
    || !Array.isArray(data.samples) || !data.samples.length || data.samples.length > 20
    || new Set(data.samples.map(row => row?.frameHash)).size !== data.samples.length
    || data.samples.some(row => !/^[a-f0-9]{64}$/.test(row?.frameHash || "") || !Number.isInteger(row.tick) || row.tick < 0
      || !Number.isFinite(row.timeMs) || row.timeMs < 0 || row.timeMs > 86400000))
    throw new Error("Timeline samples lack valid project, source, clock or frame identifiers.");
  return { ...data, sha256: sha(bytes) };
}

const validRoi = region => Array.isArray(region) && region.length === 4 && region.every(n => Number.isInteger(n) && n >= 0 && n <= 8192)
  && region[2] * region[3] > 0 && region[2] * region[3] <= 250000;

export async function measureContentRoleFrames({ projectRoot, workspaceRoot, region, palette, tolerance = 0, baseline, candidate,
  timelineRef, expectedFootprint, shapeComparison = false } = {}) {
  if (!validRoi(region) || !Array.isArray(palette) || !palette.length || palette.length > 6 || palette.some(color => !Array.isArray(color)
      || color.length !== 3 || color.some(n => !Number.isInteger(n) || n < 0 || n > 255))
    || !Number.isInteger(tolerance) || tolerance < 0 || tolerance > 16)
    throw new Error("Supply a bounded ROI and 1–6 RGB matches.");
  if (typeof shapeComparison !== "boolean") throw new Error("shapeComparison must be boolean.");
  if (expectedFootprint !== undefined && (!expectedFootprint || !Number.isInteger(expectedFootprint.minWidth)
    || !positive(expectedFootprint.minWidth, 8192) || !positive(expectedFootprint.maxDensity, 1)))
    throw new Error("A footprint needs a positive minimum width and maximum palette density.");
  const tracks = [baseline, candidate];
  if (tracks.some(track => typeof track?.stateKey !== "string" || !track.stateKey || track.stateKey.length > 200
    || !Array.isArray(track.frames) || !track.frames.length || track.frames.length > 10
    || track.frames.some(frame => !frame || frame.region !== undefined && !validRoi(frame.region))))
    throw new Error("Declare state keys and 1–10 sealed frames per comparison lane.");
  const timeline = await readReportedTimeline({ projectRoot, workspaceRoot, timelineRef });
  const frames = await Promise.all(tracks.flatMap(track => track.frames.map(async frame => {
    const sealed = await readSealedRasterForMeasurement({ projectRoot, workspaceRoot, requestId: frame.requestId, frameId: frame.frameId });
    const sample = sealed.provenance === "SealedImageOnly" && timeline?.sourceVersion === sealed.sourceVersion
      ? timeline?.samples.find(item => item.frameHash === sealed.frameHash) : null;
    return { ...sealed, region: frame.region ?? region, ...(sample ? {
      timestamp: sample.timeMs / 1000, sessionId: timeline.runId, timingBasis: "DeclaredPlayerClock", reportedTick: sample.tick, timelineSha256: timeline.sha256
    } : {}) };
  })));
  const { stdout } = await runFile(process.platform === "win32" ? "python" : "python3",
    [roiInspector, JSON.stringify({ regions: frames.map(frame => frame.region), palette, tolerance, shapeComparison }), ...frames.flatMap(frame => [frame.file, frame.frameHash])],
    { timeout: 10000, maxBuffer: 128 * 1024, windowsHide: true });
  const measures = JSON.parse(stdout);
  const footprint = measurement => {
    if (measurement.presence !== "PaletteMatch" || !expectedFootprint) return measurement;
    const [width, height] = measurement.screenSizePx;
    const paletteDensity = measurement.pixels / (width * height);
    const result = width >= expectedFootprint.minWidth && paletteDensity <= expectedFootprint.maxDensity ? "Matched" : "Rejected";
    return { ...measurement, paletteDensity, footprint: result };
  };
  const present = frame => frame.presence === "PaletteMatch" && frame.footprint !== "Rejected";
  let offset = 0;
  const results = tracks.map(track => {
    const samples = frames.slice(offset, offset + track.frames.length).map(({ file, ...frame }, index) => ({
      ...frame, ...footprint(measures[offset + index])
    }));
    offset += track.frames.length;
    const comparableClock = samples.every((frame, index) => Number.isFinite(frame.timestamp)
      && frame.sessionId && frame.sessionId === samples[0].sessionId && frame.timingBasis === samples[0].timingBasis
      && (index === 0 || frame.timestamp > samples[index - 1].timestamp));
    let visibility = null;
    const first = samples.findIndex(present);
    if (comparableClock && first >= 0) {
      const last = samples.findIndex((frame, index) => index > first && !present(frame));
      const latestPresent = last >= 0 ? last - 1 : samples.length - 1;
      const lowerBound = (samples[latestPresent].timestamp - samples[first].timestamp) * 1000;
      visibility = { firstObserved: samples[first].timestamp, lastObserved: samples[latestPresent].timestamp,
        nextObservedAbsent: last >= 0 && samples[last].presence === "NoPaletteMatch" ? samples[last].timestamp : null,
        nextRejectedByFootprint: last >= 0 && samples[last].footprint === "Rejected" ? samples[last].timestamp : null,
        visibleSampleSpanMs: lowerBound, continuity: "NotMeasuredBetweenSamples" };
    }
    return { stateKey: track.stateKey, samples, visibility,
      timingAssurance: comparableClock ? samples[0].timingBasis === "DeclaredPlayerClock" ? "DeclaredPlayerClockSamples" : "SceneClockSamples" : "Unavailable" };
  });
  const allSizes = new Set(frames.map(frame => frame.frameSize.join("x")));
  const comparableGeometry = baseline.stateKey === candidate.stateKey && allSizes.size === 1;
  const compareShape = (before, after) => {
    if (!before?.shape || !after?.shape || before.touchesRoiEdge || after.touchesRoiEdge ||
      !present(before) || !present(after)) return null;
    const union = before.shape.grid.filter((cell, index) => cell || after.shape.grid[index]).length;
    return union ? before.shape.grid.filter((cell, index) => cell && after.shape.grid[index]).length / union : null;
  };
  const silhouette = shapeComparison ? {
    metric: "Normalized8x8PaletteMaskIntersectionOverUnion",
    adjacent: results.map(({ samples }) => samples.slice(1).map((sample, index) => compareShape(samples[index], sample))),
    matchedByDeclaredFrameOrder: comparableGeometry && results[0].samples.length === results[1].samples.length
      ? results[0].samples.map((sample, index) => compareShape(sample, results[1].samples[index])) : null,
    interpretation: "A shape difference is a review cue. Clipped or missing palette masks do not yield scores. Non-palette contours and small features may be missed."
  } : null;
  return { measurement: "AutomaticPaletteROI", baseline: results[0], candidate: results[1], region,
    comparableGeometry, ...(silhouette ? { silhouette } : {}),
    stateAssurance: "CallerDeclared", stateComparability: "NotEstablished", semanticIdentification: "Unverified", humanPerceptionVerified: false,
    limitations: ["Palette collisions and occlusion cannot be resolved by colour alone. ROI-edge contact flags possible clipping.",
      "Sealed PNGs bind bytes. Matching declared state names does not establish identical game state or input timing.",
      "Reported clocks and per-frame regions are advisory evidence. They cannot promote a render receipt or gameplay validation."] };
}

export const contentSupport = Object.freeze({ family: "SpriteAnimation2D", sourceImages: ["PNG"], existingReferences: [...kinds], generated: ["Sprite slices", "AnimationClip", "AnimatorController", "SpriteRenderer prefab"], unsupported: ["Procedural character art", "Tilemap generation", "VFX Graph generation", "Audio synthesis", "3D rig generation"], imageGenerationRequired: false });

export function contentRoleErrors(role) {
  if (role === undefined) return [];
  if (!role || typeof role !== "object" || Array.isArray(role)
    || ["gameplayFunction", "playerDecision", "signal", "comparisonState", "invariant"].some(key =>
      typeof role[key] !== "string" || !role[key].trim() || role[key].length > 500)
    || !Array.isArray(role.screenSizePx) || role.screenSizePx.length !== 2
    || role.screenSizePx.some(value => !Number.isInteger(value) || value < 1 || value > 8192))
    return ["A content role needs the action, information, matched comparison state, protected invariant, and target screen size in pixels."];
  return [];
}

export function contentRoleReview(role) {
  if (!role) return null;
  return { role, roleHash: executionFingerprint(role), status: "AwaitingMatchedPlay",
    technicalCheck: "Check dimensions, transparency, grid and actual Unity import.",
    gameCheck: "At the declared screen size, capture the same state before the decision for baseline and candidate. Test the protected invariant using the same actions.",
    humanPerceptionVerified: false };
}

function compareFeedbackTiming({ baseline, candidate, cues } = {}) {
  const channels = ["animation", "vfx", "audio", "camera", "ui"];
  const stages = ["input", "consumption", "application", "recovery"];
  const validTimes = events => events && typeof events === "object" && !Array.isArray(events) &&
    Object.entries(events).every(([name, time]) => [...channels, ...stages].includes(name) &&
      Number.isFinite(time) && time >= 0 && time <= 86400000);
  if (!Array.isArray(cues) || !cues.length || cues.length > channels.length ||
    new Set(cues.map(rule => rule?.channel)).size !== cues.length || cues.some(rule =>
      !channels.includes(rule?.channel) || !stages.includes(rule.anchor) ||
      !Number.isFinite(rule.earliestMs) || !Number.isFinite(rule.latestMs) ||
      rule.earliestMs < -10000 || rule.latestMs > 10000 || rule.earliestMs > rule.latestMs) ||
    [baseline, candidate].some(track => !safeId(track?.attemptId) || !safeId(track.clock) || !validTimes(track.events)))
    throw new Error("Feedback requires paired attempt clocks and bounded, anchor-relative cue timing windows.");
  const analyze = ({ attemptId, clock, events }) => {
    const transitions = stages.slice(1).map((stage, index) => {
      const from = stages[index];
      const durationMs = Number.isFinite(events[from]) && Number.isFinite(events[stage]) ? events[stage] - events[from] : null;
      return { from, to: stage, durationMs, status: durationMs === null ? "Unobserved" : durationMs < 0 ? "Reversed" : "Measured" };
    });
    const timing = cues.map(({ channel, anchor, earliestMs, latestMs }) => {
      const offsetMs = Number.isFinite(events[channel]) && Number.isFinite(events[anchor]) ? events[channel] - events[anchor] : null;
      return { channel, anchor, offsetMs, status: offsetMs === null ? "Unobserved"
        : offsetMs < earliestMs ? "Early" : offsetMs > latestMs ? "Late" : "InWindow" };
    });
    return { attemptId, clock, transitions, timing };
  };
  return { baseline: analyze(baseline), candidate: analyze(candidate), assurance: "CallerSuppliedAttemptClock",
    humanPerceptionVerified: false,
    limitations: ["Only relative timing within an attempt is measured. Missing events identify observation gaps, not absent game feedback.",
      "Timing windows are authored acceptance conditions. Cue readability, comfort and impact require play evaluation."],
    nextTask: { problemType: "feedback-timing", productionStage: "validation", observedCapabilities: ["timing-samples"] } };
}

export function compareContentRoleEvidence({ role, baseline, candidate, thresholds, protectedInvariant = "Unverified", feedbackTiming } = {}) {
  if (!role || contentRoleErrors(role).length) throw new Error("A valid content role is required.");
  if (!positive(thresholds?.contrast, 21) || thresholds.contrast < 1
    || !positive(thresholds?.durationMs, 10000) || !["Passed", "Failed", "Unverified"].includes(protectedInvariant))
    throw new Error("Declare contrast and duration thresholds and classify the invariant witness.");
  for (const witness of [baseline, candidate]) {
    if (typeof witness?.stateKey !== "string" || !witness.stateKey || witness.stateKey.length > 200
      || !/^[a-f0-9]{64}$/.test(witness.frameHash || "") || !Array.isArray(witness.frameSize)
      || witness.frameSize.length !== 2 || witness.frameSize.some(value => !Number.isInteger(value) || !positive(value, 8192))
      || typeof witness.present !== "boolean")
      throw new Error("Each observation needs state, frame digest, resolution and signal presence.");
    if (witness.present && (!Number.isFinite(witness.contrast) || witness.contrast < 1 || witness.contrast > 21
      || !positive(witness.durationMs, 10000) || typeof witness.clipped !== "boolean"
      || !Array.isArray(witness.screenSizePx) || witness.screenSizePx.length !== 2
      || witness.screenSizePx.some((value, index) => !Number.isInteger(value) || !positive(value, witness.frameSize[index]))))
      throw new Error("A present signal needs measured dimensions, contrast, duration and clipping.");
  }
  const comparable = baseline.stateKey === candidate.stateKey && baseline.frameSize.every((value, i) => value === candidate.frameSize[i]);
  const checks = witness => ({
    present: witness.present,
    contrast: witness.present && witness.contrast >= thresholds.contrast,
    duration: witness.present && witness.durationMs >= thresholds.durationMs,
    size: witness.present && role.screenSizePx.every((value, i) => witness.screenSizePx[i] >= value),
    inFrame: witness.present && !witness.clipped
  });
  const before = checks(baseline), after = checks(candidate);
  const passes = result => Object.values(result).every(Boolean);
  const status = !comparable ? "Incomparable" : protectedInvariant === "Failed" ? "InvariantFailed"
    : !passes(after) ? "BelowThreshold" : protectedInvariant === "Unverified" ? "AwaitingInvariant"
    : passes(before) ? "BothMeetThresholds" : "CandidateMeetsThresholds";
  const timing = feedbackTiming === undefined ? null : compareFeedbackTiming(feedbackTiming);
  return { status, roleHash: executionFingerprint(role), inputHash: executionFingerprint({ role, baseline, candidate, thresholds, protectedInvariant,
    ...(timing ? { feedbackTiming } : {}) }),
    checks: { baseline: before, candidate: after }, frameHashes: [baseline.frameHash, candidate.frameHash],
    ...(timing ? { feedbackTiming: { ...timing, comparison: comparable ? "CallerDeclaredMatchingState" : "Incomparable" } } : {}),
    assertionScope: "Caller-supplied frame and invariant measurements. Review measurement provenance independently.",
    humanPerceptionVerified: false };
}

export function validateContentSpec(spec) {
  const errors = [];
  errors.push(...contentRoleErrors(spec?.role));
  if (spec?.schemaVersion !== "1.0.0" || !safeId(spec?.contentId)) errors.push("Content needs version 1.0.0 and a safe contentId");
  for (const [field, prefix] of [["requirementIds", "REQ"], ["acceptanceIds", "AC"]]) if (!Array.isArray(spec?.[field]) || !spec[field].length || spec[field].some((id) => typeof id !== "string" || !new RegExp(`^${prefix}-[A-Za-z0-9-]+$`).test(id))) errors.push(`Content needs ${field}`);
  if (!["AssetReferences", "SpriteAnimation2D"].includes(spec?.family)) errors.push("Unsupported content family; declare an explicit adapter instead of assuming generation support");
  if (!Array.isArray(spec?.assets) || !spec.assets.length || spec.assets.length > 128) return [...errors, "Supply 1–128 declared source assets"];
  const ids = new Set(), paths = new Set();
  for (const asset of spec.assets) {
    if (!safeId(asset?.id) || ids.has(asset.id?.toLowerCase())) errors.push("Asset IDs must be unique safe IDs"); ids.add(asset?.id?.toLowerCase());
    if (!kinds.has(asset?.kind) || !safeAsset(asset?.assetPath) || paths.has(asset.assetPath?.toLowerCase())) errors.push("Assets need supported kinds and unique contained Assets paths"); paths.add(asset?.assetPath?.toLowerCase());
    if (asset?.guid !== undefined && !/^[a-f0-9]{32}$/i.test(asset.guid)) errors.push(`Invalid asset GUID: ${asset?.id}`);
    if (!["Artist", "External", "Generated"].includes(asset?.source?.kind) || typeof asset?.source?.uri !== "string" || !asset.source.uri.trim()) errors.push(`Asset source provenance is required: ${asset?.id}`);
    if (!["Confirmed", "Unknown", "Restricted"].includes(asset?.source?.license?.status) || typeof asset.source.license.id !== "string" || !asset.source.license.id.trim()) errors.push(`Explicit license declaration is required: ${asset?.id}`);
  }
  const exactIds = new Set(spec.assets.map((asset) => asset?.id));
  if (spec.artDirection !== undefined) {
    const art = spec.artDirection;
    if (!art || typeof art !== "object" || Array.isArray(art) ||
      !["style", "camera", "silhouette", "detail", "outline", "lighting", "material",
        "animation", "ui", "shapeAndProportion"].every((key) => typeof art[key] === "string" && art[key].trim()) ||
      !Array.isArray(art.palette) || !art.palette.length || art.palette.some((color) => !/^#[a-f0-9]{6}$/i.test(color)) ||
      !Array.isArray(art.referenceAssetIds) || !art.referenceAssetIds.length || art.referenceAssetIds.some((id) => !exactIds.has(id)) ||
      !positive(art.worldScale) || !positive(art.pixelsPerUnit, 10000) || !art.resolution ||
      !["width", "height"].every((key) => Number.isSafeInteger(art.resolution[key]) && positive(art.resolution[key], 8192))) {
      errors.push("Art direction needs approved declared references, palette, visual rules, resolution, scale and PPU");
    }
    if (spec.family === "SpriteAnimation2D" && art && art.pixelsPerUnit !== spec.spriteSheet?.pixelsPerUnit)
      errors.push("Sprite sheet PPU must agree with project art direction");
  }
  for (const asset of spec.assets) {
    const production = asset?.production;
    if (production === undefined) continue;
    if (!production || !["purpose", "visualCriteria"].every((key) => typeof production[key] === "string" && production[key].trim()) ||
      !Array.isArray(production.references) || production.references.some((id) => id === asset.id || !exactIds.has(id)) ||
      (production.derivedFrom !== undefined && (production.derivedFrom === asset.id || !exactIds.has(production.derivedFrom) ||
        !Array.isArray(production.postProcessing) || !production.postProcessing.length ||
        production.postProcessing.some((step) => typeof step !== "string" || !step.trim()))) ||
      (asset.source?.kind === "Generated" && !["model", "conditions"].every((key) =>
        typeof production.generation?.[key] === "string" && production.generation[key].trim()))) {
      errors.push(`Asset production needs purpose, criteria, references and reproducible provenance: ${asset?.id}`);
    }
  }
  const parents = new Map(spec.assets.filter((asset) => asset?.production?.derivedFrom)
    .map((asset) => [asset.id, asset.production.derivedFrom]));
  for (const start of parents.keys()) {
    const lineage = new Set();
    for (let id = start; parents.has(id); id = parents.get(id)) {
      if (lineage.has(id)) { errors.push(`Asset derivation cycle: ${start}`); break; }
      lineage.add(id);
    }
  }
  if (spec.family === "SpriteAnimation2D") {
    const sheet = spec.spriteSheet, texture = spec.assets.find((a) => a.id === sheet?.assetId);
    if (!texture || texture.kind !== "Texture2D" || !/\.png$/i.test(texture.assetPath)) errors.push("SpriteAnimation2D requires a declared PNG Texture2D source");
    if (!Number.isSafeInteger(sheet?.width) || !Number.isSafeInteger(sheet?.height) || !positive(sheet.width, 8192) || !positive(sheet.height, 8192)) errors.push("Sheet dimensions must be positive integers <=8192");
    if (!positive(sheet?.pixelsPerUnit, 10000) || !["Point", "Bilinear", "Trilinear"].includes(sheet?.filterMode)) errors.push("Explicit PPU and filter mode are required");
    if (!sheet?.pivot || !["x", "y"].every((k) => Number.isFinite(sheet.pivot[k]) && sheet.pivot[k] >= 0 && sheet.pivot[k] <= 1)) errors.push("Normalized pivot is required");
    if (sheet?.palette?.maxColors !== undefined && (!Number.isSafeInteger(sheet.palette.maxColors) || sheet.palette.maxColors < 1 || sheet.palette.maxColors > 16777216)) errors.push("Invalid palette maxColors");
    if (sheet?.alpha !== undefined && (!sheet.alpha || typeof sheet.alpha !== "object" || Array.isArray(sheet.alpha) ||
      !Object.keys(sheet.alpha).length || Object.entries(sheet.alpha).some(([key, value]) =>
        !["requireTransparent", "requireBinary"].includes(key) || typeof value !== "boolean"))) {
      errors.push("Sprite alpha policy must declare boolean requireTransparent or requireBinary checks");
    }
    const frameIds = new Set();
    if (!Array.isArray(sheet?.frames) || !sheet.frames.length || sheet.frames.length > 4096) errors.push("Supply 1–4096 sprite frames");
    for (const frame of sheet?.frames || []) {
      if (!safeId(frame?.id) || [...frameIds].some(id => id?.toLowerCase() === frame?.id?.toLowerCase())) errors.push("Sprite frames require unique IDs"); frameIds.add(frame?.id);
      const r = frame?.rect;
      if (!r || !["x", "y", "width", "height"].every((k) => Number.isSafeInteger(r[k])) || r.x < 0 || r.y < 0 || r.width < 1 || r.height < 1 || r.x + r.width > sheet.width || r.y + r.height > sheet.height) errors.push(`Frame rectangle is outside the sheet: ${frame?.id}`);
    }
    const animationIds = new Set();
    if (!Array.isArray(spec.animations) || !spec.animations.length || spec.animations.length > 128) errors.push("Supply 1–128 animations");
    for (const animation of spec.animations || []) {
      if (!safeId(animation?.id) || [...animationIds].some(id => id?.toLowerCase() === animation?.id?.toLowerCase())) errors.push("Animation IDs must be unique"); animationIds.add(animation?.id);
      if (!positive(animation?.fps, 240) || typeof animation.loop !== "boolean" || !Array.isArray(animation.frames) || !animation.frames.length || animation.frames.length > 4096 || animation.frames.some((id) => !frameIds.has(id))) errors.push(`Invalid animation frames/fps/loop: ${animation?.id}`);
    }
    if (!safeId(spec.prefab?.defaultAnimationId) || !animationIds.has(spec.prefab?.defaultAnimationId)) errors.push("Prefab must name one declared defaultAnimationId");
    if (!errors.length && spec.assets.some(a => outputsFor(spec).some(p => p.toLowerCase() === a.assetPath.toLowerCase()))) errors.push("Source references cannot overlap managed generated outputs");
  }
  return errors;
}

async function destination(root, relative) {
  if (!safeAsset(relative)) throw new Error("Asset path must remain inside Assets");
  const file = path.resolve(root, relative); let physical;
  try { physical = await realpath(file); } catch (e) { if (e.code !== "ENOENT") throw e; physical = path.join(await physicalParent(path.dirname(file)), path.basename(file)); }
  if (!inside(root, physical) || !inside(await realpath(path.join(root, "Assets")), physical)) throw new Error("Asset path/symlink escapes selected Assets");
  return file;
}
async function physicalParent(file) { try { return await realpath(file); } catch (e) { if (e.code !== "ENOENT") throw e; return path.join(await physicalParent(path.dirname(file)), path.basename(file)); } }
async function fileState(root, relative) {
  const file = await destination(root, relative); let bytes;
  try { bytes = await readFile(file); } catch (e) { if (e.code === "ENOENT") return { assetPath: relative, exists: false, sha256: null, metaSha256: null, bytes: null }; throw e; }
  let metaSha256 = null; try { const metaPath = await realpath(`${file}.meta`); if (!inside(root, metaPath)) throw new Error("Asset metadata escapes project"); metaSha256 = sha(await readFile(metaPath)); } catch (e) { if (e.code !== "ENOENT") throw e; }
  const state = { assetPath: relative, exists: true, sha256: sha(bytes), metaSha256, bytes: bytes.length };
  if (/\.png$/i.test(relative) && bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) state.dimensions = { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  return state;
}
function outputsFor(spec) {
  if (spec.family !== "SpriteAnimation2D") return [];
  const root = `Assets/AInvilGenerated/Content/${spec.contentId}`;
  return [...spec.animations.map((a) => `${root}/${a.id}.anim`), `${root}/Animation.controller`, `${root}/${spec.contentId}.prefab`];
}
async function reportFile(c, name) {
  const root = await realpath(c.workspaceRoot), file = path.join(root, "reports/content", name), physical = path.join(await physicalParent(path.dirname(file)), path.basename(file));
  if (!inside(root, physical)) throw new Error("Content report escapes workspace"); await mkdir(path.dirname(file), { recursive: true }); return file;
}

async function readSpriteJob(c, jobId) {
  const file = await reportFile(c, `sprite-job-${jobId}.json`);
  const physical = await realpath(file);
  if (physical !== file) throw new Error("Sprite job path does not match its workspace entry.");
  const job = JSON.parse(await readFile(physical, "utf8"));
  if (job.projectId !== c.projectId || job.workspaceInstanceId !== c.workspaceInstanceId || job.jobId !== jobId)
    throw new Error("Sprite job belongs to a different project or workspace.");
  return job;
}

// Only the application embedding AInvil can register a provider. Public requests contain no provider executable or credentials.
export const runSpriteJob = (options, registry) => withSemanticWorkspaceLock(options, async () => {
  const c = await semanticWorkspace(options), { jobId, provider, operation = "status" } = options;
  if (!safeId(jobId) || !["start", "status", "recover"].includes(operation)) throw new Error("Supply a sprite job ID and valid operation.");
  const file = await reportFile(c, `sprite-job-${jobId}.json`);
  let job;
  try { job = await readSpriteJob(c, jobId); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  if (operation === "status") return job ?? { jobId, status: "NotFound" };
  const save = async () => { await writeArtifact(file, JSON.stringify(job, null, 2) + "\n"); return job; };
  if (operation === "start") {
    const { brief, width, height, parentJobId = null } = options;
    if (!safeId(provider) || typeof brief !== "string" || !brief.trim() || brief.length > 4000
      || ![width, height].every(value => Number.isInteger(value) && value > 0 && value <= 2048)
      || parentJobId !== null && (!safeId(parentJobId) || parentJobId === jobId)) throw new Error("Supply a bounded 2D sprite brief.");
    const request = { brief: brief.trim(), width, height, parentJobId };
    if (job) {
      const { parentCandidates, ...originalRequest } = job.request;
      if (job.provider !== provider || executionFingerprint(originalRequest) !== executionFingerprint(request))
        throw new Error("Sprite job ID is already bound to a different request.");
      return job;
    }
    if (parentJobId) {
      const parent = await readSpriteJob(c, parentJobId);
      if (parent.status !== "Completed")
        throw new Error("An iteration must refer to a completed sprite job in this workspace.");
      request.parentCandidates = parent.candidates.map(({ assetPath, sha256 }) => ({ assetPath, sha256 }));
      for (const candidate of request.parentCandidates)
        if ((await fileState(c.projectRoot, candidate.assetPath)).sha256 !== candidate.sha256) throw new Error("Parent sprite candidates changed.");
    }
    if (options.executeGeneration !== true || !registry)
      return { jobId, provider, status: registry ? "AwaitingGenerationApproval" : "ProviderUnavailable", applied: false };
    job = { jobId, projectId: c.projectId, workspaceInstanceId: c.workspaceInstanceId, provider, request,
      providerRequestId: executionFingerprint({ projectId: c.projectId, workspaceInstanceId: c.workspaceInstanceId, jobId, provider, request }),
      providerJobId: null, usage: "Unknown", status: "DispatchUnknown", candidates: [] };
  } else {
    if (!job || job.status === "Completed" || job.status === "Failed") return job ?? { jobId, status: "NotFound" };
    if (!registry) return { ...job, recoveryStatus: "ProviderUnavailable" };
  }
  const adapter = registry.get(job.provider), { spriteJobs } = adapter.capabilities();
  if (!spriteJobs || !["Host", "Local", "External"].includes(spriteJobs.kind))
    throw new Error("Provider has no registered sprite job capability.");
  // Live host/external generation needs an explicit trusted integration and cost enforcement outside this local adapter.
  if (operation === "start" && spriteJobs.kind !== "Local") return { jobId, provider, kind: spriteJobs.kind, status: "ProviderExecutionUnavailable" };
  job.kind = spriteJobs.kind;
  if (operation === "start") await save();
  try {
    const method = operation === "start" ? "startSpriteJob" : "recoverSpriteJob";
    const response = await boundedExecutionCall((signal) => adapter[method]({ projectRoot: c.projectRoot, ...job.request,
      requestId: job.providerRequestId, providerJobId: job.providerJobId, signal }), Date.now() + 10000);
    if (!["Running", "Completed", "Failed"].includes(response?.status) || response.requestId !== job.providerRequestId
      || typeof response.providerJobId !== "string" || !response.providerJobId || job.providerJobId && response.providerJobId !== job.providerJobId)
      throw new Error("Sprite job response identity/status mismatch.");
    job.providerJobId = response.providerJobId;
    if (response.status === "Completed") {
      if (!Array.isArray(response.candidates) || !response.candidates.length || response.candidates.length > 3)
        throw new Error("Supply 1–3 sprite job outputs.");
      job.candidates = await Promise.all(response.candidates.map(async candidate => {
        if (!safeId(candidate.id) || !safeAsset(candidate.assetPath) || !/\.png$/i.test(candidate.assetPath)
          || candidate.source?.license?.status !== "Confirmed" || !candidate.source.license.id || !candidate.source.uri)
          throw new Error("Sprite job output needs a contained licensed PNG.");
        const state = await fileState(c.projectRoot, candidate.assetPath);
        if (state.dimensions?.width !== job.request.width || state.dimensions?.height !== job.request.height || state.sha256 !== candidate.sha256)
          throw new Error("Sprite job output dimensions/hash mismatch.");
        return { id: candidate.id, assetPath: candidate.assetPath, source: candidate.source, sha256: state.sha256 };
      }));
    }
    job.status = response.status;
    job.usage = response.usage ?? "Unknown";
    delete job.lastError;
  } catch (error) {
    job.lastError = String(error.message).slice(0, 500);
  }
  return save();
}, "content-generation");

export async function createContentPlan(options, selection = null) {
  const c = await semanticWorkspace(options), errors = validateContentSpec(options.spec); if (errors.length) throw new Error(errors.join("; "));
  const spec = structuredClone(options.spec), inputs = await Promise.all(spec.assets.map((asset) => fileState(c.projectRoot, asset.assetPath))), outputs = await Promise.all(outputsFor(spec).map((file) => fileState(c.projectRoot, file)));
  if (selection && executionFingerprint(inputs) !== executionFingerprint(selection.expectedInputs))
    throw new Error("Candidate inputs changed during selection; review again");
  const blockers = inputs.filter((f) => !f.exists).map((f) => ({ code: "MissingAsset", assetPath: f.assetPath }));
  for (const asset of spec.assets) if (asset.source.license.status !== "Confirmed") blockers.push({ code: "LicenseNotConfirmed", assetId: asset.id, status: asset.source.license.status });
  if (spec.family === "SpriteAnimation2D") {
    const source = inputs.find((i) => i.assetPath === spec.assets.find((a) => a.id === spec.spriteSheet.assetId).assetPath);
    if (source.exists && (!source.dimensions || source.dimensions.width !== spec.spriteSheet.width || source.dimensions.height !== spec.spriteSheet.height)) blockers.push({ code: "SheetDimensionsMismatch", assetPath: source.assetPath });
  }
  const plan = { schemaVersion: "1.0.0", contentId: spec.contentId, projectRoot: c.projectRoot, workspaceRoot: c.workspaceRoot, projectId: c.projectId, workspaceInstanceId: c.workspaceInstanceId,
    createdAt: new Date().toISOString(), spec, inputs, outputs, blockers, support: contentSupport, status: blockers.length ? "Blocked" : "ReadyForUnity", applied: false,
    ...(selection && { candidateSelection: selection.provenance }),
    limitations: ["Source/license declarations are supplied by the author; license suitability is not independently authenticated.", "Palette/import/type and actual generated-object checks require the selected Unity Editor.", "Technical asset conformance does not certify aesthetic or gameplay quality."] };
  const result = { ...plan, planHash: executionFingerprint(plan) };
  await writeArtifact(await reportFile(c, `${spec.contentId}-${result.planHash}.plan.json`), `${JSON.stringify(result, null, 2)}\n`); return result;
}

// A set compares already available PNGs for one logical sheet against the same import contract.
// The selection is a source-bound content plan, so placement still follows the existing Unity path.
export const reviewContentCandidates = (options) => withSemanticWorkspaceLock(options, async () => {
  const c = await semanticWorkspace(options), { spec, candidates, selection } = options;
  const errors = validateContentSpec(spec);
  if (errors.length || spec.family !== "SpriteAnimation2D") throw new Error(errors.join("; ") || "Candidate review needs a SpriteAnimation2D spec");
  if (!Array.isArray(candidates) || candidates.length < 1 || candidates.length > 8
    || candidates.some((candidate) => !safeId(candidate?.id) || !safeAsset(candidate.assetPath) || !/\.png$/i.test(candidate.assetPath))
    || new Set(candidates.map((candidate) => candidate.id.toLowerCase())).size !== candidates.length
    || new Set(candidates.map((candidate) => candidate.assetPath.toLowerCase())).size !== candidates.length) {
    throw new Error("Supply 1–8 PNG candidates with unique IDs and Assets paths");
  }
  const mediaReview = spec.spriteSheet, sheetId = mediaReview.assetId;
  const commonInputs = await Promise.all(spec.assets.filter((asset) => asset.id !== sheetId)
    .map(async (asset) => ({ ...await fileState(c.projectRoot, asset.assetPath), licenseStatus: asset.source.license.status })));
  const commonBlockers = commonInputs.flatMap((input) => [
    ...(!input.exists ? ["MissingReferenceAsset"] : []),
    ...(input.licenseStatus !== "Confirmed" ? ["ReferenceLicenseNotConfirmed"] : []),
  ]);
  const variants = [];
  for (const candidate of candidates) {
    const variant = structuredClone(spec), sheetAsset = variant.assets.find((asset) => asset.id === sheetId);
    if (candidate.guid !== undefined) sheetAsset.guid = candidate.guid;
    else if (sheetAsset.assetPath !== candidate.assetPath) delete sheetAsset.guid;
    sheetAsset.assetPath = candidate.assetPath;
    sheetAsset.source = candidate.source;
    if (candidate.production !== undefined) sheetAsset.production = candidate.production;
    const invalid = validateContentSpec(variant);
    if (invalid.length) throw new Error(`${candidate.id}: ${invalid.join("; ")}`);
    const review = { id: candidate.id, asset: sheetAsset, blockers: [...commonBlockers], inspection: null };
    const file = await destination(c.projectRoot, sheetAsset.assetPath);
    const info = await stat(file).catch((error) => { if (error.code !== "ENOENT") throw error; return null; });
    if (!info) review.blockers.push("MissingCandidate");
    else if (!info.isFile() || info.size > 64 * 1024 * 1024) review.blockers.push("CandidateNotBoundedPng");
    else {
      review.input = await fileState(c.projectRoot, sheetAsset.assetPath);
      const duplicate = variants.find((previous) => previous.input?.sha256 === review.input.sha256);
      if (duplicate) review.duplicateOf = duplicate.id;
      if (review.input.dimensions?.width !== mediaReview.width || review.input.dimensions?.height !== mediaReview.height) {
        review.blockers.push("SheetDimensionsMismatch");
      } else {
        try {
          const { stdout } = await runFile(process.platform === "win32" ? "python" : "python3", [rasterInspector, file],
            { timeout: 10000, maxBuffer: 65536, windowsHide: true });
          const { sourceSha256, source, pillowVersion } = JSON.parse(stdout);
          if (sourceSha256 !== review.input.sha256) throw new Error("PNG changed while inspecting it");
          review.inspection = { ...source, pillowVersion };
          if (!source.contentBounds) review.blockers.push("EmptySilhouette");
          if (mediaReview.alpha?.requireTransparent && source.alphaZero === 0) review.blockers.push("TransparentBackgroundRequired");
          if (mediaReview.alpha?.requireBinary && source.alphaPartial > 0) review.blockers.push("BinaryAlphaRequired");
          if (mediaReview.palette?.maxColors !== undefined) {
            if (source.paletteColorsRGBA == null) review.blockers.push("PaletteInspectionInconclusive");
            else if (source.paletteColorsRGBA > mediaReview.palette.maxColors) review.blockers.push("PaletteBudgetExceeded");
          }
        } catch (error) {
          review.blockers.push(error.code === "ENOENT" ? "RasterInspectorUnavailable" : "RasterInspectionFailed");
          review.inspectionError = error.code === "ENOENT" ? "Python and Pillow are required for candidate inspection" : "The bounded PNG inspection did not produce a source-matching report";
        }
      }
    }
    if (sheetAsset.source.license.status !== "Confirmed") review.blockers.push("LicenseNotConfirmed");
    if (candidate.generationJobId !== undefined) {
      if (!safeId(candidate.generationJobId)) throw new Error("Invalid candidate generation job ID.");
      const job = await readSpriteJob(c, candidate.generationJobId);
      const output = job.status === "Completed" && job.candidates.find((item) =>
        item.assetPath === sheetAsset.assetPath && item.sha256 === review.input?.sha256
        && executionFingerprint(item.source) === executionFingerprint(sheetAsset.source));
      if (!output) review.blockers.push("GenerationJobOutputMismatch");
      else review.generation = { jobId: job.jobId, provider: job.provider, providerJobId: job.providerJobId, parentJobId: job.request.parentJobId };
    }
    variants.push(review);
  }
  const comparison = { schemaVersion: "1.0.0", contentId: spec.contentId, projectId: c.projectId,
    workspaceInstanceId: c.workspaceInstanceId, specHash: executionFingerprint(spec), commonInputs, variants,
    ...(spec.role ? { gameplayReview: contentRoleReview(spec.role) } : {}),
    status: variants.some((variant) => !variant.blockers.length) ? "ReadyForSelection" : "Blocked",
    limitations: ["Palette, alpha, silhouette bounds and seam hints describe source pixels. Alignment, import, scene readability and animation quality need Unity and visual review."] };
  const comparisonHash = executionFingerprint(comparison);
  const result = { ...comparison, comparisonHash, runtimeVerified: false, qualityVerified: false };
  const canonicalJson = JSON.stringify(result, (_key, value) => value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value, 2);
  await writeImmutableArtifact(await reportFile(c, `${spec.contentId}-${comparisonHash}.candidates.json`), `${canonicalJson}\n`);
  if (selection === undefined) return result;
  if (selection?.expectedComparisonHash !== comparisonHash) throw new Error("Candidate comparison changed; review current candidates again");
  const chosen = variants.find((variant) => variant.id === selection.candidateId);
  if (!chosen || chosen.blockers.length || typeof selection.reason !== "string" || !selection.reason.trim() || selection.reason.length > 2000) {
    throw new Error("Select an eligible candidate and record a short reason");
  }
  const selectedSpec = structuredClone(spec);
  selectedSpec.assets = selectedSpec.assets.map((asset) => asset.id === sheetId ? chosen.asset : asset);
  const selectedInputs = [...commonInputs.map(({ licenseStatus, ...state }) => state), chosen.input];
  const plan = await createContentPlan({ ...options, spec: selectedSpec }, {
    expectedInputs: selectedSpec.assets.map((asset) => selectedInputs.find((input) => input.assetPath === asset.assetPath)),
    provenance: { candidateId: chosen.id, comparisonHash, sourceSha256: chosen.input.sha256, reason: selection.reason.trim(),
      ...(chosen.generation ? { generation: chosen.generation } : {}) },
  });
  return { ...result, status: "Selected", plan };
}, "content-production");
async function checkedPlan(options) {
  const c = await semanticWorkspace(options), { planHash, ...plan } = options.plan || {};
  if (!planHash || executionFingerprint(plan) !== planHash || plan.projectRoot !== c.projectRoot || plan.workspaceRoot !== c.workspaceRoot || plan.projectId !== c.projectId || plan.workspaceInstanceId !== c.workspaceInstanceId || validateContentSpec(plan.spec).length) throw new Error("Content plan identity/integrity mismatch");
  if (!Array.isArray(plan.inputs) || !Array.isArray(plan.outputs) || executionFingerprint(plan.inputs.map((f) => f.assetPath)) !== executionFingerprint(plan.spec.assets.map((a) => a.assetPath)) || executionFingerprint(plan.outputs.map((f) => f.assetPath)) !== executionFingerprint(outputsFor(plan.spec))) throw new Error("Content plan asset/output scope mismatch");
  if (!Array.isArray(plan.blockers) || (plan.spec.assets.some((a) => a.source.license.status !== "Confirmed") && !plan.blockers.some((b) => b.code === "LicenseNotConfirmed")) || (plan.inputs.some((i) => !i.exists) && !plan.blockers.some((b) => b.code === "MissingAsset"))) throw new Error("Content plan concealed source/license blockers");
  if (plan.spec.family === "SpriteAnimation2D") { const sheet = plan.spec.spriteSheet, source = plan.inputs.find((i) => i.assetPath === plan.spec.assets.find((a) => a.id === sheet.assetId).assetPath); if ((!source.dimensions || source.dimensions.width !== sheet.width || source.dimensions.height !== sheet.height) && !plan.blockers.some((b) => b.code === "SheetDimensionsMismatch" || b.code === "MissingAsset")) throw new Error("Content plan concealed dimension blocker"); }
  for (const item of [...plan.inputs, ...plan.outputs]) if (executionFingerprint(await fileState(c.projectRoot, item.assetPath)) !== executionFingerprint(item)) throw new Error(`Content source/import/output drifted: ${item.assetPath}; prepare a new plan`);
  return { c, plan: { ...plan, planHash } };
}
async function rpc(options, plan, operation) {
  const url = new URL(options.unityUrl || "http://127.0.0.1:17777/rpc");
  if (!["http:", "https:"].includes(url.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("Content pipeline requires a local Unity endpoint");
  const response = await (options.fetch || fetch)(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ method: "unity_content_pipeline", params: { operation, plan, allowOverwrite: options.allowOverwrite === true } }), signal: options.signal || AbortSignal.timeout(options.timeoutMs || 30000) });
  const body = await response.json(); if (!response.ok || body.error) throw new Error(body.error?.message || String(body.error || `Unity HTTP ${response.status}`));
  const result = body.result ?? body;
  if (result.ok !== true || result.planHash !== plan.planHash || result.projectRoot?.replaceAll("\\", "/").toLowerCase() !== plan.projectRoot.replaceAll("\\", "/").toLowerCase()) throw new Error("Content readback identity/plan mismatch");
  return result;
}
export async function inspectContentPlan(options) {
  const { c, plan } = await checkedPlan(options);
  const unity = options.inspectUnity === true ? await rpc(options, plan, "inspect") : null;
  const blockers = [...plan.blockers, ...(unity?.blockers || []).map((message) => ({ code: "UnityPreflight", message }))];
  return { schemaVersion: "1.0.0", contentId: plan.contentId, planHash: plan.planHash, status: blockers.length ? "Blocked" : unity ? "UnityInspected" : plan.status, blockers,
    unity, applied: false, runtimeVerified: false, qualityVerified: false };
}
export const applyContentPlan = (options) => withSemanticWorkspaceLock(options, async () => {
  const c = await semanticWorkspace(options);
  if (!options.plan || !safeId(options.plan.contentId) || typeof options.plan.planHash !== "string" || !/^[a-f0-9]{64}$/.test(options.plan.planHash) || options.expectedPlanHash !== options.plan.planHash) throw new Error("Content apply requires exact expectedPlanHash");
  const { planHash: hash, ...body } = options.plan;
  if (executionFingerprint(body) !== hash || body.projectRoot !== c.projectRoot || body.workspaceRoot !== c.workspaceRoot || body.projectId !== c.projectId || body.workspaceInstanceId !== c.workspaceInstanceId) throw new Error("Content plan identity/integrity mismatch");
  const receiptPath = await reportFile(c, `${options.plan.contentId}-${options.plan.planHash}.receipt.json`);
  let previous; try { previous = JSON.parse(await readFile(receiptPath, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (previous?.applicationStatus === "Unknown") throw new Error("Previous content application has unknown effects; inspect Unity and create a new source-bound plan after reconciliation");
  if (previous?.applicationStatus === "Applied") {
    if (previous.projectRoot !== c.projectRoot || previous.planHash !== options.plan.planHash || !Array.isArray(previous.afterFiles)) throw new Error("Content receipt identity mismatch");
    for (const state of previous.afterFiles) if (executionFingerprint(await fileState(c.projectRoot, state.assetPath)) !== executionFingerprint(state)) throw new Error("Applied content drifted; prepare a new plan");
    return { ...previous, reused: true };
  }
  const checked = await checkedPlan(options), plan = checked.plan;
  if (plan.blockers.length) throw new Error("Content plan has unresolved asset/license blockers");
  if (options.executeUnity !== true) return { schemaVersion: "1.0.0", status: "AwaitingUnity", applied: false, planHash: plan.planHash };
  if (plan.outputs.some((o) => o.exists) && options.allowOverwrite !== true) throw new Error("Existing generated outputs require explicit allowOverwrite and matching plan hashes");
  const receipt = { schemaVersion: "1.0.0", contentId: plan.contentId, planHash: plan.planHash, projectRoot: c.projectRoot, startedAt: new Date().toISOString(), applicationStatus: "Unknown", applied: false,
    ...(plan.candidateSelection && { candidateSelection: plan.candidateSelection }) };
  await writeArtifact(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
  try {
    receipt.unity = await rpc(options, plan, "apply"); receipt.afterFiles = await Promise.all([...plan.inputs, ...plan.outputs].map((f) => fileState(c.projectRoot, f.assetPath)));
    if (receipt.afterFiles.some((f) => !f.exists)) throw new Error("Unity apply did not create/read back every declared output");
    receipt.applicationStatus = "Applied"; receipt.applied = true; receipt.status = "UnityApplied"; receipt.runtimeVerified = false; receipt.qualityVerified = false;
  } catch (error) { receipt.error = error.message; receipt.status = "NeedsReconciliation"; }
  receipt.finishedAt = new Date().toISOString(); await writeArtifact(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`); return receipt;
}, "content-production");
