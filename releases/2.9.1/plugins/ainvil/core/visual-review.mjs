import { decodeContextState } from "./phase2-context.mjs";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { writeArtifact, writeImmutableArtifact } from "./artifact-io.mjs";
import { normalizeProjectPath } from "./validation-coverage.mjs";
import { evaluatePlaytestPredicate } from "./playtest-harness.mjs";
import { canonicalProject } from "./index-store.mjs";
import { semanticWorkspace } from "./semantic-lifecycle.mjs";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const operators = new Set(["equals", "notEquals", "gt", "gte", "lt", "lte", "changed", "deltaGte", "deltaEquals"]);
const primitive = (value) => value === null || ["string", "boolean"].includes(typeof value) || typeof value === "number" && Number.isFinite(value);

async function context(projectRoot, workspaceRoot, requestId = null) {
  ({ projectRoot, workspaceRoot } = await semanticWorkspace({ projectRoot, workspaceRoot }));
  if (requestId && !/^VR-[a-f0-9-]+$/.test(requestId)) throw new Error("Invalid visual request ID.");
  const directory = path.join(workspaceRoot, "playtests/visual", requestId || "");
  return { projectRoot, directory, privateFile: path.join(directory, "request.private.json"), observerFile: path.join(directory, "observer.json"), observationFile: path.join(directory, "observation.json") };
}

// The returned observer packet contains questions and sealed images, never acceptance values.
export async function createVisualReview({ projectRoot, workspaceRoot, frames, questions, criteria, sourceVersion = null, renderEvidence = null, frameKind = "UnverifiedImage" }) {
  if (!["ActualUnityRender", "OSCapture", "Mock", "ReferenceImage", "UnverifiedImage"].includes(frameKind)) throw new Error("Unsupported frame provenance category");
  if (sourceVersion !== null && (typeof sourceVersion !== "string" || !sourceVersion.trim())) throw new Error("Invalid visual source version.");
  if (!Array.isArray(frames) || !frames.length || frames.length > 30) throw new Error("Supply 1–30 frame files.");
  if (!Array.isArray(questions) || !questions.length || new Set(questions.map((q) => q.id)).size !== questions.length
    || questions.some((q) => typeof q.id !== "string" || !q.id.trim() || typeof q.prompt !== "string" || !q.prompt.trim() || Object.keys(q).some((key) => !["id", "prompt"].includes(key)))) throw new Error("Questions require unique IDs and neutral prompts only.");
  const ids = new Set(questions.map((q) => q.id));
  if (!Array.isArray(criteria) || !criteria.length || criteria.some((c) => !ids.has(c.observation) || !operators.has(c.operator)
    || c.operator !== "changed" && c.value === undefined)) throw new Error("Criteria must refer to requested observations.");
  const requestId = `VR-${randomUUID()}`, c = await context(projectRoot, workspaceRoot, requestId);
  projectRoot = c.projectRoot;
  const sealedFrames = [];
  for (let index = 0; index < frames.length; index++) {
    const frame = frames[index], file = typeof frame === "string" ? frame : frame.path;
    if (typeof file !== "string" || !/\.(png|jpe?g|webp)$/i.test(file)) throw new Error("Frames must be image file paths.");
    const bytes = await readFile(file);
    if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw new Error("Frame must contain 1–20MB.");
    const sha256 = hash(bytes), frameId = `frame-${index}`;
    const destination = path.join(c.directory, `${frameId}${path.extname(file).toLowerCase()}`);
    await writeArtifact(destination, bytes);
    sealedFrames.push({ frameId, sha256, path: destination, kind: frameKind, originAssurance: renderEvidence ? "ExecutionBoundCandidate" : "UnverifiedDeclaration" });
  }
  const observerPacket = { schemaVersion: "1.0.0", requestId, sourceVersion, createdAt: new Date().toISOString(), frames: sealedFrames,
    questions: questions.map((q) => ({ id: q.id, prompt: q.prompt })),
    instructions: "Describe only visible evidence. Provide values by question ID, mark unknowns, and cite frame IDs. Do not consult acceptance criteria or expected verdicts." };
  if (renderEvidence) observerPacket.renderEvidence = renderEvidence;
  const privateRequest = { schemaVersion: "1.0.0", requestId, projectRoot, sourceVersion, observerPacket, criteria,
    requestHash: hash(JSON.stringify({ observerPacket, criteria })),
    phase: "AwaitingObservation", observationHash: null, criteriaRevealedAt: null };
  await writeArtifact(c.privateFile, `${JSON.stringify(privateRequest, null, 2)}\n`);
  await writeArtifact(c.observerFile, `${JSON.stringify(observerPacket, null, 2)}\n`);
  return { requestId, observerPacket, observerFile: c.observerFile };
}

