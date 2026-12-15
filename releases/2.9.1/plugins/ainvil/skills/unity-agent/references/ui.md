# Unity Agent · Ui

## UI Layout Application

When an implementation-ready UI Spec and valid `ui_layout.json` exist:

For routine iteration use the data-first Creator host described in `docs/AInvil_Dynamic_UI_Creator.md`.
`unity_observe_ui_layout` reads final bounds/text/state/navigation without images; `unity_sync_ui_layout`
requires selected project, session and revision guards. Prefer in-place scalar updates. Structural rebuild
must be explicit and scoped to the generated root. Keep measured/transient state separate from normal
authoring values, preserve UX/profile metadata, and capture a synchronization base only after readback
postconditions pass. Unknown glyphs, visual occlusion and gameplay input remain separate checks.

1. Validate the document with `scripts/validate-ui-layout.mjs` or equivalent schema/semantic validation.
2. Confirm the target Unity scene, Canvas parent, reference resolution, UI framework, requirements, tasks, and acceptance criteria.
3. Inspect the existing Canvas and generated UI root before applying.
4. Use `unity_apply_ui_layout` to create or replace only the named generated root. Do not delete unrelated user-authored UI.
5. Preserve `UI-SCREEN-*` and `UI-ELEMENT-*` IDs as GameObject names so traceability and Input Agent targets remain stable.
6. Record TextMeshPro fallback warnings, missing sprites, unsupported interaction wiring, responsive/Safe Area behavior, and placeholder visuals.
7. Check hierarchy, compile status, and console errors before handing supported Selectable interactions to Input Agent.
8. When Unity-authored RectTransform, hierarchy, text, value, visibility, or ordering changes must return to design, use `unity_export_ui_layout`, validate the returned layout, and re-import it into the Dynamic UI Creator. Preserve its original interaction and traceability metadata.

The layout supports `Panel`, `Image`, `Text`, `Button`, `Toggle`, `Slider`, `InputField`, `Dropdown`, and `ScrollView`. Persistent runtime actions are wired through `AInvilUiInteractionRelay`: `Navigate`, `ToggleVisibility`, `SetVisible`, `SetHidden`, `SetText`, `SetValue`, and `SetInteractable`. Safe-area-constrained roots use `AInvilSafeAreaFitter`.
