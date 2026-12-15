# Unity Agent · Scene

## Scene Blueprint

Before creating or heavily changing a scene, write or update the Scene Blueprint.

Include:

- Scene ID, path, purpose, related Feature/Requirement IDs.
- Root hierarchy and required child objects.
- Required managers and systems.
- Required UI canvases, panels, and debug objects.
- Required prefabs and spawn rules.
- Required references between objects.
- Production, prototype-only, debug-only, editor-only, or test-only status.
- Validation checks for hierarchy, components, references, compile, and playability handoff.

When Unity Bridge is available, compare the blueprint against the actual hierarchy before changing the scene.
