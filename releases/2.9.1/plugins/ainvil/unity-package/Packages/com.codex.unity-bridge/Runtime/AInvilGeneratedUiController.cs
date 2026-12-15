using System;
using UnityEngine;
using UnityEngine.UI;

namespace Codex.UnityBridge
{
    /// <summary>
    /// Runtime interaction surface for UI hierarchies generated from an AInvil UI Layout.
    /// IDs are serialized so Button persistent listeners remain deterministic in Play Mode.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class AInvilGeneratedUiController : MonoBehaviour
    {
        [SerializeField] private string initialScreenId;
        [SerializeField] private string[] screenIds = Array.Empty<string>();
        [SerializeField] private GameObject[] screens = Array.Empty<GameObject>();
        [SerializeField] private string[] elementIds = Array.Empty<string>();
        [SerializeField] private GameObject[] elements = Array.Empty<GameObject>();
        [SerializeField, TextArea(3, 12)] private string sourceLayoutJson;
        [SerializeField, TextArea(3, 12)] private string sourceDesignJson;

        public string SourceLayoutJson => sourceLayoutJson;
        public string SourceDesignJson => sourceDesignJson;
        public void ConfigureSourceDesign(string json) { sourceDesignJson = json ?? string.Empty; }

        public void Configure(
            string initialId,
            string[] configuredScreenIds,
            GameObject[] configuredScreens,
            string[] configuredElementIds,
            GameObject[] configuredElements,
            string configuredSourceLayoutJson = "")
        {
            initialScreenId = initialId;
            screenIds = configuredScreenIds ?? Array.Empty<string>();
            screens = configuredScreens ?? Array.Empty<GameObject>();
            elementIds = configuredElementIds ?? Array.Empty<string>();
            elements = configuredElements ?? Array.Empty<GameObject>();
            sourceLayoutJson = configuredSourceLayoutJson ?? string.Empty;
        }

        private void Awake()
        {
            if (!string.IsNullOrWhiteSpace(initialScreenId))
            {
                ShowScreen(initialScreenId);
            }
        }

        public void ShowScreen(string screenId)
        {
            for (var i = 0; i < screens.Length; i++)
            {
                if (screens[i] != null)
                {
                    screens[i].SetActive(i < screenIds.Length && screenIds[i] == screenId);
                }
            }
        }

        public void ToggleElement(string elementId)
        {
            var target = FindElement(elementId);
            if (target != null)
            {
                target.SetActive(!target.activeSelf);
            }
        }

        public void ShowElement(string elementId)
        {
            var target = FindElement(elementId);
            if (target != null)
            {
                target.SetActive(true);
            }
        }

        public void HideElement(string elementId)
        {
            var target = FindElement(elementId);
            if (target != null)
            {
                target.SetActive(false);
            }
        }

        public void SetElementText(string payload)
        {
            var separator = payload.IndexOf('\n');
            if (separator < 0)
            {
                return;
            }

            var elementId = payload.Substring(0, separator);
            var value = payload.Substring(separator + 1);
            var target = FindElement(elementId);
            if (target == null)
            {
                return;
            }

            var legacyText = target.GetComponent<Text>() ?? target.GetComponentInChildren<Text>(true);
            if (legacyText != null)
            {
                legacyText.text = value;
                return;
            }

            foreach (var component in target.GetComponentsInChildren<Component>(true))
            {
                var property = component.GetType().GetProperty("text");
                if (property != null && property.CanWrite && property.PropertyType == typeof(string))
                {
                    property.SetValue(component, value, null);
                    return;
                }
            }
        }

        public void SetElementValue(string payload)
        {
            var separator = payload.IndexOf('\n');
            if (separator < 0) return;
            var target = FindElement(payload.Substring(0, separator));
            if (target == null || !float.TryParse(payload.Substring(separator + 1), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var value)) return;
            var slider = target.GetComponent<Slider>();
            if (slider != null) slider.value = value;
            var toggle = target.GetComponent<Toggle>();
            if (toggle != null) toggle.isOn = value > 0.5f;
            var dropdown = target.GetComponent<Dropdown>();
            if (dropdown != null) dropdown.value = Mathf.RoundToInt(value);
        }

        public void SetElementInteractable(string payload)
        {
            var separator = payload.IndexOf('\n');
            if (separator < 0) return;
            var target = FindElement(payload.Substring(0, separator));
            if (target == null) return;
            var selectable = target.GetComponent<Selectable>();
            if (selectable != null && bool.TryParse(payload.Substring(separator + 1), out var value)) selectable.interactable = value;
        }

        public void ExecuteInteraction(string action, string targetScreenId, string targetElementId, string value)
        {
            switch (action)
            {
                case "Navigate": ShowScreen(targetScreenId); break;
                case "ToggleVisibility": ToggleElement(targetElementId); break;
                case "SetVisible": ShowElement(targetElementId); break;
                case "SetHidden": HideElement(targetElementId); break;
                case "SetText": SetElementText(targetElementId + "\n" + value); break;
                case "SetValue": SetElementValue(targetElementId + "\n" + value); break;
                case "SetInteractable": SetElementInteractable(targetElementId + "\n" + value); break;
            }
        }

        public bool TryGetScreen(string id, out GameObject screen)
        {
            for (var i = 0; i < screenIds.Length && i < screens.Length; i++)
                if (screenIds[i] == id) { screen = screens[i]; return screen != null; }
            screen = null;
            return false;
        }

        public bool TryGetElement(string id, out GameObject element)
        {
            element = FindElement(id);
            return element != null;
        }

        public string GetUiDebugState()
        {
            var activeScreen = string.Empty;
            for (var i = 0; i < screens.Length; i++)
            {
                if (screens[i] != null && screens[i].activeInHierarchy)
                {
                    activeScreen = i < screenIds.Length ? screenIds[i] : screens[i].name;
                    break;
                }
            }

            return JsonUtility.ToJson(new UiDebugState
            {
                activeScreenId = activeScreen,
                screenCount = screens.Length,
                elementCount = elements.Length
            });
        }

        private GameObject FindElement(string elementId)
        {
            for (var i = 0; i < elementIds.Length && i < elements.Length; i++)
            {
                if (elementIds[i] == elementId)
                {
                    return elements[i];
                }
            }
            return null;
        }

        [Serializable]
        private sealed class UiDebugState
        {
            public string activeScreenId;
            public int screenCount;
            public int elementCount;
        }
    }
}
