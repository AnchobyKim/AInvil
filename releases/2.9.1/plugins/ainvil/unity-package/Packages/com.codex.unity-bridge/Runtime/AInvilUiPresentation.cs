using System;
using System.Reflection;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace Codex.UnityBridge
{
    // REQ-AINVIL2-TOKEN/UI-001: authored interaction states, independent of TMP assembly availability.
    [DisallowMultipleComponent]
    public sealed class AInvilUiPresentation : MonoBehaviour, IPointerEnterHandler, IPointerExitHandler,
        IPointerDownHandler, IPointerUpHandler, ISelectHandler, IDeselectHandler
    {
        [Serializable] public sealed class VisualState
        {
            public string name;
            public Color background = Color.white;
            public Color text = Color.white;
            public float fontSize = 24;
            public float opacity = 1;
            public Sprite sprite;
        }
        [SerializeField] private VisualState[] states = Array.Empty<VisualState>();
        private bool hovered, pressed, focused;
        private string current;
        public VisualState[] States => states;
        public string CurrentState => current ?? "normal";
        public void Configure(VisualState[] values) { states = values ?? Array.Empty<VisualState>(); current = null; Refresh(); }
        public void OnPointerEnter(PointerEventData data) { hovered = true; Refresh(); }
        public void OnPointerExit(PointerEventData data) { hovered = false; pressed = false; Refresh(); }
        public void OnPointerDown(PointerEventData data) { pressed = true; Refresh(); }
        public void OnPointerUp(PointerEventData data) { pressed = false; Refresh(); }
        public void OnSelect(BaseEventData data) { focused = true; Refresh(); }
        public void OnDeselect(BaseEventData data) { focused = false; pressed = false; Refresh(); }
        private void OnEnable() { current = null; Refresh(); }
        private void LateUpdate() { Refresh(); }
        private void Refresh()
        {
            var selectable = GetComponent<Selectable>();
            var toggle = GetComponent<Toggle>();
            var state = selectable != null && !selectable.IsInteractable() ? "disabled" : pressed ? "pressed" : focused ? "focused" : hovered ? "hover" : toggle != null && toggle.isOn ? "selected" : "normal";
            if (state == current) return;
            current = state;
            var visual = Array.Find(states, value => value != null && value.name == state) ?? Array.Find(states, value => value != null && value.name == "normal");
            if (visual == null) return;
            var image = GetComponent<Image>();
            if (image != null) { image.color = new Color(visual.background.r, visual.background.g, visual.background.b, visual.background.a * visual.opacity); image.sprite = visual.sprite; }
            foreach (var component in GetComponentsInChildren<Component>(true))
            {
                if (component == null || component.gameObject != gameObject && component.transform.parent != transform) continue;
                var textColor = new Color(visual.text.r, visual.text.g, visual.text.b, visual.text.a * visual.opacity);
                if (component is Text legacy) { legacy.color = textColor; legacy.fontSize = Mathf.RoundToInt(visual.fontSize); }
                else if (component.GetType().Name == "TextMeshProUGUI")
                {
                    Set(component, "color", textColor); Set(component, "fontSize", visual.fontSize);
                }
            }
        }
        private static void Set(Component component, string name, object value)
        {
            var property = component.GetType().GetProperty(name, BindingFlags.Instance | BindingFlags.Public);
            if (property != null && property.CanWrite) property.SetValue(component, value, null);
        }
    }
}