async function readRequest(projectRoot, workspaceRoot, requestId) {
  const c = await context(projectRoot, workspaceRoot, requestId);
  const request = JSON.parse(await readFile(c.privateFile, "utf8"));
  if (request.requestId !== requestId || normalizeProjectPath(await canonicalProject(request.projectRoot)) !== normalizeProjectPath(c.projectRoot)) throw new Error("Foreign or corrupt visual review request.");
  if (request.sourceVersion !== request.observerPacket.sourceVersion || request.requestHash !== hash(JSON.stringify({ observerPacket: request.observerPacket, criteria: request.criteria }))) throw new Error("Visual questions or criteria changed after request creation.");
  for (const frame of request.observerPacket.frames) if (hash(await readFile(frame.path)) !== frame.sha256) throw new Error("Sealed visual evidence changed.");
  return { ...c, request };
}

async function verifiedVisualFrame({ projectRoot, workspaceRoot, requestId, frameId }) {
  if (typeof requestId !== "string" || typeof frameId !== "string") throw new Error("Select a sealed review frame");
  const c = await context(projectRoot, workspaceRoot, requestId);
  const canonicalWorkspace = await realpath(workspaceRoot);
  const directory = await realpath(c.directory);
  const localPath = path.relative(canonicalWorkspace, directory);
  if (localPath !== path.join("playtests", "visual", requestId)) throw new Error("Visual review directory escapes workspace");
  const privateFile = await realpath(c.privateFile);
  if (path.dirname(privateFile) !== directory) throw new Error("Visual review record escapes its directory");
  const request = JSON.parse(await readFile(privateFile, "utf8"));
  if (request.requestId !== requestId || request.projectRoot !== c.projectRoot
    || request.requestHash !== hash(JSON.stringify({ observerPacket: request.observerPacket, criteria: request.criteria })))
    throw new Error("Foreign or corrupt visual review request");
  const frame = request.observerPacket.frames.find(value => value.frameId === frameId);
  if (!frame || !/^frame-[0-9]+$/.test(frameId)) throw new Error("Unknown sealed review frame");
  const file = await realpath(frame.path);
  if (path.relative(directory, file) !== frameId + ".png" || (await stat(file)).size > 1024 * 1024) throw new Error("Frame must be a contained PNG up to 1 MiB");
  const bytes = await readFile(file);
  if (hash(bytes) !== frame.sha256 || bytes.length < 24 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")
    throw new Error("Sealed PNG is not intact");
  return { frame, request, bytes, directory, dimensions: { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } };
}

export async function readSealedRasterForMeasurement(options) {
  const { frame, request, dimensions } = await verifiedVisualFrame(options);
  const timing = await readDiscoveryVisualFrame({ projectRoot: options.projectRoot, workspaceRoot: options.workspaceRoot,
    requestId: options.requestId, frameId: options.frameId });
  return { file: frame.path, frameId: frame.frameId, frameHash: frame.sha256, frameSize: [dimensions.width, dimensions.height],
    sourceVersion: request.sourceVersion, timestamp: timing.unityTime ?? null, sessionId: timing.sessionId,
    timingBasis: timing.captureTimeSource, provenance: timing.originAssurance };
}

export async function readVisualFrame(options) {
  const { frame, bytes, dimensions, directory } = await verifiedVisualFrame(options);
  const metadata = { requestId: options.requestId, frameId: options.frameId, sha256: frame.sha256, ...dimensions };
  if (options.discoveryToken !== undefined) {
    if (!receiptToken(options.discoveryToken)) throw new Error("Use the current Discovery observation token to read its PNG.");
    metadata.deliveryToken = randomUUID();
    const claim = { discoveryToken: options.discoveryToken, requestId: metadata.requestId, frameId: metadata.frameId, sha256: metadata.sha256 };
    await writeImmutableArtifact(path.join(directory, `delivery-${metadata.deliveryToken}.json`), JSON.stringify(claim));
  }
  return { ...metadata, pngBase64: bytes.toString("base64") };
}

const receiptToken = value => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);

