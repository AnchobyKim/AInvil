# Bounded Playtest Harness

Requirements: `REQ-AINVIL-PLAY-001` through `REQ-AINVIL-PLAY-004`.

`core/playtest-harness.mjs` exports `validatePlaytestSpec`, `evaluatePlaytestPredicate`, and `runPlaytest(spec, adapter, options)`. It uses no LLM or external decision service.

## Contract

The adapter supplies `begin`, `observe`, `setup`, `act`, and `cleanup`. `begin` must establish project identity, clean compilation and observed Play Mode. Observations are named, explicit probes. Steps declare an action, effect predicates, and (for PlayerInput) fresh consumption predicates.

The runner separates reasoned setup mutations from measured gameplay, records before/after values and actions, enforces run/step/stall timeouts, passes AbortSignals to adapters, bounds trace size, and always attempts cleanup. An adapter must honor cancellation to avoid late side effects after timeout. A cleanup failure revokes success.

Outcomes are `Passed`, `Failed`, `Blocked`, and `Inconclusive`. A stuck controller or missing observation is not proof of a product defect. A separately observed visual contradiction can fail the authored visual criterion. Visual review receives the adapter and cancellation signal, not the expected claim; the runner evaluates authored visual assertions afterward. No model is automatically called for visual review.

## Player Input Proof

PlayerInput requires:

- An accepted `VirtualDevice`, `InputAction`, or `PhysicalDevice` route.
- A new positive production consumption witness (`changed`, positive `deltaGte`/`deltaEquals`).
- An independent gameplay effect probe, not UI text.
- No direct state mutation during the measured action.
- Successful input release and cleanup.

Probe roles are authored instrumentation contracts. Review them against production code; a self-labelled counter is not independently certified by the runner. Virtual-device verification does not prove real keyboard hardware, OS focus, target-device behavior or usability.

`RuntimeState` may use explicit direct methods and UI events. Its reports never claim player-input verification.

## Unity Adapter

`createUnityPlaytestAdapter({ unityUrl, expectedProjectPath, enterPlayMode, inputDriver, exitPlayMode })` uses the existing HTTP/RPC Bridge protocol. It checks compile state and project identity before running. Unknown compile status is blocked. Available observation types match the Bridge's read-only validation probes.

`keyDown`/`keyUp` use Editor events without a configured driver; those cannot pass PlayerInput. `uiEvent` invokes a Unity UI event, and `invoke` is explicitly a direct measured mutation. With `inputDriver.targetPath`, keyboard actions invoke the optional `Codex.UnityBridge.InputSystem.AInvilVirtualInputDriver` and use Input System virtual device events. Configure the component on a test/debug object in the consuming project; it is not automatically inserted into user scenes.

The optional `Runtime/InputSystem` assembly is enabled only when the Input System package is installed. Its receipt confirms device-event queuing only. Project-specific production consumption and effect probes are still required. It owns and removes only its own keyboard device.

The driver's per-component session ID guards continuation. Continuation is accepted only in the same specification/project/live session; a scene reset or domain reload changes the driver identity. An adapter with no trusted live session ID cannot resume.

## Validation

```powershell
node --test plugins/ainvil/tests/playtest-harness.test.mjs
```

Tests exercise disconnected binding behavior, false UI feedback, unsupported input routes, setup bypass, mutation rejection, timeout cancellation, cleanup failure, visual contradictions and the actual Bridge HTTP message format against a local fixture server.

`tests/fixtures/playtest-unity` contains a minimal real Unity Play Mode fixture. Its production `InputAction` consumer increments an input count and independently changes gameplay state in Update. Connected E and disconnected Q bindings distinguish actual delivery from queued-event receipts; release checks confirm held-input cleanup. The fixture runs in a newly created temporary Unity project, not the user's existing scenes.
