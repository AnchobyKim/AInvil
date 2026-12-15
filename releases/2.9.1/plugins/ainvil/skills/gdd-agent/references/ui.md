# GDD Agent · Ui

## UI Planning

Create or update a UI Spec when a feature requires more detail than a Scene Blueprint `Required UI` row can express.

- For game UI, read `docs/Game_UIUX_Goals.ko.md` and apply the confirmed clarity goal: communicate actions, state and results visually before long explanations; favor familiar patterns from comparable real games. Record sources and adaptation reasons. Preserve necessary short labels, values, consequential information and accessible help; unfamiliar icons alone do not establish clarity.
- Include first-use comprehension criteria and an observation plan in the UI Spec. Treat AI critique as auxiliary and leave player intuitiveness unvalidated until target-player evidence exists.
- Use the data-first UI Creator diagnostics, sourced patterns, bounded direction context and typed partial patches for routine design iteration. Keep authoring UX/profile data separate from Unity observations. Do not require screenshot/vision loops for routine checks or promote measured contract conformance to aesthetic/player-comprehension certification. See `docs/AInvil_Dynamic_UI_Creator.md`.
- Preserve `FEAT-*`, `REQ-*`, `TASK-*`, and `AC-*` links on screens, elements, and interactions.
- Distinguish Unity scenes from UI screens and overlays. Use stable `UI-SCREEN-*` and `UI-ELEMENT-*` IDs.
- Define coordinates relative to the parent from the top-left at the document reference resolution.
- Define default visibility, interactivity, layer order, text/content intent, visual states, navigation, and state-changing actions.
- Define safe-area insets/constraints, anchor preset behavior, target-device previews, localization, accessibility, and input-focus expectations when relevant.
- Use only schema-supported controls and actions unless the UI Spec explicitly marks a custom Unity component and its implementation/validation owner.
- Keep unconfirmed art direction and copy marked `Proposed` or `Temporary Placeholder`.
- Use the Dynamic UI Creator for a machine-valid preview when useful, but do not treat a browser preview as Unity or Play Mode validation.