export async function confirmDiscoveryFrameDelivery(options) {
  if (!receiptToken(options.deliveryToken) || !receiptToken(options.discoveryToken)) throw new Error("Host selection requires the visual-frame PNG delivery token.");
  const { frame, directory } = await verifiedVisualFrame(options);
  const name = `delivery-${options.deliveryToken}.json`;
  const receipt = await realpath(path.join(directory, name)).catch(() => null);
  if (!receipt || path.relative(directory, receipt) !== name || (await stat(receipt)).size > 1024)
    throw new Error("Discovery PNG delivery receipt is missing.");
  const claim = JSON.parse(await readFile(receipt, "utf8"));
  if (claim.discoveryToken !== options.discoveryToken || claim.requestId !== options.requestId || claim.frameId !== options.frameId
    || claim.sha256 !== options.sha256 || frame.sha256 !== options.sha256) throw new Error("Discovery PNG delivery receipt does not match this turn.");
}

// Discovery refers to the same PNG that the normal visual-frame MCP action emits.
export async function readDiscoveryVisualFrame(options) {
  const { frame, request, dimensions } = await verifiedVisualFrame(options);
  const sha256 = frame.sha256;
  const common = { requestId: options.requestId, frameId: options.frameId, sha256, ...dimensions, sourceVersion: request.sourceVersion,
    sealedAt: request.observerPacket.createdAt, kind: frame.kind };
  // Automatic Discovery capture passes this only from its workspace episode record.
  if (options.nativeCapture) {
    const { identity, ownership, expected, render, sessionId, captureFinishedAt } = options.nativeCapture;
    const c = await semanticWorkspace(options);
    if (identity.projectId !== c.projectId || identity.workspaceInstanceId !== c.workspaceInstanceId
      || normalizeProjectPath(identity.projectPath) !== normalizeProjectPath(c.projectRoot)
      || identity.sourceVersion !== request.sourceVersion || render.image.sha256 !== sha256)
      throw new Error("Automatic Discovery capture identity mismatch.");
    const receipt = JSON.parse(await captureArtifact(c, render.receipt, identity, 1024 * 1024));
    const image = await captureArtifact(c, render.image, identity, 1024 * 1024);
    await validateNativeRender({ receipt, image, imageSha256: sha256, identity, ownership, expected, sessionId,
      measurementId: expected.measurementId, descriptor: { ownershipProtocol: "1.0.0", visualCaptureProtocol: "I4-1.0.0",
        visualRenderers: ["UnityURP.StandardRequest"] } });
    return { ...common, originAssurance: "ExecutionBound", sessionId, capturedAt: captureFinishedAt,
      captureTimeSource: "HostRpcCompletionUpperBound", unityTime: receipt.time, unityFrame: receipt.frame, physicsTick: receipt.physicsTick ?? null,
      captureKind: "OffscreenCameraRender", receiptSha256: render.receipt.sha256 };
  }
  const identity = request.observerPacket.renderEvidence?.identity;
  if (frame.kind !== "ActualUnityRender" || !identity) return { ...common, originAssurance: "SealedImageOnly",
    capturedAt: null, captureTimeSource: "Unavailable", sessionId: null, unityFrame: null, physicsTick: null };
  const { c, saved, spec, descriptor, ownership } = await originalVisualExecution({ ...options, identity });
  const render = await inspectExecutionRender({ ...c, packet: saved.packet, descriptor, ownership, expected: spec.visualCapture });
  if (sha256 !== render.image.sha256 || request.sourceVersion !== identity.sourceVersion) throw new Error("Discovery image does not match its original execution render.");
  return { ...common, originAssurance: "ExecutionBound", sessionId: render.receipt.sessionId,
    capturedAt: null, captureTimeSource: "UnityRealtimeSinceStartup", unityTime: render.receipt.time,
    unityFrame: render.receipt.frame, physicsTick: render.receipt.physicsTick ?? null,
    cameraPath: render.receipt.camera?.path ?? null, scenePath: render.receipt.scene?.path ?? null,
    captureKind: "OffscreenCameraRender", receiptSha256: render.receiptSeal.sha256 };
}

