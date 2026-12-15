# Content production specification

- Content ID, REQ IDs, AC IDs:
- Family: `SpriteAnimation2D` or `AssetReferences`
- Asset manifest: ID / Assets path / Unity kind / optional expected GUID
- Source per asset: Artist, External, or Generated; source URI and license ID/status/evidence
- Sheet dimensions in pixels; integer frame rectangles with TopLeft origin
- Pixels per unit, normalized pivot, filter mode, optional RGBA palette budget
- Animation ID / ordered frame IDs / fps / loop; prefab default animation
- Intended visual direction and references (author review; not automatically certified)
- Review criteria: silhouette, consistency, readability at target scale, animation timing
- Technical acceptance: import profile, slices, bound clips, controller, prefab, source/output hashes
- Later game validation: frozen AInvil version and independent GDD; runtime/playability and aesthetic assessment remain separate

Use `schemas/content_spec.schema.json` and the executable example. Declare sources before planning. Unknown/restricted licenses block application. Artist assets and licensed external assets use the same pathway as generated assets. An image service is optional.
