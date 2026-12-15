# Project UI Grammar

Status: Proposed

## Information and composition

- Screen purpose, primary decision, reading order and supporting information:
- HUD / inventory / modal layout families and density:
- Safe area, reference units, scale, alignment and pixel-art constraints:
- Repeated patterns that serve the gameplay (slots, rows, instruments):

## Intuitive game UI and familiar patterns

Use [Game UI/UX Goals](../docs/Game_UIUX_Goals.ko.md) for game surfaces.

- Primary action and visible affordance before reading long explanations:
- Stable slots/meters/map symbols/navigation conventions and comparable-game sources:
- Contextual input glyph plus short action label; actual remapping and device transitions:
- Selection/focus, unavailable/waiting state and immediate result feedback:
- Text removed, meaning preserved, optional details and accessible alternatives:
- Exceptions to familiar conventions and first-use learning/observation criteria:

Do not substitute unfamiliar icons for explanations, depend on color alone, or declare intuitiveness
from reduced word count. Record observed discovery, errors, help requests and result comprehension.

## Design system and assets

- Design system ID/version and authoritative token/asset documents:
- Primitive -> semantic -> component token roles:
- Sprite GUID/path, 9-slice border, PPU and filtering rules:
- Font/TMP assets, CJK coverage and fallback policy:
- Material effects and supported/baked/custom/unsupported mappings:

## State and interaction

- Required normal/hover/pressed/selected/focused/disabled states per component:
- Loading/empty/error states where applicable:
- Navigation, default focus, return focus, pointer/gamepad transition:
- Action labels and domain-specific copy:

## Synchronization

Preserve element IDs, explicit bindings/overrides and the last synchronized snapshot.
Compare Base / Authoring / Unity per property. Require review for concurrent conflicts,
deletion, duplicate IDs and object-identity changes. Missing unsupported properties are not deletions.
Matching literal values never create token bindings.

## Quality review

Separate objective contract violations from aesthetic suggestions. Record Finding -> Task -> changed
artifacts -> later evidence. Use the project's intent to justify choices rather than imposing one
universal font, palette, card layout or ornament blacklist.