export async function importVisualObservation({ projectRoot, workspaceRoot, requestId, observation }) {
  const c = await readRequest(projectRoot, workspaceRoot, requestId);
  if (c.request.phase !== "AwaitingObservation" || c.request.criteriaRevealedAt) throw new Error("Observation is sealed or criteria have already been revealed.");
  if (observation?.requestId !== requestId || typeof observation.observerId !== "string" || !observation.observerId.trim()
    || observation.expectedVerdictDisclosed !== false) throw new Error("An identified observer must declare no exposure to the expected verdict.");
  if (c.request.observerPacket.renderEvidence?.authorId === observation.observerId) throw new Error("Native visual observation cannot be the capture author's conclusion");
  const expectedHashes = c.request.observerPacket.frames.map((frame) => frame.sha256);
  if (JSON.stringify(observation.frameHashes) !== JSON.stringify(expectedHashes)) throw new Error("Observation frame hashes do not match the request.");
  const questionIds = c.request.observerPacket.questions.map((q) => q.id);
  if (!observation.values || typeof observation.values !== "object" || Array.isArray(observation.values) || Object.keys(observation.values).some((id) => !questionIds.includes(id))) throw new Error("Observation contains unknown question IDs.");
  const unknown = observation.unknown || [];
  if (!Array.isArray(unknown) || unknown.some((id) => !questionIds.includes(id)) || questionIds.some((id) => !Object.hasOwn(observation.values, id) && !unknown.includes(id))) throw new Error("Every requested observation must be answered or marked unknown.");
  if (Object.values(observation.values).some((value) => !primitive(value))) throw new Error("Observation values must be JSON primitives.");
  if (observation.beforeValues && (Array.isArray(observation.beforeValues) || typeof observation.beforeValues !== "object"
    || Object.entries(observation.beforeValues).some(([id, value]) => !questionIds.includes(id)
      || !primitive(value)))) throw new Error("Before observations must use requested question IDs and JSON primitives.");
  const recorded = { ...observation, receivedAt: new Date().toISOString(), outcome: unknown.length ? "Incomplete" : "Observed",
    artifactPaths: c.request.observerPacket.frames.map((frame) => frame.path),
    limitations: ["The workflow seals observations before criterion evaluation; it cannot independently authenticate the observer's isolation or perception."] };
  const observationHash = hash(JSON.stringify(recorded));
  await writeArtifact(c.observationFile, `${JSON.stringify(recorded, null, 2)}\n`);
  c.request.phase = "ObservationSealed"; c.request.observationHash = observationHash;
  await writeArtifact(c.privateFile, `${JSON.stringify(c.request, null, 2)}\n`);
  return { requestId, observationHash, observerId: recorded.observerId, outcome: recorded.outcome };
}

async function sealedObservation(projectRoot, workspaceRoot, requestId) {
  const c = await readRequest(projectRoot, workspaceRoot, requestId);
  if (!c.request.observationHash) throw new Error("No sealed independent observation is available.");
  const observation = JSON.parse(await readFile(c.observationFile, "utf8"));
  if (hash(JSON.stringify(observation)) !== c.request.observationHash) throw new Error("Sealed observation changed.");
  return { ...c, observation };
}

export async function evaluateVisualReview({ projectRoot, workspaceRoot, requestId }) {
  const c = await sealedObservation(projectRoot, workspaceRoot, requestId);
  c.request.criteriaRevealedAt ||= new Date().toISOString(); c.request.phase = "Evaluated";
  await writeArtifact(c.privateFile, `${JSON.stringify(c.request, null, 2)}\n`);
  const results = c.request.criteria.map((criterion) => ({ criterion,
    result: c.observation.unknown?.includes(criterion.observation) ? "Unknown"
      : evaluatePlaytestPredicate(criterion, c.observation.beforeValues || c.observation.values, c.observation.values) ? "Passed" : "Failed" }));
  return { requestId, sourceVersion: c.request.sourceVersion, verdict: results.some((r) => r.result === "Unknown") ? "Inconclusive" : results.every((r) => r.result === "Passed") ? "Confirmed" : "Denied",
    observerId: c.observation.observerId, observationHash: c.request.observationHash, results,
    artifactPaths: c.observation.artifactPaths, limitations: c.observation.limitations };
}

// I3 consumes existing sealed evidence without revealing criteria again or rewriting historical request files.
export async function inspectVisualReview({ projectRoot, workspaceRoot, requestId }) {
  const c = await sealedObservation(projectRoot, workspaceRoot, requestId);
  const results = c.request.criteria.map((criterion) => ({ criterion, result: c.observation.unknown?.includes(criterion.observation) ? "Unknown"
    : evaluatePlaytestPredicate(criterion, c.observation.beforeValues || c.observation.values, c.observation.values) ? "Passed" : "Failed" }));
  return { requestId, sourceVersion: c.request.sourceVersion, observationHash: c.request.observationHash,
    verdict: results.some((x) => x.result === "Unknown") ? "Inconclusive" : results.every((x) => x.result === "Passed") ? "Confirmed" : "Denied",
    observation: c.observation, frames: c.request.observerPacket.frames, renderEvidence: c.request.observerPacket.renderEvidence || null,
    results, originalEvidenceModified: false };
}

