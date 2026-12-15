using UnityEngine;

namespace Codex.UnityBridge
{
    [DisallowMultipleComponent]
    public sealed class AInvilUiInteractionRelay : MonoBehaviour
    {
        [SerializeField] private AInvilGeneratedUiController controller;
        [SerializeField] private string action;
        [SerializeField] private string targetScreenId;
        [SerializeField] private string targetElementId;
        [SerializeField] private string configuredValue;

        public void Configure(AInvilGeneratedUiController owner, string configuredAction, string screenId, string elementId, string value)
        {
            controller = owner;
            action = configuredAction ?? "None";
            targetScreenId = screenId ?? string.Empty;
            targetElementId = elementId ?? string.Empty;
            configuredValue = value ?? string.Empty;
        }

        public void HandleClick() => Execute(configuredValue);
        public void HandleToggle(bool value) => Execute(value.ToString());
        public void HandleSlider(float value) => Execute(value.ToString(System.Globalization.CultureInfo.InvariantCulture));
        public void HandleInput(string value) => Execute(value);
        public void HandleDropdown(int value) => Execute(value.ToString(System.Globalization.CultureInfo.InvariantCulture));

        private void Execute(string runtimeValue)
        {
            if (controller != null) controller.ExecuteInteraction(action, targetScreenId, targetElementId, string.IsNullOrEmpty(configuredValue) ? runtimeValue : configuredValue);
        }
    }
}
