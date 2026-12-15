# State-aware visual review · optional field note

Use when a player-facing visual decision depends on the actual picture. Not a new gate, renderer or screenshot requirement for routine data edits. Keep the existing [rendering](rendering.md), [performance](performance.md) and [review](../../../docs/Playtest_Knowledge_Visual_Experiments.md) contracts. See [pixel handoff](pixel-handoff.md) only for a pixel-grid target.

## Name the visual question before changing art

Which decision should become easier, for whom, and what must stay recognizable? Pick a real state in which the candidate could **mislead** rather than just a hero frame. For example: at rest, selected, action denied, effect actually applied. A glowing machine may mean selection to the artist and committed output to the player. In a refused state, preserve the selected connection and the reason; do not signal successful actuation. Compare a normal case too. Do not alter game rules to make the picture pass.

## One note per finding, alongside the existing observation

- Source: player / Game View / offscreen / DCC / reference. Label scripted state vs delivered input, fresh vs archival. Record artifact hash, frame/time, project + revision, actual build and relevant module identity. No picture delivered to the reviewer → **NotObserved**. A log or a reconstruction is not a substitute.
- Match: view transform and projection, viewport rectangle + origin, source and output resolution, UI scale, pipeline / lights / exposure, hardware, state key (seed, turn, selection, hover, animation time). Name intentionally changed variables and unmatched conditions. Discard blank, stale, occluded or unrelated frames for affected claims. Re-check after resizing or a camera change when relevant.
- Observe: identify the frame and region in viewport pixels; report what can be seen before proposing why. Record missing text or ambiguous affordances, not just palette statistics. Distinguish a visibility fact, a design preference and an untested comprehension hypothesis.
- Decide: give a falsifiable visual acceptance check, a minimal edit and its trade-off. Re-render and re-open the same state. Check the counter-state and protected rule/input behavior separately. Keep the rejected frame and the reason. Record both improvement and remaining cost; accept no change if it fits better.
- Verify: for independent readback use neutral sealed questions via existing visual-review; e.g. “What value is displayed for the next turn?” Keep expected answers out of the observer packet. A declared frame plus hash is not a native execution receipt. For raster work use the actual logical buffer and presented viewport from the same frame, not a downsample of the final image.

Pass only the scope witnessed. Visual readback does not verify actual input, fun, frame pacing, or player comprehension. Preserve approvals and ownership; never reissue uncertain effects to get another picture.