// Rule-based routing, not image interpretation. Explicit REQ/AC and actual authored artifacts
// can raise the floor even when a caller classified the task as a document.
export function assessVisualNeed({ task = {}, requirementIds = [], acceptanceIds = [], requirements = [], artifacts = [], context = "" } = {}) {
  const reasons = [], items = [...(task.visualRequirements || []), ...requirements];
  const render = /camera|projection|occlusion|world3d|3d.?world|render.?mode|canvas|font.?size|font.?family|typograph|resolution|aspect|viewport|line.?wrap|focus.?state|visible.?state|actual.?screen|카메라|시점|깊이|가림|폰트.?크기|글자.?크기|줄바꿈|해상도|화면.?비율|실제.?화면|3D.?월드/i;
  let level = "None", world3D = false;
  const raise = (next, why) => { if (["None", "Data", "Rendered"].indexOf(next) > ["None", "Data", "Rendered"].indexOf(level)) level = next; reasons.push(why); };
  for (const item of items) {
    if (item.requirementId && !requirementIds.includes(item.requirementId)) continue;
    if (!["None", "Data", "Rendered"].includes(item.level) || !item.requirementId || !item.acceptanceIds?.length
      || item.acceptanceIds.some((id) => !acceptanceIds.includes(id))) { raise("Rendered", "InvalidVisualRequirementContract"); continue; }
    const text = JSON.stringify(item);
    world3D ||= /World3D|3D.?world|3D.?월드/i.test(text);
    raise(render.test(text) ? "Rendered" : item.level, `REQ:${item.requirementId}/${item.acceptanceIds.join(",")}:${item.reason || item.level}`);
  }
  const content = [context, task.objective, ...(Array.isArray(task.changeImpact) ? task.changeImpact : [task.changeImpact || ""]), ...artifacts.map((a) => `${a.path || ""} ${a.description || ""} ${a.content || ""}`)].join("\n");
  world3D ||= /World3D|3D.?world|3D.?월드|3D.{0,16}(?:깊이|화면|공간)/i.test(content);
  if (render.test(content) || world3D) raise("Rendered", "AuthoredRequirementOrChangeAffectsRenderedSurface");
  else if (level !== "Data" && artifacts.some((a) => /\.(unity|prefab|mat|shader|ttf|otf|png|sprite)$/i.test(a.path || ""))) raise("Rendered", "ScreenArtifactRequiresRenderScope");
  else if (artifacts.some((a) => /ui[_-]?layout\.json|ui-bundle\.json/i.test(a.path || ""))) raise("Data", "UiDataContractAndReadback");
  if (task.visual === true) raise("Rendered", "ExistingVisualPolicyRequired");
  return { version: "I4-1.0.0", level, world3D, requirementIds, acceptanceIds, reasons: [...new Set(reasons)],
    limitations: ["Routing uses declared requirements and loaded source context; undeclared intent is not automatically discovered.", "Data diagnostics do not establish rendered quality or human comprehension."] };
}

async function captureArtifact(c, item, identity, limit) {
  if (!item?.ref || !/^[a-f0-9]{64}$/.test(item.sha256 || "")) throw new Error("Capture artifact seal missing");
  const directory = await realpath(path.join(c.workspaceRoot, "playtests/attempts", identity.attemptId)), file = await realpath(item.ref);
  if (path.dirname(file) !== directory || !(await stat(file)).isFile() || (await stat(file)).size > limit) throw new Error("Foreign or oversized capture artifact");
  const bytes = await readFile(file); if (hash(bytes) !== item.sha256) throw new Error("Capture artifact hash mismatch"); return bytes;
}

export async function inspectExecutionRender({ projectRoot, workspaceRoot, packet, descriptor, ownership, expected }) {
  const c = await semanticWorkspace({ projectRoot, workspaceRoot }), identity = packet.identity, capture = packet.result?.visualCapture;
  if (identity.projectId !== c.projectId || identity.workspaceInstanceId !== c.workspaceInstanceId || normalizeProjectPath(identity.projectPath) !== normalizeProjectPath(c.projectRoot)) throw new Error("Foreign render project/workspace identity");
  if (!capture || !expected) throw new Error("Required native render capture missing");
  if (packet.result.captureIsolation?.unchanged !== true || JSON.stringify(packet.result.captureIsolation.before) !== JSON.stringify(packet.result.captureIsolation.after)) throw new Error("Capture mixed observed gameplay state");
  const receipt = JSON.parse((await captureArtifact(c, capture.receipt, identity, 1024 * 1024)).toString("utf8"));
  const image = await captureArtifact(c, capture.image, identity, 8 * 1024 * 1024);
  await validateNativeRender({ receipt, image, imageSha256: capture.image.sha256, identity, descriptor, ownership, expected,
    sessionId: packet.target.sessionId, measurementId: packet.result.measurement?.measurementId });
  return { receipt, image: capture.image, receiptSeal: capture.receipt, kind: receipt.kind,
    assurance: "TrustedNativeAdapterAndOriginalCommitBinding; not OS/DPI/hardware/observer authentication" };
}

