# Unity Bridge tool reference

[English README](../../README.md) · [한국어 README](../../README.ko.md) · [Install](INSTALL.md) · [First run](FIRST_RUN.md) · [Architecture](ARCHITECTURE.md)

AInvil 2.9.1 declares **55 MCP tools** in the bundled [Unity stdio server](../../releases/2.9.1/plugins/ainvil/mcp-server/server.mjs). The [Unity Editor package](../../releases/2.9.1/plugins/ainvil/unity-package/Packages/com.codex.unity-bridge/package.json) is **0.7.0**. The 55 come from the server's `tools/list`: 54 dispatch to Editor methods, and `unity_project_diff` orchestrates a hierarchy read on the Node side. The platform MCP's three tools and internal execution/ownership methods are not counted here.

> **한국어 요약:** 55개는 제품의 도구 선언 수입니다. 최종 활성 2.9.1에서 직접 확인한 Unity 동작은 격리 프로젝트의 상태·컴파일 조회입니다. 저장·Play Mode·특정 입력 경로의 이전 격리 검증을 55개 전부의 실환경 인증으로 보지 않습니다. 변경 전 프로젝트·씬·인스턴스와 권한을 확인하고, 변경 후 실제 값과 콘솔을 다시 조회하세요.

## Connection, capability and authority

1. Install the project-side package in an approved test copy. In the intended Editor start **Tools → Codex Unity Bridge → Start Server**. The Node-to-Editor endpoint is normally `http://127.0.0.1:17777/rpc`; this loopback is local to the processes, not a remote PC tunnel. The host-to-Node link is stdio JSON-RPC (line-delimited or `Content-Length` in 2.9.1).
2. Read `unity_get_status` and `unity_compile_status`. Match the intended project, active scene, Unity version and capability revision. Use one target Editor per endpoint. A reported zero error count is not a new compile. Inspect the actual Editor before allowing writes and stop the server when finished.
3. The [plugin config](../../releases/2.9.1/plugins/ainvil/.mcp.json) requests prompts for Unity tools. Host approval and an appropriate selected project are still required. There are per-operation guards for workflows such as UI synchronization and content plans. The separate [ownership implementation](../../releases/2.9.1/plugins/ainvil/unity-package/Packages/com.codex.unity-bridge/Editor/CodexUnityBridgeOwnership.cs) fences stateful operations when the backend is adopted for shared ownership; cold legacy direct calls do not all enforce a task contract. A declared tool is not a lease or authority.
4. Do not blindly re-send after a timeout, domain reload or transition: the Editor reports that an operation may still be queued. Inspect the selected project's current state, persisted source and relevant operation evidence; use the applicable recovery contract. Undo support, an Undo group or a successful callback does not imply transactionality, cleanup or acceptance.

**Compatibility evidence:** package minimum Unity 2021.3; final active read verified on Unity **6000.6.8f1**, Editor capability revision **`0.7.0-content-ui`**. Earlier dedicated virtual-input verification used **Input System 1.20.1**. Virtual devices, normal OS inputs, Game View events, component callbacks and the project's actual input handling are different routes. See [verification scope](VERIFICATION.md).

## Full declared inventory

`—` means no top-level JSON Schema `required` entry, **not** “all inputs optional in the Editor” or “safe without approval.” Some tools need one of several selectors, and others have mode-dependent requirements. “Effect” is an editorial label: **Inspect** reads state; **Editor state** changes the Editor/reimport context; **Edit** changes the scene or serialized state (persistence may be separate); **Persist** writes an asset/scene; **Execution / Project hook** can run tests, methods or input. The source schema defines all optional fields and defaults. The [Editor dispatch](../../releases/2.9.1/plugins/ainvil/unity-package/Packages/com.codex.unity-bridge/Editor/CodexUnityBridgeServer.cs) and [UI handlers](../../releases/2.9.1/plugins/ainvil/unity-package/Packages/com.codex.unity-bridge/Editor/CodexUnityBridgeUiDesign.cs) define runtime behavior.


### Editor, scene and hierarchy

