# AInvil Dynamic UI Creator

## Purpose

The Dynamic UI Creator turns a requirement-backed UI Spec into an editable browser preview and a machine-valid layout that Unity Agent can apply to uGUI.

Game surfaces follow the confirmed [Game UI/UX Goals](Game_UIUX_Goals.ko.md): visual recognition
of actions/state/results, minimal explanatory copy and familiar real-game patterns with source rationale.
The UI templates and shared UX/onboarding/art-direction review checklists carry this policy.
Creator preview and contract validation do not establish first-use player comprehension.

```text
Feature Spec
  -> templates/ui_spec.md
  -> schemas/ui_layout.schema.json
  -> ui-creator/index.html
  -> unity_apply_ui_layout
  <-> unity_export_ui_layout
  -> Unity inspection / compile
  -> Input Agent Play Mode validation
```

## Open the Editor

### Data-first design and Unity connection

Open **UI diagnostics** for intent editing, a project profile, sourced pattern insertion, local
checks, repair-context export and typed patch preview/apply/undo. All local checks run without
model calls or image inputs. Findings distinguish errors, warnings, design suggestions and unknowns.
Component roles and action references are declarations; gameplay handlers must still be wired.

To use the existing Unity RPC backend through a same-origin loopback host:

```powershell
node plugins/ainvil/scripts/serve-ui-creator.mjs --project "E:\YourUnityProject"
```

Open the printed URL, choose **UI diagnostics → Connect**, enter the exact generated root path,
then **Read Unity**. Use **Create a new generated root** only for initial creation. Subsequent
**Apply & read back** operations require a synchronization base and the current Unity revision.
Unresolved Unity-only/concurrent changes must first go through the existing Design system merge UI.
Scalar updates preserve GameObject identities. New elements, changed hierarchy, controls or screen
configuration require explicitly allowing a generated-root rebuild. A failed update rolls back its
Unity Undo group; a failed postcondition does not establish a new base. No scene save is implicit.

The canonical Unity package must include `unity_observe_ui_layout` and `unity_sync_ui_layout`.
The host uses `UNITY_BRIDGE_URL` (default `http://127.0.0.1:17777/rpc`), verifies physical project
identity, serializes operations, and requires a same-origin session token. An old or disconnected
backend produces an error; no fallback claims a successful Unity connection.

Authoring UX/profile data is retained in the authoring bundle and in Unity source metadata. Final
screen bounds, clip intersections, text overflow, font paths and navigation are separate readback
data, not replacements for authored geometry. Inactive elements, unknown glyph fallback and visual
quality remain unverified. Screen-space bounds/mask AABBs do not prove actual shader occlusion.

**Project document** loads/saves the full bundle in a selected project's `.ui-bundle.json` file.
Enter a project-relative path whose parent folder already exists. Initial creation is explicit and
never overwrites a file. Existing files require the hash returned by Load; stale saves are rejected.
These are optimistic file guards, not a filesystem-wide lock against unrelated external writers.
Bundle persistence and Unity synchronization have separate statuses. The authoring bundle belongs
in Git; autosave in local storage and generated measurements do not replace that source document.

Four new contracts are `ui_ux_sidecar`, `ui_design_profile`, `ui_patch` and `ui_observation` schemas.
Core APIs live in `ui-ux.mjs`, `ui-design-context.mjs` and `ui-sync.mjs`. Platform automation actions:
`ui-diagnose`, `ui-patch`, `ui-repair-context`, `ui-pattern-search`, `ui-pattern-insert`,
`ui-direction-context`, and `ui-repair-run`. Patch/repair APIs return documents and measured rule
closures; they do not invoke a model, synchronize Unity, or certify aesthetics. Repair sequences
have a bounded iteration count and stop on cycles/no measured progress. Direction file loading is
contained to the selected project, hashed and budgeted; loading is distinct from design review.
`ui-document-load`/`ui-document-save` expose the guarded bundle persistence through platform tools.

```powershell
node --test plugins/ainvil/tests/ui-data.test.mjs
node plugins/ainvil/scripts/benchmark-ui-data.mjs
node plugins/ainvil/scripts/verify-ui-data-unity.mjs --unity "C:\Program Files\Unity\Hub\Editor\6000.5.0f1\Editor\Unity.exe" --template "E:\KnownIsolatedTemplate"
```

The Unity verifier creates a new temporary project from the template's manifest/ProjectVersion
and uses the canonical package. It does not edit the template. Prefer already-resolved local
package dependencies. The benchmark reports local measurements and preserves `NotRun` for human
quality/comprehension and `Unknown` for comparative token savings.

Open `ui-creator/index.html` directly in a modern browser. No package installation or build step is required. The current document is autosaved to browser local storage.

## Supported Editing

- Multiple UI screens.
- Panel, Image, Text, Button, Toggle, Slider, InputField, Dropdown, and ScrollView elements.
- Selection with name, position, and size overlay.
- Drag movement and eight-direction resize handles.
- Numeric Inspector editing.
- Parent/child hierarchy and layer order.
- Element duplication and deletion.
- Reference resolution and document name editing.
- Anchor presets, responsive device previews, editable safe-area insets, and safe-area constraints.
- JSON import/export and Markdown UI Spec export.