export async function validateNativeRender({ receipt, image, imageSha256, identity, descriptor, ownership, expected, sessionId, measurementId, commandId }) {
  const { executionFingerprint } = await import("./execution-contract.mjs");
  const renderer = expected.renderPipeline === "URP" ? "UnityURP.StandardRequest" : "UnityCamera.RenderTexture";
  if (receipt.protocolVersion !== "I4-1.0.0" || receipt.kind !== "ActualUnityRender" || receipt.renderer !== renderer
    || expected.renderPipeline === "URP" && (receipt.renderPipeline?.kind !== "URP" || !descriptor?.visualRenderers?.includes(renderer))
    || descriptor?.ownershipProtocol !== "1.0.0" || descriptor?.visualCaptureProtocol !== "I4-1.0.0"
    || executionFingerprint(receipt.identity) !== executionFingerprint(identity) || receipt.backendInstanceId !== identity.backendInstanceId
    || receipt.ownershipGeneration !== ownership?.generation || receipt.sessionId !== sessionId
    || !measurementId || receipt.measurementId !== measurementId
    || commandId && receipt.captureCommandId !== commandId
    || receipt.phase !== "PostMeasurementCapture" || receipt.imageSha256 !== imageSha256) throw new Error("Native render execution provenance mismatch");
  if (image.length < 24 || image.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a"
    || image.readUInt32BE(16) !== expected.width || image.readUInt32BE(20) !== expected.height) throw new Error("Native PNG dimensions or format mismatch");
  if (receipt.scene?.path !== expected.scenePath || receipt.camera?.path !== expected.cameraPath || receipt.viewport?.width !== expected.width
    || receipt.viewport?.height !== expected.height || receipt.viewport?.aspect !== expected.width / expected.height
    || JSON.stringify(receipt.viewport.rect) !== JSON.stringify(expected.viewport || [0, 0, 1, 1]) || !Number.isInteger(receipt.frame)
    || !Number.isFinite(receipt.time) || !receipt.camera?.position || !receipt.camera?.rotation || !["Perspective", "Orthographic"].includes(receipt.camera.projection)) throw new Error("Scene/camera/viewport observation mismatch");
  if (expected.projection && receipt.camera.projection !== expected.projection) throw new Error("Camera projection mismatch");
  if (!Array.isArray(receipt.canvases) || (expected.canvasPaths || []).some((p) => !receipt.canvases.some((x) => x.path === p && x.active === true && ["ScreenSpaceOverlay", "ScreenSpaceCamera", "WorldSpace"].includes(x.renderMode)))) throw new Error("Required Canvas not visibly active");
  if (Object.entries(expected.canvasScaleFactors || {}).some(([p, scale]) => !receipt.canvases.some((x) => x.path === p && Math.abs(x.captureScaleFactor - scale) < .00001))) throw new Error("Requested capture Canvas scale unverified");
  if ((expected.visiblePaths || []).some((p) => !receipt.visibleObjects?.some((x) => x.path === p && x.active === true && x.inViewport === true))) throw new Error("Required displayed state not observed");
  if ((expected.worldPaths || []).some((p) => !receipt.world3D?.objects?.some((x) => x.path === p && x.renderer === true
    && Array.isArray(x.world) && x.world.length === 3 && x.world.every(Number.isFinite) && Array.isArray(x.projected) && x.projected.length === 3 && x.projected.every(Number.isFinite)))
    || expected.worldPaths?.length && receipt.world3D?.observed !== true) throw new Error("Required world projection evidence missing");
  if (receipt.restoration?.status !== "Passed" || JSON.stringify(receipt.restoration.before) !== JSON.stringify(receipt.restoration.after)
    || receipt.captureEffects?.inputEvents !== 0 || receipt.captureEffects?.gameplayInvocations !== 0 || receipt.captureEffects?.measurementMixed !== false) throw new Error("Capture restoration or isolation unverified");
}

