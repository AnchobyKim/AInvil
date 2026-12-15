# UI Spec: {{FeatureName}}

## Document Authority

- This UI Spec translates confirmed GDD, System Design, Technical Design, and Feature Spec requirements into screen, element, layout, and interaction requirements.
- `ui_layout.json` is the machine-editable representation of this document. When they disagree, resolve the conflict against the higher-authority documents before implementation.
- Unity Scene Blueprints and implementation artifacts consume this spec; they do not redefine player-facing UI behavior.

## Traceability

- Feature IDs:
- Requirement IDs:
- Task IDs:
- Acceptance IDs:
- Related GDD sections:
- Related Feature Specs:
- Related Scene Blueprints:
- Status: Planned

## Game UI/UX Goals and Pattern References

For game surfaces, follow [Game UI/UX Goals](../docs/Game_UIUX_Goals.ko.md): players should
recognize available actions, current state and results through visual structure and feedback before
reading long explanations. Prefer established patterns from comparable games and reduce explanatory
copy while preserving short action labels, essential values, consequences and accessible alternatives.

- Primary player task and intended first action:
- Visual signals for availability, selection/focus, unavailable/waiting state and action result:
- Always-visible information versus contextual prompts and optional details:
- Explanation removed/replaced, retained text and reason; keyboard/gamepad/touch help access:
- Reference game, version/platform, screen, source URL, observed pattern and adaptation rationale:
- Familiar convention retained; deliberate exception and first-use learning plan:
- First-use validation: target players, task, time window, success/error/help criteria agreed before testing:
- Observation evidence and status: Not Checked. AI review is auxiliary, not proof of player comprehension.
- Default checks: Creator data diagnostics and Unity measured readback; include source hash, element IDs,
  rule results, measurement environment and unknowns. Repeated screenshots are not required.

Link project requirements/tasks/acceptance criteria to the policy's REQ-UIUX-CLARITY-001 through
004; reuse existing project IDs. Include BDD cases for visual feedback, reference rationale,
preserved meaning/accessibility and first-use observation before claiming this goal is validated.

## Display Contract

| field | value |
| --- | --- |
| Reference resolution | 1920 x 1080 |
| Scale mode | Scale With Screen Size |
| Match width or height | 0.5 |
| Coordinate origin | Top-left |
| Safe area policy | Keep critical controls inside platform safe area |
| Safe area insets | Left 0 / Right 0 / Top 0 / Bottom 0 at reference resolution |
| Device previews | Reference, desktop, phone portrait, phone landscape |
| UI framework | Unity uGUI; TextMeshPro preferred when available |

## Screen Flow

| screen id | name | kind | Unity scene | initial | entry trigger | exit trigger |
| --- | --- | --- | --- | --- | --- | --- |
| UI-SCREEN-MAIN | Main | Screen | SCENE-Gameplay | Yes | Scene loaded | Navigate away |

## Elements

| element id | screen id | parent id | type | name | x | y | width | height | anchor preset | safe area | z | content | default state | requirement |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- | ---: | --- | --- | --- |
| UI-ELEMENT-TITLE | UI-SCREEN-MAIN |  | Text | Title | 64 | 48 | 480 | 72 | TopLeft | Yes | 10 | Title | Visible | REQ-UI-001 |

Coordinates are relative to the element's parent in reference-resolution pixels. `x` and `y` measure from the parent's top-left corner.

## Visual States

| element id | state | background | foreground | opacity | sprite/font | notes |
| --- | --- | --- | --- | ---: | --- | --- |
| UI-ELEMENT-TITLE | Default | Transparent | #FFFFFF | 1 | Project default |  |

## Interactions

| interaction id | source element | trigger | action | target screen/element | value | requirement | acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- |
| UI-INTERACTION-START | UI-ELEMENT-START | Click | Navigate | UI-SCREEN-GAMEPLAY |  | REQ-UI-001 | AC-UI-001 |

Supported element types are `Panel`, `Image`, `Text`, `Button`, `Toggle`, `Slider`, `InputField`, `Dropdown`, and `ScrollView`. Supported actions are `None`, `Navigate`, `ToggleVisibility`, `SetVisible`, `SetHidden`, `SetText`, `SetValue`, and `SetInteractable`.

## Data Bindings

| binding id | element id | source | format | fallback | update event |
| --- | --- | --- | --- | --- | --- |

## Unity Mapping

| UI id | Unity scene | hierarchy path | component/prefab | implementation status | validation |
| --- | --- | --- | --- | --- | --- |
| UI-SCREEN-MAIN | SCENE-Gameplay | /Canvas/AInvilUI/UI-SCREEN-MAIN | RectTransform | Planned | Not Checked |

## Non-Functional Requirements

- Localization: Production text must use the project's localization strategy when localization is in scope.
- Accessibility: Critical information must not rely on color alone.
- Platform: Pointer, keyboard/gamepad focus, touch target size, and safe area requirements must match target platforms.
- Performance: Avoid unnecessary layout rebuilds and per-frame UI allocations.

## Acceptance Criteria

### AC-UI-001

```gherkin
Given the UI screen is visible
When the player activates the configured control
Then the specified UI action occurs and the resulting state matches this UI Spec
```

## Validation Plan

| check id | acceptance id | method | expected | status |
| --- | --- | --- | --- | --- |
| CHECK-UI-001 | AC-UI-001 | Dynamic UI Creator preview | Interaction reaches the expected screen or element state. | Not Checked |
| CHECK-UI-002 | AC-UI-001 | Unity hierarchy inspection | RectTransform values and layer order match `ui_layout.json`. | Not Checked |
| CHECK-UI-003 | AC-UI-001 | Play Mode UI input | The configured Selectable event produces the expected runtime state. | Not Checked |
| CHECK-UI-004 | AC-UI-001 | Unity export and browser re-import | IDs, hierarchy, geometry, values, order, and interactions survive the round trip. | Not Checked |
| CHECK-UI-005 | Project UI clarity criteria | Local UI data diagnostics and Unity readback | Boundaries, text overflow, declared states and supported navigation checks report errors/unknowns separately; no screenshot or model call required. | Not Checked |
