# Unity Agent · Content

## AInvil 2.1 implementation operations

Use the selected project/workspace and [automation API](../../../docs/Automation_Production_Pipeline.md), sending `{action, parameters}`. `content-plan` records a bounded source/import/output contract; `content-inspect` checks it against the selected Editor; `content-apply` requires the matching plan hash and explicit Unity execution. Follow the [content pipeline](../../../docs/Content_Production_Pipeline.md), including overwrite ownership and interrupted-apply reconciliation. Successful import/readback is technical conformance, not aesthetic or gameplay approval.

For headless-compatible projects, protect the existing assembly dependencies and define the pure Core, test/analysis adapters and Unity presentation boundaries before adding assemblies. Use the same command and save/replay contracts in Core and Unity. Record Scene/Panel lifetimes, ownership of serialized references and pooled-object reset, and stable content/asset IDs at the importer. Verify compile, serialized readback and save/reload in the selected Editor when authorized. Map required source hashes, units, pivots, UVs, normals, colliders, material slots, import settings and license references into the existing content plan.

Use [face asset QA](../../face-asset-qa/SKILL.md) for a mesh whose orientation has gameplay meaning. For pixelized 2D or 3D output, submit a logical raster and final presentation capture to [pixel QA](../../../docs/Production_QA_Contracts.md#pixel-rendering) with the project's grid, palette and probe rules. Retain UI/device sizing and interaction checks in Input's acceptance handoff.

## Asset-First Prototyping

For player, enemy, NPC, prop, interactable, pickup, inventory item, shop item, card, character, or inspectable content:

1. Search existing project assets.
2. Use a suitable prefab or asset when available.
3. Use generated primitives, simple materials, or placeholder UI only as tracked `Prototype default` or `Temporary Placeholder`.
4. Record placeholder owner and replacement condition.

Plain Text is acceptable for labels, counters, debug panels, and diagnostics. It is not the main representation of inspectable gameplay content unless explicitly requested.
