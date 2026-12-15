#if UNITY_EDITOR || DEVELOPMENT_BUILD
using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.LowLevel;
using UnityInputSystem = UnityEngine.InputSystem.InputSystem;

namespace Codex.UnityBridge.InputSystem
{
    /// <summary>
    /// Optional test device adapter. Device acceptance is not proof that gameplay consumed an input.
    /// Observe the production controller's input witness and an independent gameplay effect.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class AInvilVirtualInputDriver : MonoBehaviour
    {
        private Keyboard keyboard;
        private KeyboardState state;
        private int queuedEvents;
        private readonly string sessionId = Guid.NewGuid().ToString("N");
        private string operationId;
        private bool operationStopped, operationCreatedDevice, operationRestored;
        private int tickCount, physicsTickCount;
        private int inputUpdateCount, stopInputUpdate;
        private Keyboard previousKeyboard;
        private readonly HashSet<string> stoppedOperations = new HashSet<string>();

        public object BeginOperation(string id, string expectedSession)
        {
            if (expectedSession != sessionId || string.IsNullOrEmpty(id) || stoppedOperations.Contains(id))
                throw new InvalidOperationException("Stale/stopped execution operation.");
            if (operationId != null && operationId != id && !operationStopped)
                throw new InvalidOperationException("Another operation owns this driver.");
            if (operationId == id && !operationStopped) return Receipt();
            if (stoppedOperations.Count >= 1024) throw new InvalidOperationException("Driver operation history limit reached.");
            operationId = id; operationStopped = false; operationRestored = false;
            previousKeyboard = Keyboard.current;
            operationCreatedDevice = keyboard == null || !keyboard.added;
            EnsureDevice();
            return Receipt();
        }

        private void CheckOperation(string id, string expectedSession, bool active)
        {
            if (expectedSession != sessionId || operationId != id || (active && (operationStopped || stoppedOperations.Contains(id))))
                throw new InvalidOperationException("Execution operation does not own the driver.");
        }

        public object SetOperationKey(string id, string expectedSession, string keyName, bool pressed)
        {
            CheckOperation(id, expectedSession, true);
            return SetKey(keyName, pressed);
        }

        public object StopOperation(string id, string expectedSession)
        {
            CheckOperation(id, expectedSession, false);
            if (operationStopped) return Receipt();
            // Revoke before queuing release: delayed commands cannot resume this ID.
            stoppedOperations.Add(id); operationStopped = true; stopInputUpdate = inputUpdateCount;
            ReleaseAll();
            return Receipt();
        }

        public object GetOperationState(string id, string expectedSession)
        {
            CheckOperation(id, expectedSession, false);
            return Receipt();
        }

        public object RestoreOperation(string id, string expectedSession)
        {
            CheckOperation(id, expectedSession, false);
            if (!OperationQuiescent()) throw new InvalidOperationException("Observe processed release before restoring environment.");
            if (operationCreatedDevice && keyboard != null && keyboard.added)
            {
                UnityInputSystem.RemoveDevice(keyboard); keyboard = null;
            }
            if (previousKeyboard != null && previousKeyboard.added && (Keyboard.current == keyboard || operationCreatedDevice)) previousKeyboard.MakeCurrent();
            operationRestored = (operationCreatedDevice ? keyboard == null || !keyboard.added : true) && Keyboard.current == previousKeyboard;
            return Receipt();
        }

        private void Update() { tickCount++; }
        private void FixedUpdate() { physicsTickCount++; }
        private void OnEnable() { UnityInputSystem.onAfterUpdate += AfterInputUpdate; }
        private void AfterInputUpdate() { inputUpdateCount++; }
        private bool OperationQuiescent()
        {
            return operationStopped && (keyboard == null || !keyboard.added || (inputUpdateCount > stopInputUpdate && !keyboard.anyKey.isPressed));
        }

        public object SetKey(string keyName, bool pressed)
        {
            if (!Application.isPlaying) throw new InvalidOperationException("Play Mode is required.");
            if (!Enum.TryParse(keyName, true, out Key key) || key == Key.None || !Enum.IsDefined(typeof(Key), key))
                throw new ArgumentException("Use a Unity Input System Key name, e.g. W, Space or Enter.");
            EnsureDevice();
            state.Set(key, pressed);
            UnityInputSystem.QueueStateEvent(keyboard, state);
            queuedEvents++;
            return Receipt();
        }

        public object ReleaseAll()
        {
            if (keyboard != null && keyboard.added)
            {
                state = new KeyboardState();
                UnityInputSystem.QueueStateEvent(keyboard, state);
                queuedEvents++;
            }
            return Receipt();
        }

        public object GetState()
        {
            return Receipt();
        }

        private void EnsureDevice()
        {
            if (keyboard == null || !keyboard.added)
                keyboard = UnityInputSystem.AddDevice<Keyboard>("AInvilPlaytestKeyboard");
        }

        private object Receipt()
        {
            return new InputReceipt
            {
                accepted = true,
                route = "VirtualDevice",
                queuedEvents = queuedEvents,
                devicePresent = keyboard != null && keyboard.added,
                playerInputVerified = false,
                anyKeyPressed = keyboard != null && keyboard.added && keyboard.anyKey.isPressed,
                sessionId = sessionId,
                operationId = operationId, executionQuiescent = OperationQuiescent(),
                executionProtocol = "1.0.0", environmentRestored = operationRestored,
                attached = isActiveAndEnabled, deviceEnabled = keyboard != null && keyboard.added && keyboard.enabled,
                updateMode = UnityInputSystem.settings.updateMode.ToString(), tickCount = tickCount,
                physicsTickCount = physicsTickCount, frame = Time.frameCount, gameTime = Time.time
            };
        }

        private void OnDisable()
        {
            UnityInputSystem.onAfterUpdate -= AfterInputUpdate;
            operationStopped = true;
            if (operationId != null) stoppedOperations.Add(operationId);
            if (keyboard == null || !keyboard.added) return;
            UnityInputSystem.RemoveDevice(keyboard);
            keyboard = null;
            state = new KeyboardState();
        }

        [Serializable]
        public sealed class InputReceipt
        {
            public bool accepted;
            public string route;
            public int queuedEvents;
            public bool devicePresent;
            public bool playerInputVerified;
            public bool anyKeyPressed;
            public string sessionId;
            public string operationId;
            public string executionProtocol;
            public bool environmentRestored;
            public bool executionQuiescent, attached, deviceEnabled;
            public string updateMode;
            public int tickCount, physicsTickCount, frame;
            public float gameTime;
        }
    }
}
#endif
