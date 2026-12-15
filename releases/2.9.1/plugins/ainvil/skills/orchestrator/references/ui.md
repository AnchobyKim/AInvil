# AInvil Orchestrator · Ui

## Dynamic UI Production Workflow

When detailed game UI is in scope, coordinate this additive path:

```text
Feature Spec -> UI Spec -> ui_layout.json -> Dynamic UI Creator preview
  <-> unity_apply_ui_layout / unity_export_ui_layout -> Compile/Inspection -> Input Agent Play Mode validation
```

- Route screen flow, element purpose, layout requirements, supported interactions, UI acceptance criteria, accessibility, localization, and platform rules to GDD Agent.
- Treat `schemas/ui_layout.schema.json` as the interchange contract and `templates/ui_spec.md` as the human-readable source document.
- Treat `ui-creator/` as a client tool, not a specialist agent or a new source-of-truth layer.
- Route Unity application and hierarchy synchronization to Unity Agent.
- Route actual Button, Toggle, Slider, InputField, Dropdown, navigation, visibility, value/text, focus/input, responsive, safe-area, and Play Mode behavior to Input Agent.
- Keep HTML preview validation distinct from Unity validation. Preview success is `Static Analysis` at most.