## Supported Preview Actions

- `Navigate`.
- `ToggleVisibility`.
- `SetVisible`.
- `SetHidden`.
- `SetText`.
- `SetValue`.
- `SetInteractable`.

Preview state is temporary and resets when preview mode or screen context changes.

## Coordinate Contract

- `x` and `y` use the top-left of the element's parent as origin.
- Width and height use reference-resolution pixels.
- New elements emit top-left anchors by default; anchor presets update `anchorMin`, `anchorMax`, and `pivot`.
- Unity converts top-left geometry to `RectTransform.offsetMin/offsetMax`, so fixed and stretch anchors share one reversible contract.
- Device preview resolves fixed, aligned, and stretch presets without changing reference-resolution geometry.
- `constrainToSafeArea` uses a generated `SafeArea` object with `AInvilSafeAreaFitter` in Unity.

## Validate a Layout

```powershell
node plugins\ainvil\scripts\validate-ui-layout.mjs <path-to-ui-layout.json>
```

Validation rejects duplicate IDs, invalid rectangles, missing parents, cyclic parents, missing screen navigation targets, and missing element-action targets.

## Apply to Unity

Call `unity_apply_ui_layout` with:

- `layout`: complete parsed JSON object.
- `parentPath`: optional Canvas/UI parent.
- `rootName`: defaults to `AInvilUI`.
- `clearExisting`: defaults to `true` and replaces only the matching generated root.

The generated hierarchy preserves screen and element IDs as GameObject names. `AInvilGeneratedUiController` stores screen, element, and source-layout metadata. `AInvilUiInteractionRelay` connects Button click, Toggle/Slider/Dropdown value changes, and InputField end-edit events to the shared action contract.

## Export from Unity

Call `unity_export_ui_layout` with an optional generated `rootPath`. The result contains a complete `layout` object updated from current Unity hierarchy, RectTransforms, sibling order, visibility, interactivity, text, toggle state, slider range/value, input text, and dropdown value. Import that object into the browser creator to continue editing.

## Validation Boundary

A correct browser preview proves only static client behavior. Unity hierarchy inspection, compilation, event persistence, input-module behavior, scaling, assets, focus, and Play Mode behavior remain separate validation steps.

## Intentional Boundaries

- TextMeshPro is preferred when available and falls back to `UnityEngine.UI.Text` with a warning.
- Border radius is preview metadata; standard uGUI Image does not reproduce CSS corner radius without an appropriate sprite or shader.
- Animation timelines and production art generation remain separate authoring workflows.
- Device preview uses anchor presets and one reference layout; it is not a separate per-breakpoint override system.

## Project design systems and interaction states

Open **Design system** in the Creator to edit the versioned token/asset document and its layout
sidecar. The 1.1 sidecars support reusable components with normal/hover/pressed/focused/selected/
disabled states, typed aliases and literal overrides, Font/Material/Sprite declarations and explicit
navigation. Use the state selector to preview a state without changing the authored normal layout.

The Creator and Node use the same core contracts. Regenerate `ui-creator/contracts.js` with
`node plugins/ainvil/scripts/build-ui-creator-contracts.mjs` after editing the shared UI core.
The bundle also works when the editor is opened directly through `file://`.

**Export authoring bundle** retains layout, design system, sidecar and synchronization metadata.
**Export Unity request** includes resolved layout, presentation, provenance and the retained base;
pass these fields to `unity_apply_ui_layout`. The canonical Bridge extension applies declared
states/assets/navigation, stores source metadata, and exports actual object/asset references and
readback diagnostics. Asset GUID/path, font glyph/fallback, material and sprite import/settings
checks distinguish declarations from actual Unity inspection. Missing assets require an explicit
allowance and remain diagnostics rather than silent success.

## Three-way conflict resolution

Capture a base only after confirming the displayed document was actually synchronized. Paste a
Unity export and compare Base / Authoring / Unity. Unity-only edits become explicit overrides;
concurrent edits, additions/deletions and identity/hierarchy changes require a choice. Omitted
unsupported properties remain source data/loss reports. Matching colors never create token bindings.

Applying resolved changes verifies current hashes and the recomputed plan, then updates the local
documents. It does not update Unity or declare a new synchronization base. Re-export/apply to Unity
and capture a base only after that operation succeeds. Core API/MCP action: `ui-merge-apply`.

## Verification scope

UI core/browser-contract tests and an isolated Unity 6000.5.0f1 canonical package compile passed.
Creator state preview and Unity-only edit application were checked in a browser; desktop and phone
captures are retained with the [completion record](../../../docs/ainvil/AINVIL_2_0_COMPLETION_2026-11-02.md).
Actual game rendering, CJK appearance, gamepad navigation and Play Mode acceptance remain separate.
