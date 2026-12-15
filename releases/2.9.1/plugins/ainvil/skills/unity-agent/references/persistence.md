# Unity Agent · Persistence

# Save, restoration and replay

Name the owner of durable writes, schema version and permitted storage roots. Keep authored definitions separate from mutable instance IDs, order, elapsed state, RNG position and transient presentation. Assess migration using disposable copies. Compare canonical state before/after reload and the next command or draw against a deterministic uninterrupted trace. Exercise interrupted writes, stale and malformed snapshots in fixtures; preserve the last valid state and explain unresolved recovery. An incremented checkpoint counter alone is not restoration. Never modify a user's original saves to get evidence. Apply strict workflow policy for save work.
