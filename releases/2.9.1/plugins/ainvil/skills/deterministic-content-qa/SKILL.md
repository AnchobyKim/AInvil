---
name: deterministic-content-qa
description: Verify deterministic game-core traces against approved expected outcomes, including effect order, RNG draws, replay, save/resume, and per-content semantic coverage. Use for rule execution evidence and reproducible regression cases.
---

# Deterministic content QA

Input owns acceptance and receives engine exports from Unity or the headless test host. GDD owns golden outcomes and confirms the effect semantics. Read the [content trace contract](../../docs/Production_QA_Contracts.md#deterministic-content). Use `qa-content-verify` with a catalog, an acceptance matrix and comparable traces. Record the engine build or commit, rule revision, exact seed, initial state, commands and artifacts.

Keep author-approved goldens independent of generated observations. Use `qa-content-draft` to assemble a draft from approved expected steps. The save/resume test starts from an actual restore at a declared boundary. Export trigger, copy and reactivation events with causal parents and stable physical/content IDs. Record RNG streams and draw positions. Label reference-calculator provenance and apply generated command sequences or properties in the project-owned headless harness.

Return checked and uncovered IDs, the first divergent step by comparison, the replayable command prefix, and unresolved execution requirements. Re-run a minimal candidate from fresh state before publishing it as a reproduction. Use Input's playability workflow for user input and the GDD workflow for proposed changes to rules or balance.

For a separate analysis adapter, optionally use the [strategy evidence checklist](../gdd-agent/references/strategy-witness.md). Compare engine traces and declared observations; a search result alone is not runtime validation.
