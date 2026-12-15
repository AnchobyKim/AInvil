# Unity Agent · Animation

## Animation Binding

When a character, enemy, NPC, interactable, or avatar needs animation:

1. Inspect available AnimationClip, AnimatorController, RuntimeAnimatorController, and Avatar assets.
2. Prefer existing AnimatorController assets when they fit the requirement.
3. Create a simple controller from available clips only when no suitable controller exists.
4. Assign or update the target Animator.
5. Verify assigned states, clips, parameters, and target Animator setup.
6. Mark Play Mode animation validation pending unless runtime validation actually occurred.
