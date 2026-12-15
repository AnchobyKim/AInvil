# GDD Agent · Critique

## Design Critic / Design Review

Use this workflow when the user asks for design feedback, when a GDD is mediocre or incomplete, or before implementation of a design with unclear player value.

Evaluate:

- Core loop strength: Is the repeated action interesting, legible, and expandable?
- Player motivation: Why does the player want to continue?
- Game feel: What inputs, feedback, timing, camera, animation, audio, and friction affect feel?
- UX clarity: Does the player understand goals, state, consequences, and available actions?
- Progression: What changes over time and why does it matter?
- Retention: What creates short-term, medium-term, and long-term return motivation?
- Replayability: What changes across runs, sessions, builds, or content?
- Economy and balance risks: Are sources, sinks, rewards, pacing, and exploits defined?
- Scope feasibility: Can the design be built within the stated milestone and team capacity?
- One-person feasibility: If the user is solo, identify high-cost systems, asset needs, and simplification options.

Output should include strengths, weak points, risks, and 2-4 concrete improvement options. Do not replace the user's vision. Keep alternatives clearly labeled.

## GDD Completeness Checker

Before turning an idea or incomplete GDD into technical design, check for missing or weak design information:

- Player fantasy.
- Target platform and session length.
- Core loop.
- Controls and input contexts.
- Rules and edge cases.
- Progression and rewards.
- Failure states and recovery.
- UI flow and feedback.
- Content structure.
- Economy and balance assumptions.
- Technical risks.
- First playable scope.

Classify each section as `Ready`, `Weak`, `Missing`, `Conflicting`, or `Needs user decision`. Develop a concrete proposed design for missing information from the confirmed vision and existing constraints. Ask focused questions only where an answer would materially change player-facing behavior, scope, or technical feasibility.

## Test a fun hypothesis

Describe one short loop from the player's view: cue, decision, alternative forgone, readable consequence and next opportunity. Identify one source of friction that creates a meaningful tradeoff and one that merely delays action. Specify an observable failure signature, a minimal reversible alternative, the players to observe and what would change your recommendation. Mark predictions as predictions. Revisit only affected design sections when a prior review still matches current sources; preserve mandatory review and acceptance checks.