| Tool | Effect | Required schema fields | Scope or caveat |
| --- | --- | --- | --- |
| `unity_get_status` | Inspect | — | Identifies responding Editor, active scene, selection, compile/update and Play Mode. Check `projectPath` (the project's Assets directory) before any change. |
| `unity_get_hierarchy` | Inspect | — | Returns the active scene tree; filter contents, depth and component inclusion as needed. |
| `unity_get_game_object` | Inspect | `path` | Read one GameObject by hierarchy path, with transform/component details. |
| `unity_project_diff` | Inspect | `expectedPaths` | Node-side comparison of nonempty expected paths against the Editor hierarchy. Reports missing and extra paths, not a filesystem or behavior diff. |
| `unity_list_scenes` | Inspect | — | List configured Build Settings scenes or scene assets. |
| `unity_open_scene` | Editor state | `scenePath` | Open a scene by Unity asset path. Confirm pending scene changes are handled before switching. |
| `unity_save_scene` | Persist | — | Saves the active scene or the specified scene path. Reopen and read back if durability matters. |
| `unity_get_selection` | Inspect | — | Read Editor selection; not a substitute for scene or runtime identity. |
| `unity_select_object` | Editor state | — | Select/ping a hierarchy object, asset or instance ID. Supply a real selector even though the schema does not require one specific field. |

### GameObjects and components

| Tool | Effect | Required schema fields | Scope or caveat |
| --- | --- | --- | --- |
| `unity_create_game_object` | Edit | `name` | Create an empty object or primitive with supported transform/parent options. |
| `unity_create_asset_based_object` | Edit | — | Search existing prefabs before creating a primitive fallback. Inspect which source was used; an asset search miss is not a finished art asset. |
| `unity_create_asset_based_layout` | Edit | — | Place multiple prefab-first objects with primitive fallback. Use a scene copy and inspect the actual hierarchy. |
| `unity_set_game_object` | Edit | `targetPath` | Change supported naming, activation, tag, layer, parent and transform properties. |
| `unity_delete_game_object` | Edit | `targetPath` | Delete the specified GameObject with Undo support. Confirm exact hierarchy path and affected children first. |
| `unity_add_component` | Edit | `targetPath`, `componentType` | Add a supported Component type to the target. |
| `unity_remove_component` | Edit | `targetPath`, `componentType` | Remove the requested component with Undo support; inspect references and verify remaining components. |
| `unity_get_component_schema` | Inspect | `componentType` | Report serialized and writable fields/properties for the component type or selected instance; not proof that setting any value is safe. |
| `unity_set_component_property` | Edit | `targetPath`, `componentType`, `propertyName`, `value` | Set a serialized/writable property or field using the declared value schema; read back the written value. |
| `unity_assign_object_reference` | Edit | `targetPath`, `componentType`, `fieldName`, `referenceKind`, `reference` | Wire a GameObject, component or asset into a target component field; confirm the reference kind and actual target. |

### Assets, prefabs and materials

| Tool | Effect | Required schema fields | Scope or caveat |
| --- | --- | --- | --- |
| `unity_find_assets` | Inspect | — | Query AssetDatabase for matching assets; distinguish file path, GUID and loaded instance. |
| `unity_create_prefab_instance` | Edit | `assetPath` | Instantiate an existing prefab asset into the active scene, optionally under a parent. |
| `unity_open_prefab_stage` | Editor state | `assetPath` | Open the requested prefab in Prefab Stage; not the same scope as the active scene. |
| `unity_get_prefab_info` | Inspect | — | Inspect prefab asset/instance and overrides; choose an asset path or target. |
| `unity_apply_prefab_overrides` | Persist | `targetPath` | Writes instance overrides to the source prefab. Check other consumers because the source asset changes. |
| `unity_revert_prefab_overrides` | Edit | `targetPath` | Reverts all overrides on a prefab instance; not an undo for changes already written to the source prefab. |
| `unity_create_material` | Persist | `assetPath` | Create a Material asset with optional shader and color. Check shader/pipeline compatibility, import and appearance independently. |
| `unity_assign_material` | Edit | `targetPath`, `materialPath` | Assign a Material asset to a GameObject's Renderer. |
| `unity_create_asset` | Persist | `assetPath`, `typeName` | Create a ScriptableObject asset from the specified type and asset path. |
| `unity_import_asset` | Editor state | `assetPath` | Import or refresh a Unity asset path; it is not a file upload or art generator. |
| `unity_refresh_assets` | Editor state | — | Refresh AssetDatabase and return update/compile state. Changes to imported state or a compile transition are possible. |
| `unity_content_pipeline` | Inspect or persist | `operation`, `plan` | Inspect or apply a selected-project, source/hash-bound content plan. Existing asset references and PNG sprite slicing/clip/controller/prefab creation are in scope; aesthetics, procedural art and play are not certified. |

### Animation

| Tool | Effect | Required schema fields | Scope or caveat |
| --- | --- | --- | --- |
| `unity_find_animation_assets` | Inspect | — | Find clips, controllers and avatars in the project. |
| `unity_create_animator_controller` | Persist | `assetPath` | Create an AnimatorController with supported states and clip references; not an all-purpose animation authoring system. |
| `unity_assign_animator_controller` | Edit | `targetPath`, `controllerPath` | Set up or update an Animator with an existing RuntimeAnimatorController. |
| `unity_get_animator_info` | Inspect | — | Read animator/controller states and parameters; specify the object or controller asset being reviewed. |

### Generated UI

| Tool | Effect | Required schema fields | Scope or caveat |
| --- | --- | --- | --- |
| `unity_create_asset_grid_ui` | Edit | — | Build a Canvas-backed inventory/shop-style grid using a cell prefab or generated Image/Button cells. |
| `unity_apply_ui_layout` | Edit | `layout` | Apply an AInvil UI Layout 1.0/1.1 document to a generated uGUI root. Use generated layout IDs; do not imply support for all UI frameworks. |
| `unity_export_ui_layout` | Inspect | — | Export a generated root's current UI state and RectTransform data to a UI Layout 1.1 object. |
| `unity_observe_ui_layout` | Inspect | `rootPath`, `expectedProjectPath` | Inspect generated bounds, text overflow, navigation and environment for the identified project. No screenshot, aesthetic or input certification. |
| `unity_sync_ui_layout` | Edit | `layout`, `rootPath`, `parentPath`, `rootName`, `expectedProjectPath`, `authoringHash` | Edit Mode only; requires project binding and authoring hash. Existing roots also need current observation session/revision; structural rebuild is a separate explicit option. |

### Editor diagnostics, tests and batch

| Tool | Effect | Required schema fields | Scope or caveat |
| --- | --- | --- | --- |
| `unity_compile_status` | Inspect | — | Read compilation/update flags and recent errors. It does not trigger compilation, prove a fresh build or validate play. |
| `unity_get_console_logs` | Inspect | — | Read Bridge-captured recent Unity logs, not arbitrary external logs. |
| `unity_clear_console` | Editor state | — | Clear Unity Console and its captured buffer. Preserve logs first if they are needed as evidence. |
| `unity_run_editor_tests` | Execution | — | Request EditMode/PlayMode tests in the selected Editor; verify the available Test Runner, selection, result and coverage separately. |
| `unity_execute_batch` | Edit or execution | `operations` | Dispatch a group under one Undo group. Dry run echoes the operations, not a full semantic preflight. Not atomic or proof of rollback; nested batches and owned batches are rejected. |

### Play Mode, input and observations

| Tool | Effect | Required schema fields | Scope or caveat |
| --- | --- | --- | --- |
| `unity_enter_play_mode` | Execution | — | Request Play Mode, then read actual Editor state after any reload. |
| `unity_exit_play_mode` | Execution | — | Request exit, then verify Editor state and relevant cleanup. |
| `unity_invoke_component_method` | Execution | `targetPath`, `componentType`, `methodName` | Invoke a public method on the selected component for an approved test/setup. `requirePlaying` can constrain mode; method side effects belong to the target code. |
| `unity_click_ui_button` | Execution | `targetPath` | Invoke a uGUI Button callback directly, with active/interactable checks by default. Not mouse delivery, raycast, focus or input-device verification. |
| `unity_get_ui_text` | Inspect | `targetPath` | Read text from the target Text, TextMeshPro or compatible text property. |
| `unity_get_debug_state` | Project hook | `targetPath` | Read through a project-defined public debug method. This may execute code; state and absence of side effects depend on the hook. |
| `unity_probe_validation_observation` | Inspect or project hook | `observation` | Collect one declared scene/object/component/text/log/debug observation with source metadata. Debug observations have the same hook caveat. |
| `unity_send_key_event` | Execution | `key` | Send an Editor Game View keyboard event with optional focus and modifiers; distinguish delivery from actual game consumption. |
| `unity_input_test_bridge` | Observe or execute | `action` | Use the matching Play Mode validation component. Action chooses state, key, UI path, setup hook or trace clear; each project must provide its supported route and then verify effect. |
| `unity_create_input_test_bridge` | Edit | — | Add/select the preferred runtime validation component. Wire its actual UnityEvents/project adapters; creating the component does not create a working input test. |

