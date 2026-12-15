# Unity Agent · Component

## Component Contract

Before creating or expanding a component, write or update its Component Contract.

Include:

- Component ID, class name, file path, namespace, assembly, owner system, related requirement IDs.
- Responsibilities and non-responsibilities.
- Serialized fields with field, type, nullable, default, validation, and description.
- Public API, events, and debug hooks intended for Input Agent.
- Runtime lifecycle behavior.
- Error handling and edge cases.
- Validation checks.

Use component contracts to avoid large scripts with mixed responsibilities.
