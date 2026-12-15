import { normalizeProjectPath } from "./validation-coverage.mjs";
import { evaluatePlaytestPredicate, validatePlaytestSpec } from "./playtest-harness.mjs";
import { realpath, readFile } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { executionArtifactStore } from "./playtest-publication.mjs";
import { writeImmutableArtifact } from "./artifact-io.mjs";
import { boundedExecutionCall, executionFingerprint } from "./execution-contract.mjs";
import { validateNativeRender } from "./visual-review.mjs";
import { setTimeout as delay } from "node:timers/promises";

async function canonicalUnityProject(value) {
  const normalized = normalizeProjectPath(value);
  try { return normalizeProjectPath(await realpath(normalized)); }
  catch { return normalized; } // fake/non-local paths retain strict normalized comparison
}

export function createUnityPlaytestAdapter(options = {}) {
  const url = options.unityUrl || process.env.UNITY_BRIDGE_URL || "http://127.0.0.1:17777/rpc";
  const fetchRpc = options.fetch || fetch;
  let entered = false;
  let identityVerified = false;
  let driverTouched = false;
  let spec;
  let executionIdentity, driverSession, stopReceipt;
  let pendingMutations = 0, uncertainMutations = false;
  const uncertainCaptures = new Set();
  const hasUncertainty = () => uncertainMutations || uncertainCaptures.size > 0;
  let ownership;
  const activeKeys = new Set();
  const rpc = async (method, params = {}, context = {}) => {
    const proof = context.ownership || ownership;
    const scope = context.identity || executionIdentity;
    if (!context.withoutOwnership && proof && scope && (proof.attemptId !== scope.attemptId
      || proof.workspaceInstanceId !== scope.workspaceInstanceId || scope.backendInstanceId && proof.backendInstanceId !== scope.backendInstanceId))
      throw Object.assign(new Error("Backend ownership does not belong to this operation"), { code: "BackendFenceRejected" });
    const guarded = method === "unity_invoke_component_method" && ["SetOperationKey", "StopOperation", "RestoreOperation", "GetOperationState"].includes(params.methodName);
    const tracked = !!(executionIdentity || context.identity) && !guarded && ["ainvil_capture_render", "unity_invoke_component_method", "unity_enter_play_mode", "unity_exit_play_mode", "unity_send_key_event", "unity_click_ui_button"].includes(method);
    if (tracked) pendingMutations++;
    try {
    let response;
    try { response = await fetchRpc(url, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ method, params, ...(!context.withoutOwnership && proof ? { ownership: proof } : {}) }), signal: context.signal || AbortSignal.timeout(options.rpcTimeoutMs || 8000) }); }
    catch (error) { throw Object.assign(new Error(`Unity Bridge unavailable: ${error.message}`), { failureClass: "EnvironmentBlocked" }); }
    let body;
    try { body = await response.json(); }
    catch (cause) {
      throw Object.assign(new Error(`Unity Bridge returned an unreadable response to ${method} (HTTP ${response.status}): ${cause.message}`, { cause }),
        { code: "BridgeResponseInvalid", failureClass: "EnvironmentBlocked" });
    }
    if (!response.ok || body.error) throw Object.assign(new Error(String(body.error || `HTTP ${response.status}`)), {
      failureClass: "EnvironmentBlocked", code: /CollectionMissing/.test(String(body.error)) ? "CollectionMissing" : "BackendRejected" });
    const result = body.result ?? body;
    if (result?.ok === false) throw new Error(result.error || result.message || `${method} rejected.`);
    return result;
    } catch (error) {
      if (tracked && method === "ainvil_capture_render") uncertainCaptures.add(params.captureCommandId);
      else if (tracked) uncertainMutations = true;
      throw error;
    }
    finally { if (tracked) pendingMutations--; }
  };
  const waitForPlayMode = async (expected, context) => {
    const deadline = Math.min(context.deadlineAtMs ?? Infinity, Date.now() + (options.playModeStateTimeoutMs ?? 10000));
    const interval = Math.max(10, options.playModePollMs ?? 100);
    const wait = options.playModePollDelay ?? delay;
    return boundedExecutionCall(async (signal) => {
      while (true) {
        let status;
        try { status = await rpc("unity_get_status", {}, { ...context, signal }); }
        catch (error) {
          if (context.identity || (error.code !== "BridgeResponseInvalid" && !error.message.startsWith("Unity Bridge unavailable:"))) throw error;
          await wait(interval, undefined, { signal });
          continue;
        }
        if (options.expectedProjectPath && await canonicalUnityProject(status.projectPath) !== await canonicalUnityProject(options.expectedProjectPath))
          throw new Error("Unity project changed during Play Mode transition");
        if (status.isPlaying === expected && (expected || status.isPlayingOrWillChangePlaymode !== true)) return status;
        await wait(interval, undefined, { signal });
      }
    }, deadline, context.signal);
  };
  const requestPlayMode = async (expected, context) => {
    try { await rpc(expected ? "unity_enter_play_mode" : "unity_exit_play_mode", {}, context); }
    catch (error) {
      if (context.identity || (error.code !== "BridgeResponseInvalid" && !error.message.startsWith("Unity Bridge unavailable:"))) throw error;
      // Domain reload can end the HTTP reply. The state readback decides without replaying the request.
    }
    return waitForPlayMode(expected, context);
  };
  const invoke = async (action, context) => rpc("unity_invoke_component_method", {
    targetPath: action.targetPath, componentType: action.componentType, methodName: action.methodName,
    args: action.args || [], requirePlaying: true, debugOnly: false
  }, context);
  const driver = async (methodName, args, context) => {
    if (!options.inputDriver?.targetPath) throw new Error("Configure the optional virtual input driver for this project.");
    if (methodName === "SetKey") driverTouched = true;
    const result = await invoke({ ...options.inputDriver, componentType: options.inputDriver.componentType || "Codex.UnityBridge.InputSystem.AInvilVirtualInputDriver", methodName, args }, context);
    const inner = result.result;
    if (inner?.accepted !== true) throw new Error("Virtual input driver did not accept the event.");
    return { route: "VirtualDevice", accepted: true, mutatedState: false, driver: inner };
  };
  const storeRender = async (result, identity) => {
    if (!result.receipt || typeof result.pngBase64 !== "string" || result.pngBase64.length > 12 * 1024 * 1024) throw new Error("Native render response incomplete/oversized");
    const bytes = Buffer.from(result.pngBase64, "base64"), sha256 = createHash("sha256").update(bytes).digest("hex");
    if (sha256 !== result.receipt.imageSha256) throw new Error("Native image hash mismatch");
    const store = await executionArtifactStore({ workspaceRoot: options.workspaceRoot }, identity);
    const file = path.join(store.directory, "render.png"); await writeImmutableArtifact(file, bytes);
    const receipt = await store.write("render-receipt.json", result.receipt);
    return { receipt, image: { ref: file, sha256 }, kind: result.receipt.kind };
  };
  return {
    stagedPreflight: true,
    async acquireOwnership(context) {
      if (!options.backendOwnership?.backendInstanceId || !options.expectedProjectPath) throw new Error("Explicit backend instance and project approval required");
      if (pendingMutations || hasUncertainty()) throw new Error("Unreconciled adapter mutations prevent reuse");
      const acquired = await rpc("ainvil_backend_acquire", { backendInstanceId: options.backendOwnership.backendInstanceId,
        expectedProjectPath: options.expectedProjectPath.replaceAll("\\", "/"), identity: context.identity, expiresAtMs: context.expiresAtMs,
        driver: { ...options.inputDriver, componentType: options.inputDriver?.componentType || "Codex.UnityBridge.InputSystem.AInvilVirtualInputDriver" } }, { ...context, withoutOwnership: true });
      ownership = acquired; executionIdentity = undefined; driverSession = undefined; stopReceipt = undefined;
      entered = false; identityVerified = false; driverTouched = false; activeKeys.clear();
      return ownership;
    },
    async releaseOwnership(context) { return rpc("ainvil_backend_release", {}, context); },
    async captureVisual(request, context) {
      if (!options.workspaceRoot || !executionIdentity || !driverSession || !ownership || !request.measurementId || context.identity.attemptId !== executionIdentity.attemptId)
        throw new Error("Native capture needs original owned execution, workspace and measurement");
      const commandId = randomUUID();
      const params = { ...request, captureCommandId: commandId, captureSessionId: driverSession };
      let result;
      let responseFailure;
      try {
        result = await rpc("ainvil_capture_render", params, context);
      } catch (error) {
        responseFailure = error;
        // Only the original result can resolve a lost response.
        try { result = await rpc("ainvil_backend_render_collect", {}, context); }
        catch { throw error; }
      }
      if (result?.captureRejection && !responseFailure) {
        uncertainCaptures.add(commandId);
        const rejection = result.captureRejection;
        if (rejection.protocolVersion === "I4-1.0.0" && rejection.method === "ainvil_capture_render"
          && rejection.backendInstanceId === ownership.backendInstanceId && rejection.ownershipGeneration === ownership.generation
          && rejection.identity && rejection.request && executionFingerprint(rejection.identity) === executionFingerprint(executionIdentity) && rejection.sessionId === driverSession
          && rejection.measurementId === request.measurementId && rejection.captureCommandId === commandId
          && executionFingerprint(rejection.request) === executionFingerprint(params)
          && rejection.effectStatus === "NotApplied" && rejection.effectStarted === false && rejection.persisted === true
          && typeof rejection.condition === "string" && rejection.condition && typeof rejection.reason === "string") {
          uncertainCaptures.delete(commandId);
          const store = await executionArtifactStore({ workspaceRoot: options.workspaceRoot }, executionIdentity);
          await store.write("render-rejection.json", rejection);
          throw Object.assign(new Error(rejection.reason), { code: "CapturePreEffectRejected", failureClass: "EnvironmentBlocked" });
        }
        throw new Error("Capture pre-effect rejection provenance mismatch");
      }
      try {
        if (typeof result?.pngBase64 !== "string" || result.pngBase64.length > 12 * 1024 * 1024) throw new Error("Native render response incomplete/oversized");
        const image = Buffer.from(result.pngBase64, "base64");
        const imageSha256 = createHash("sha256").update(image).digest("hex");
        await validateNativeRender({ receipt: result.receipt, image, imageSha256, identity: executionIdentity, ownership,
          expected: request, commandId, sessionId: driverSession, measurementId: request.measurementId,
          descriptor: { ownershipProtocol: "1.0.0", visualCaptureProtocol: "I4-1.0.0", visualRenderers: ["UnityURP.StandardRequest"] } });
        const stored = await storeRender(result, executionIdentity);
        uncertainCaptures.delete(commandId);
        return stored;
      } catch (error) {
        uncertainCaptures.add(commandId);
        throw responseFailure ?? error;
      }
    },
    async publishExecutionResult(packet, context) { return rpc("ainvil_backend_publish", { packet }, context); },
    async collectExecution(context) {
      const packet = await rpc("ainvil_backend_collect", {}, context), capture = packet.result?.visualCapture;
      if (capture && options.workspaceRoot) {
        const missing = await Promise.all([capture.receipt, capture.image].map(async (x) => { try { await readFile(x.ref); return false; } catch (e) { if (e.code === "ENOENT") return true; throw e; } }));
        if (missing.some(Boolean)) {
          const recovered = await storeRender(await rpc("ainvil_backend_render_collect", {}, context), context.identity);
          if (JSON.stringify(recovered) !== JSON.stringify(capture)) throw new Error("Recovered render belongs to another original artifact scope");
        }
      }
      return packet;
    },
    async begin(value, context) {
      spec = value;
      const status = await rpc("unity_get_status", {}, context);
      if (options.expectedProjectPath && await canonicalUnityProject(status.projectPath) !== await canonicalUnityProject(options.expectedProjectPath)) {
        throw Object.assign(new Error("Unity project does not match the selected workspace."), { failureClass: "EnvironmentBlocked" });
      }
      identityVerified = true;
      const compile = await rpc("unity_compile_status", {}, context);
      if (compile.isCompiling !== false || compile.isUpdating === true || compile.hasErrors === true
        || !(compile.errorCount === 0 || compile.hasErrors === false) || compile.errorCount > 0 || compile.errors?.length) {
        throw Object.assign(new Error("Compile gate did not establish a clean compile."), { failureClass: "EnvironmentBlocked" });
      }
      if (!status.isPlaying) {
        if (!options.enterPlayMode) throw Object.assign(new Error("Unity is not playing; explicitly enable enterPlayMode."), { failureClass: "EnvironmentBlocked" });
        entered = true; // A lost response may still have changed the Editor.
      }
      const playing = status.isPlaying ? await waitForPlayMode(true, context) : await requestPlayMode(true, context);
      const runtime = options.inputDriver ? await driver("GetState", [], context) : null;
      if (context.identity) {
        if (!runtime?.driver?.sessionId || runtime.driver.executionProtocol !== "1.0.0") throw new Error("I2 requires an operation-aware input driver; legacy fallback is forbidden");
        executionIdentity = context.identity; driverSession = runtime.driver.sessionId;
        await driver("BeginOperation", [executionIdentity.attemptId, driverSession], context);
      }
      return { projectPath: await canonicalUnityProject(playing.projectPath), playMode: true, compileVerified: true,
        sessionId: runtime?.driver?.sessionId || null, inputRoute: options.inputDriver ? "VirtualDevice" : "EditorEvent",
        sourceVersion: options.sourceVersion || null };
    },
    async preflight(contract, context) {
      const ui = spec.uiPreflight && contract === spec.uiPreflight;
      if (ui) {
        if (!executionIdentity || contract.profile !== "UI") throw new Error("Missing UI preflight execution");
        const state = async()=> (await driver("GetState",[],context)).driver;
        const beforeDriver = await state();
        await new Promise(resolve=>setTimeout(resolve,Math.min(options.preflightSampleMs || 100,1000)));
        const ready = await state();
        const checks = {attached:ready.attached===true,deviceEnabled:ready.deviceEnabled===true,
          updateMode:ready.updateMode===contract.expectedUpdateMode,ticking:ready.tickCount>beforeDriver.tickCount,
          frame:ready.frame>beforeDriver.frame};
        const evidence = {status:"Failed",checks,beforeDriver,ready,deferred:["time","physics"],restoration:{status:"NotRun"}};
        if (!Object.values(checks).every(Boolean)) return evidence;
        const observe = ()=>this.observe(spec.observations,context);
        const before = await observe();
        const measure = async(step, baseline)=>{
          const deviceBefore = await state();
          const action = await this.act(step.action,context);
          const after = await observe();
          const deviceAfter = await state();
          return {baseline,after,action,delivery:action.accepted===true && action.route==="VirtualDevice" &&
            deviceAfter.queuedEvents>deviceBefore.queuedEvents,
            consumption:step.consumption.every(p=>evaluatePlaytestPredicate(p,baseline,after)),
            effect:step.effects.every(p=>evaluatePlaytestPredicate(p,baseline,after))};
        };
        evidence.open = await measure(contract.canary,before);
        if (!evidence.open.delivery || !evidence.open.consumption || !evidence.open.effect) return evidence;
        evidence.close = await measure(contract.canary.close,evidence.open.after);
        for (const key of ["delivery","consumption","effect"]) checks[key]=evidence.close[key];
        const restored=contract.canary.restoreObservations.every(id=>Object.hasOwn(before,id) &&
          JSON.stringify(before[id])===JSON.stringify(evidence.close.after[id])) && (await state()).anyKeyPressed===false;
        evidence.restoration={status:restored?"Passed":"Failed"};
        if (Object.values(checks).every(Boolean) && restored) evidence.status="Passed";
        return evidence;
      }
      if (!executionIdentity || !contract.canary?.restoreAction?.reason || !contract.canary.restoreObservations?.length)
        throw new Error("I2 preflight requires a declared canary, explicit restore and stable restore observations");
      const required = ["attached", "ticking", "deviceEnabled", "updateMode", "time", "delivery", "consumption", "effect", ...(contract.requirePhysics === false ? [] : ["physics"])];
      if (required.some((id) => !contract.requiredChecks.includes(id))) throw new Error("Unity preflight omits required readiness/production checks");
      const beforeDriver = (await driver("GetState", [], context)).driver;
      const canaryErrors = validatePlaytestSpec({ ...spec, uiPreflight:undefined, steps: [{ id: "preflight-canary", action: contract.canary.action,
        effects: contract.canary.effects, consumption: contract.canary.consumption }] });
      if (canaryErrors.length) throw new Error(`Invalid production canary: ${canaryErrors.join("; ")}`);
      await new Promise((resolve) => setTimeout(resolve, Math.min(options.preflightSampleMs || 100, 1000)));
      const readiness = (await driver("GetState", [], context)).driver;
      const readyChecks = { attached: beforeDriver.attached === true, deviceEnabled: beforeDriver.deviceEnabled === true,
        updateMode: !!contract.expectedUpdateMode && beforeDriver.updateMode === contract.expectedUpdateMode,
        ticking: readiness.tickCount > beforeDriver.tickCount, time: readiness.frame > beforeDriver.frame && readiness.gameTime > beforeDriver.gameTime,
        physics: readiness.physicsTickCount > beforeDriver.physicsTickCount };
      if (contract.requiredChecks.some((id) => Object.hasOwn(readyChecks, id) && readyChecks[id] !== true))
        return { status: "Failed", checks: readyChecks, beforeDriver, readiness, restoration: { status: "Passed", reason: "Readiness blocked canary; no canary mutation" } };
      const before = await this.observe(spec.observations, context);
      let after, afterDriver, restoration = { status: "Failed" };
      try {
        await this.act(contract.canary.action, context);
        await new Promise((resolve) => setTimeout(resolve, Math.min(options.preflightSampleMs || 100, 1000)));
        after = await this.observe(spec.observations, context);
        afterDriver = (await driver("GetState", [], context)).driver;
      } finally {
        if (contract.canary.releaseAction) await this.act(contract.canary.releaseAction, context);
        await this.setup(contract.canary.restoreAction, context);
        const restored = await this.observe(spec.observations, context);
        const state = (await driver("GetState", [], context)).driver;
        restoration = { status: contract.canary.restoreObservations.every((id) => Object.hasOwn(before, id) && JSON.stringify(before[id]) === JSON.stringify(restored[id]))
          && state.anyKeyPressed === false ? "Passed" : "Failed", before, restored, state };
      }
      const checks = { ...readyChecks,
        delivery: afterDriver?.queuedEvents > beforeDriver.queuedEvents,
        consumption: !!contract.canary.consumption?.length && contract.canary.consumption.every((p) => evaluatePlaytestPredicate(p, before, after || {})),
        effect: !!contract.canary.effects?.length && contract.canary.effects.every((p) => evaluatePlaytestPredicate(p, before, after || {})) };
      return { status: contract.requiredChecks.every((id) => checks[id] === true) ? "Passed" : "Failed", checks, beforeDriver, afterDriver, before, after, restoration };
    },
    async stopExecution(context) {
      let recovered = false, original;
      if (options.backendOwnership) {
        original = await rpc("ainvil_backend_status", {}, context);
        if (!executionIdentity) { recovered = true; executionIdentity = context.identity; driverSession = original.owner?.driverSession; }
        const halted = await rpc("ainvil_backend_stop", {}, context);
        if (!driverSession && halted.executionQuiescent === true && halted.environmentRestored === true
          && halted.applicationStatus === "NotApplied" && !pendingMutations && !hasUncertainty()) {
          stopReceipt = halted;
          return halted;
        }
      }
      if (stopReceipt?.executionQuiescent === true && !pendingMutations && !hasUncertainty()) return stopReceipt;
      if (!executionIdentity || !driverSession) return { executionQuiescent: false, applicationStatus: "Unknown" };
      await driver("StopOperation", [executionIdentity.attemptId, driverSession], context);
      const until = Date.now() + (options.cleanupStateTimeoutMs || 1500);
      do {
        const receipt = (await driver("GetOperationState", [executionIdentity.attemptId, driverSession], context)).driver;
        if (receipt.executionQuiescent === true && !pendingMutations && !hasUncertainty()) {
          if (recovered) {
            await driver("RestoreOperation", [executionIdentity.attemptId, driverSession], context);
            if (original.owner?.wasPlaying === false) await rpc("unity_exit_play_mode", {}, context);
          }
          stopReceipt = receipt; return receipt;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      } while (Date.now() < until && !context.signal?.aborted);
      throw new Error("Operation stop/released state not observed");
    },
    async readbackExecution(context) {
      if (options.backendOwnership) {
        const state = await rpc("ainvil_backend_status", {}, context);
        return { ...state, executionQuiescent: state.executionQuiescent === true && !pendingMutations && !hasUncertainty(),
          target: { projectPath: context.identity.projectPath, operationId: context.identity.attemptId, sessionId: state.owner?.driverSession } };
      }
      if (stopReceipt?.executionQuiescent === true) return { ...stopReceipt, executionQuiescent: !pendingMutations && !hasUncertainty() };
      if (!executionIdentity) return { executionQuiescent: false, applicationStatus: "Unknown" };
      const receipt = (await driver("GetOperationState", [executionIdentity.attemptId, driverSession], context)).driver;
      return { ...receipt, executionQuiescent: receipt.executionQuiescent === true && !pendingMutations && !hasUncertainty() };
    },
    async observe(observations, context) {
      const output = {};
      for (const observation of observations) {
        if (!observation.probe || !["debugStateJson", "textValue", "objectActive", "objectExists", "componentExists", "activeScene", "editorLogErrors"].includes(observation.probe.type)) throw new Error(`Unsupported read-only probe: ${observation.name}.`);
        const result = await rpc("unity_probe_validation_observation", { observation: { name: observation.name, ...observation.probe } }, context);
        let value = result.value;
        if (typeof value === "string" && observation.probe.type === "debugStateJson") { try { value = JSON.parse(value); } catch {} }
        for (const segment of observation.valuePath?.split(".") || []) value = value?.[segment];
        if (value === undefined) throw new Error(`Observation unavailable: ${observation.name}.`);
        output[observation.name] = value;
      }
      return output;
    },
    async setup(action, context) {
      if (action.type !== "invoke") throw new Error("Setup supports explicit, reasoned invoke actions only.");
      return invoke(action, context);
    },
    async act(action, context) {
      if (action.type === "keyHold") {
        if (!options.inputDriver || !/^[a-z0-9]{1,32}$/i.test(action.key ?? "")
          || !Number.isSafeInteger(action.ms) || action.ms < 1 || action.ms > 1000)
          throw new Error("A bounded key hold needs a normal input driver.");
        const down = await this.act({ type: "keyDown", key: action.key }, context);
        await delay(action.ms, undefined, { signal: context.signal });
        const up = await this.act({ type: "keyUp", key: action.key }, context);
        return { accepted: down.accepted && up.accepted, route: down.route, mutatedState: false,
          edges: [down.driver, up.driver], holdMs: action.ms };
      }
      if (action.type === "deviceAction") {
        if (!executionIdentity || !options.inputDriver?.deviceActionMethod || typeof action.command !== "string" || action.command.length > 100)
          throw new Error("Explicit project-owned operation device driver required");
        const send = command => driver(options.inputDriver.deviceActionMethod, [executionIdentity.attemptId, driverSession, command], context);
        context.signal?.throwIfAborted();
        const down = await send(action.command);
        if (!action.releaseCommand) return down;
        // Each edge uses a separate fenced dispatch. Nothing schedules a later button-up in the game.
        const end = Math.min(context.deadlineAtMs ?? Infinity, Date.now()+2000);
        while (Date.now()<end) {
          context.signal?.throwIfAborted();
          const state=(await driver("GetState",[],context)).driver;
          if (state.uiPressed===action.pressWitness && state.operationId===executionIdentity.attemptId && state.sessionId===driverSession) {
            context.signal?.throwIfAborted();
            if (Date.now()>=end) break;
            return send(action.releaseCommand);
          }
          await new Promise(resolve=>setTimeout(resolve,20));
        }
        throw new Error("Device press not confirmed within action deadline");
      }
      if (action.type === "keyDown" || action.type === "keyUp") {
        const down = action.type === "keyDown";
        if (down) activeKeys.add(action.key); else activeKeys.delete(action.key);
        if (options.inputDriver) {
          driverTouched = true;
          return executionIdentity ? driver("SetOperationKey", [executionIdentity.attemptId, driverSession, action.key, down], context)
            : driver("SetKey", [action.key, down], context);
        }
        await rpc("unity_send_key_event", { key: action.key, eventType: down ? "down" : "up" }, context);
        return { route: "EditorEvent", accepted: true, mutatedState: false };
      }
      if (action.type === "uiEvent") {
        await rpc("unity_click_ui_button", { targetPath: action.targetPath, requireActive: true, requireInteractable: true }, context);
        return { route: "UiEvent", accepted: true, mutatedState: false };
      }
      if (action.type === "invoke") {
        await invoke(action, context);
        return { route: "DirectMethod", accepted: true, mutatedState: true };
      }
      throw new Error(`Unsupported action: ${action.type}.`);
    },
    async cleanup(context) {
      if (!identityVerified) return;
      if (options.backendOwnership && !driverSession) {
        const halted = await this.stopExecution(context);
        if (halted.executionQuiescent !== true || halted.environmentRestored !== true || halted.applicationStatus !== "NotApplied")
          throw new Error("Unstarted operation effects or restoration remain unconfirmed");
        return { status: "Passed", restored: true, applicationStatus: "NotApplied" };
      }
      if (executionIdentity) {
        await this.stopExecution(context);
        const restored = (await driver("RestoreOperation", [executionIdentity.attemptId, driverSession], context)).driver;
        if (restored.anyKeyPressed !== false || restored.environmentRestored !== true) throw new Error("Owned device restoration not observed");
        if (entered && options.exitPlayMode !== false) {
          await requestPlayMode(false, context);
        }
        return { status: "Passed", restored: true, driver: restored, globalSettingsMutated: false };
      }
      let failure;
      if (options.inputDriver && driverTouched) {
        try {
          await driver("ReleaseAll", [], context);
          const until = Date.now() + (options.cleanupStateTimeoutMs || 1500);
          while (true) {
            const state = await driver("GetState", [], context);
            if (state.driver.anyKeyPressed === false) break;
            if (Date.now() >= until || state.driver.anyKeyPressed === undefined) throw new Error("Released input state was not observed.");
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
        } catch (error) { failure = error; }
      }
      else for (const key of activeKeys) { try { await rpc("unity_send_key_event", { key, eventType: "up" }, context); } catch (error) { failure = error; } }
      activeKeys.clear();
      if (entered && options.exitPlayMode !== false) { try { await requestPlayMode(false, context); } catch (error) { failure = error; } }
      if (failure) throw failure;
    }
  };
}
