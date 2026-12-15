# Content production (AInvil 2.1)

`REQ-AINVIL21-CONTENT-001` implements asset production contracts before any evaluation GDD exists. The source manifest, visual specifications, provenance/license declarations, import profile, animation binding and readback are independent of a particular game. A licensed existing asset, artist delivery or generated image is equally valid input. No image API is required and this pipeline does not create artwork by itself.

## Supported pathways

`AssetReferences` inspects declared Texture2D, Sprite, AudioClip, Material, Prefab and AnimationClip references, expected GUID and author-supplied provenance. A Sprite reference identifies a sprite-bearing asset file; individual subasset binding is currently provided only through SpriteAnimation2D frame IDs. This adapter does not move, download or modify references.

`SpriteAnimation2D` imports a declared PNG sheet (up to 8192 square), slices named frames, sets PPU/pivot/filter, generates animation clips with explicit fps/loop, binds an AnimatorController and SpriteRenderer prefab. Frame rectangles use integer pixels with **TopLeft** origin; pivots are Unity normalized coordinates. Palette limits count distinct decoded RGBA values, including transparent pixels, and stop counting at budget + 1. The initial importer sets Sprite/Multiple, no mipmaps, uncompressed, no NPOT scaling, max texture size 8192. Existing other platform importer overrides are not a certification of target-platform rendering.

Procedural art generation, 3D rigging, tilemap generation, VFX Graph generation and audio synthesis are explicitly unsupported. A new family requires an adapter and tests; a source reference is not evidence that its content was generated or its game behavior implemented.

For a sheet with a transparent background or a hard pixel edge, add `spriteSheet.alpha` with boolean `requireTransparent` or `requireBinary`. The Editor preflight counts fully transparent and partly transparent pixels. The requested checks block apply when they fail. Use the default spec for artwork where antialiasing and translucent effects are intentional. The policy inspects the sheet before import, and in-engine appearance still requires visual validation.

## Execution

1. Import source assets into the intended Unity project and record the manifest against REQ/AC IDs. Confirm license suitability with the author; declarations are retained, not independently authenticated.
2. `createContentPlan({projectRoot, workspaceRoot, spec})` validates the spec and records source bytes, `.meta` hashes, generated destination hashes, selected project/workspace identity and immutable plan hash. A local plan does not change Unity.
3. `inspectContentPlan({..., plan, inspectUnity:true})` invokes `unity_content_pipeline` operation `inspect`. Actual decode, palette, asset type, GUID, importer and ownership diagnostics come from the selected idle Editor. Inspection changes no assets.
4. `applyContentPlan({..., plan, expectedPlanHash:plan.planHash, executeUnity:true})` applies through the same local RPC. Omitting `executeUnity` returns `AwaitingUnity`. Existing generated outputs additionally require `allowOverwrite:true`, matching snapshot hashes and the matching content ownership component. Generated output paths are fixed beneath `Assets/AInvilGenerated/Content/<contentId>/`.
5. Persisted receipts include actual files/readback and keep `runtimeVerified:false`, `qualityVerified:false`. Repeat application reuses a successful receipt only while all after-state hashes match. Any interrupted/failed apply has unknown effects and blocks blind retry; inspect/reconcile and create a new plan. A plan from before an apply becomes stale because importer metadata/output state changes.

An external executor can be supplied through `fetch`, `unityUrl`, timeout/signal for integration. Unity endpoints must be loopback. Workspace locking and durable receipts protect same-plan invocation; they do not provide a multi-file Unity transaction or rollback. A failure after mutation can leave partial output, reported `NeedsReconciliation`. The Node entry point validates canonical plan hashing/identity. The Editor independently validates selected project, source/output hashes, path confinement, licenses, frame/profile/animation bounds and ownership. The RPC is the same local trusted bridge as other Unity operations, not an authenticated remote service.

Importer changes are explicit in the spec and source metadata snapshot. Generated clip/controller asset GUIDs survive overwrites. Prefab updates preserve additional components/children and change the managed SpriteRenderer/Animator/metadata fields. Controllers with additional layers, states, transitions, nested machines, parameters or behaviors are rejected to preserve authoring. Art files are never overwritten by this pipeline. The generated AnimatorController provides one state per animation and a default state; gameplay transitions and switching logic belong to game implementation.

Technical conformance is not aesthetic quality. Later visual review and gameplay validation use the frozen implementation and the user's independent GDD. None of these technical tests count as that later validation.

## Primary references

- [Unity TextureImporter spritesheet](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/TextureImporter-spritesheet.html): import metadata (obsolete API is retained for this package's Unity 6 baseline).
- [Unity AnimationUtility.SetObjectReferenceCurve](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/AnimationUtility.SetObjectReferenceCurve.html): SpriteRenderer object-reference animation.
- [Unity PrefabUtility.SaveAsPrefabAsset](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/PrefabUtility.SaveAsPrefabAsset.html): persistent prefab generation.
- [Unity-Technologies/2d-extras at 8de698ac55b7ed01ec95a43e714c6358505b8110](https://github.com/Unity-Technologies/2d-extras/tree/8de698ac55b7ed01ec95a43e714c6358505b8110): editor-time asset tooling pattern only. This archived repository is not a new dependency, its license is recorded as NOASSERTION, and no implementation was copied. Tilemap/VFX support is not inferred from this reference.