async function originalVisualExecution(options) {
  const c = await semanticWorkspace(options), { executionFingerprint } = await import("./execution-contract.mjs");
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(options.identity?.runId || "")) throw new Error("Invalid original execution run");
  const directory = await realpath(path.join(c.workspaceRoot, "workflow/pipelines")), file = await realpath(path.join(directory, options.identity.runId + ".json"));
  if (path.dirname(file) !== directory || (await stat(file)).size > 16 * 1024 * 1024) throw new Error("Invalid original pipeline record");
  const run = decodeContextState(JSON.parse(await readFile(file, "utf8")));
  const attempt = run.stages?.flatMap((s) => s.attempts || []).find((a) => a.attemptId === options.identity.attemptId), execution = attempt?.execution;
  if (run.projectId !== c.projectId || run.workspaceInstanceId !== c.workspaceInstanceId || !execution
    || executionFingerprint(execution.identity) !== executionFingerprint(options.identity) || execution.collectionStatus !== "Collected") throw new Error("Original collected pipeline execution required");
  const spec = attempt.inputSnapshot.input.stage.spec, descriptor = execution.descriptor, ownership = execution.ownership;
  if (options.spec && executionFingerprint(options.spec) !== executionFingerprint(spec)) throw new Error("Review spec differs from original execution");
  const { readExecutionCommit } = await import("./playtest-publication.mjs");
  const saved = await readExecutionCommit(c, options.identity, spec);
  if (executionFingerprint(saved.receipt.commit) !== executionFingerprint(execution.commit)) throw new Error("Original pipeline commit anchor differs");
  return { c, saved, spec, descriptor, ownership };
}

// Called AFTER collection. Human observation need not run inside an execution timeout.
export async function createExecutionVisualReview(options) {
  if (typeof options.authorId !== "string" || !options.authorId.trim()) throw new Error("Native visual review requires an identified author distinct from the observer");
  const { c, saved, spec, descriptor, ownership } = await originalVisualExecution(options);
  const render = await inspectExecutionRender({ ...c, packet: saved.packet, descriptor, ownership, expected: spec.visualCapture });
  return createVisualReview({ ...options, frameKind: "ActualUnityRender", sourceVersion: options.identity.sourceVersion, frames: [render.image.ref], renderEvidence: {
    protocolVersion: "I4-1.0.0", identity: options.identity, commit: saved.receipt.commit, receipt: render.receiptSeal, authorId: options.authorId,
    imageSha256: render.image.sha256, requirementIds: spec.requirementIds, acceptanceIds: spec.acceptanceIds,
    captureContract: spec.visualCapture, adapterCapabilities: { ownershipProtocol: descriptor.ownershipProtocol, visualCaptureProtocol: descriptor.visualCaptureProtocol }, ownershipGeneration: ownership.generation,
    conditions: { scene: render.receipt.scene, camera: render.receipt.camera, viewport: render.receipt.viewport, canvases: render.receipt.canvases,
      environment: { backendId: options.identity.backendId, backendInstanceId: options.identity.backendInstanceId, environmentHash: options.identity.environmentHash, adapterVersion: descriptor.version } },
    kind: render.kind, assurance: render.assurance } });
}

