# Unity Agent · Input

## Input Feel and Validation for Small Playables

- Give timing mechanics a playable verification route. For coyote time, include a walk-off support edge. For buffering, collect approach, accepted or expired input, contact, and actual lift evidence.
- Sample input edges and apply movement in the game tick. Distinguish received, processed, buffered, applied and rejected or expired. Test a press and release in one tick so vertical shortening can apply once per launch.
- Bind a release to the press or action instance it ends. Compare release→press and press→release within one physics tick, plus held and already-released buffered launches. Keep each cut attached to its own launch and clear pending input on recovery or completion.
- Verify checkpoint restoration with actual position and body/input readiness as well as a counter. Capture the game-owned recovery rule separately from a privileged test reset.
- Use the player's collider footprint and surface normal to validate footing. Include partial platform contact and side-wall cases when the level uses them.
- Keep a small playable's controller, game state, level, HUD and observer boundaries understandable. Split modules when a responsibility gains its own state, authoring lifecycle or validation work. Use scenes, prefabs and ScriptableObjects when creators need independently editable production data; document runtime-generated layouts when that is the chosen authoring path.

## Input Handoff

When implementation is ready for runtime validation, provide Input Agent:

| field | content |
| --- | --- |
| Objective | Runtime behavior to validate. |
| Feature IDs | Related `FEAT-*`. |
| Requirement IDs | Related `REQ-*`. |
| Task IDs | Related `TASK-*`. |
| Acceptance IDs | Related `AC-*`. |
| Scene | Scene ID and scene path. |
| Object Paths | Runtime GameObject paths. |
| Methods | Public/debug methods and arguments. |
| Input IDs | Related `INPUT-*`. |
| Expected Behavior | Exact expected result and feedback. |
| Validation Level | Compile/inspection level achieved. |
| Confidence | High, Medium, Low. |
| Remaining Gaps | Play Mode, input, UI, or NFR gaps. |
