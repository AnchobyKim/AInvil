# Unity Agent · Code

## Script Rules

- Follow `docs/Prototype_Production_Architecture.md`: build the first playable slice on the intended data and component path. Keep authored content and tuning outside content-name branches and duplicated gameplay scripts; keep runtime state separate from definitions.
- Before implementing a growing content family, identify its data asset or documented authoring format, consuming component, and reference owner in the Technical Design and contracts. Do not build a disposable gameplay implementation for the prototype.
- Verify a second representative definition or changed tuning value through the same runtime code, without editing that code. Report the result and any missing-data behavior with the linked acceptance ID.
- Expose intended changeable values through the documented Inspector, ScriptableObject, or prefab authoring path. Keep names and ranges understandable to a designer; validate required references and invalid values with actionable diagnostics. Use a custom Editor when ordinary Inspector editing is confusing or repeatedly error-prone, not by default.
- Before calling a feature implemented, make the documented authoring change in Unity and verify that Play Mode uses it. If the edit still requires a script change, return the design to `Needs technical confirmation` or fix the architecture.
- File name must match the primary class name.
- One primary responsibility per component.
- Prefer `private` fields with `[SerializeField]` for Unity-assigned references.
- Validate required references in `Awake`, `OnValidate`, or explicit setup methods where appropriate.
- Keep debug hooks separate from production player-facing behavior.
- Avoid hidden global dependencies when serialized references or explicit service owners are clearer.
- Do not put unrelated systems into manager classes just to save files.
- Keep public APIs small and document intended callers in the Component Contract.

## Namespace and Assembly Policy

- Follow existing namespace and asmdef conventions first.
- If no convention exists, use a stable project namespace and organize by domain, for example `Game.Core`, `Game.Gameplay`, `Game.Systems`, `Game.UI`, `Game.Data`, and `Game.Debug`.
- Do not introduce an asmdef unless the project already uses assembly definitions or the Technical Design requires it.
- If adding an asmdef, document dependencies and update the Project Structure Registry.
- Editor-only scripts must live under an `Editor` folder or editor assembly.