export async function assessVisualRepair({ projectRoot, workspaceRoot, reviewId, findingId, beforeRequestId, afterRequestId, changedElements, regressionRefs = [], conditionChange = null }) {
  const before = await inspectVisualReview({ projectRoot, workspaceRoot, requestId: beforeRequestId });
  const after = await inspectVisualReview({ projectRoot, workspaceRoot, requestId: afterRequestId });
  if (!findingId || !changedElements?.length || !regressionRefs.length || before.verdict !== "Denied" || after.verdict !== "Confirmed"
    || !before.renderEvidence || !after.renderEvidence || before.sourceVersion === after.sourceVersion) throw new Error("Visual repair requires original failing evidence, new source/render success, changed elements and regression evidence");
  const c = await semanticWorkspace({ projectRoot, workspaceRoot });
  const { readReviewRun } = await import("./review-modules.mjs");
  const record = await readReviewRun({ ...c, reviewId }), finding = record.findings.find((x) => x.id === findingId);
  if (!finding || finding.status !== "Implemented" || finding.implementationSourceVersion !== after.sourceVersion
    || finding.visualBefore?.requestId !== beforeRequestId || finding.visualBefore?.observationHash !== before.observationHash
    || finding.visualBefore?.sourceVersion !== before.sourceVersion || !finding.changedArtifacts?.length) throw new Error("Original visual finding and implemented source/artifacts are not linked");
  for (const item of finding.changedArtifacts) {
    const m = /^(project|workspace):(.+)$/.exec(item.ref || "");
    if (!m || m[2].split(/[\\/]/).includes("..") || path.isAbsolute(m[2])) throw new Error("Invalid changed artifact scope");
    const root = await realpath(m[1] === "project" ? c.projectRoot : c.workspaceRoot), file = await realpath(path.join(root, m[2]));
    if (!file.startsWith(root + path.sep) || hash(await readFile(file)) !== item.sha256) throw new Error("Changed visual artifact drifted");
  }
  for (const review of [before, after]) {
    const b = review.renderEvidence, identity = b.identity;
    const original = await originalVisualExecution({ ...c, identity });
    const { executionFingerprint } = await import("./execution-contract.mjs");
    if (executionFingerprint(original.saved.receipt.commit) !== executionFingerprint(b.commit) || original.saved.receipt.reusable !== true
      || review.frames.length !== 1 || review.frames[0].sha256 !== b.imageSha256) throw new Error("Repair evidence lacks its original execution commit");
    const actual = await inspectExecutionRender({ ...c, packet: original.saved.packet, descriptor: original.descriptor, ownership: original.ownership, expected: original.spec.visualCapture });
    if (actual.image.sha256 !== b.imageSha256 || actual.receiptSeal.sha256 !== b.receipt.sha256) throw new Error("Repair review/capture mismatch");
  }
  if (JSON.stringify(before.renderEvidence.requirementIds) !== JSON.stringify(after.renderEvidence.requirementIds)
    || JSON.stringify(before.renderEvidence.acceptanceIds) !== JSON.stringify(after.renderEvidence.acceptanceIds)) throw new Error("Repair changed acceptance scope");
  const regressionProofs = [];
  for (const ref of regressionRefs) {
    const m = /^(project|workspace):(.+)$/.exec(ref || "");
    if (!m || path.isAbsolute(m[2]) || m[2].split(/[\\/]/).includes("..")) throw new Error("Contained regression proof required");
    const root = await realpath(m[1] === "project" ? c.projectRoot : c.workspaceRoot), file = await realpath(path.join(root, m[2]));
    if (!file.startsWith(root + path.sep) || (await stat(file)).size > 2 * 1024 * 1024) throw new Error("Invalid regression proof path/budget");
    const bytes = await readFile(file), proof = JSON.parse(bytes.toString("utf8"));
    if (proof.sourceVersion !== after.sourceVersion || !(proof.status === "Passed" || proof.outcome === "Passed") || !after.renderEvidence.requirementIds.every((id) => proof.requirementIds?.includes(id))) throw new Error("Regression proof is not current-source/REQ scoped");
    regressionProofs.push({ ref, sha256: hash(bytes) });
  }
  const comparable = JSON.stringify(before.renderEvidence.conditions) === JSON.stringify(after.renderEvidence.conditions);
  if (!comparable && (!conditionChange?.reason || !conditionChange?.approvedBy)) throw new Error("Changed visual conditions require explicit scoped approval");
  return { version: "I4-1.0.0", findingId, visualFindingId: findingId, reviewId, status: "Passed", sourceVersion: after.sourceVersion, projectRoot,
    requirementIds: after.renderEvidence.requirementIds, before: { requestId: beforeRequestId, sourceVersion: before.sourceVersion, observationHash: before.observationHash },
    after: { requestId: afterRequestId, sourceVersion: after.sourceVersion, observationHash: after.observationHash }, changedElements, regressionRefs: regressionProofs,
    conditions: comparable ? "Same" : "ExplicitlyChanged", conditionChange, scope: "Existing sealed visual criterion; no aesthetic or user-understanding certification" };
}

export function createStoredVisualReviewer({ projectRoot, workspaceRoot, requestId }) {
  return async ({ signal } = {}) => {
    if (signal?.aborted) throw new Error("Visual review cancelled.");
    const c = await sealedObservation(projectRoot, workspaceRoot, requestId);
    return { outcome: c.observation.outcome, values: c.observation.values, beforeValues: c.observation.beforeValues,
      artifactPaths: c.observation.artifactPaths, observerId: c.observation.observerId, requestId,
      sourceVersion: c.request.sourceVersion, expectedVerdictDisclosed: false, observationHash: c.request.observationHash };
  };
}
