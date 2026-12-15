# Strategy counterexamples · optional analysis reference

Use only when a design claim warrants it (for example “the forecast should change play”). Do not impose optimization on a narrative or dexterity game. Start with the intended experience and public observations. One winning script can be a teaching aid, mastery, or a defect depending on that intent.

## Pick the smallest useful method

* Counterexample first: write a literal action word, a rule ignoring the advertised signal but responding to legality, and a public-information alternative. Do not quietly turn an illegal action into waiting. Distinguish a six-slot word with an unexecuted suffix from a distinct winning play.
* For existing finite transition tables use **design-exact-balance**. For already computed outcomes use **design-compare-strategies** or frontiers. For sparse signals and large systems use matched seeds and the existing simulation or paired-sample contract. Predeclare metric bounds, legal information and sample selection. Do not infer impossibility from a missing sample.
* For compact rule adapters needing a witness use [strategy-search](../../../core/strategy-search.mjs). It imports the existing exact rational solver and rank comparator; no MCP action, broad host permission, automatic adapter execution or Unity callback is added. Only import trusted, reviewed, local code. Never evaluate model text or user files as executable adapters.
* For an engine replica verify initial state, transitions (including refusals), terminal timing, upgrade boundaries, rewards and seeded randomness against the rule engine. Send the prefix of the first mismatch and version IDs to deterministic content QA. Do not promote a model to runtime proof.

## Trusted ESM contract

```js
import { analyze, comparePolicies, enumerateSequences } from "./core/strategy-search.mjs";
const game = {
  initial: signal => ({signal}),
  observe: state => state,                         // only if all fields are public
  actions: s => ["left","right"],                  // legal, visible, deterministic order
  step: (s,a) => [{weight:1, state:{won:s.signal === a}, cost:1}],
  terminal: s => "won" in s ? {win:s.won,reward:s.won ? 4 : 0} : null
};
const seeds = ["left","right"];                    // declared cases; not i.i.d. trials
analyze(game, {seed:"right", objective:"reward"});
comparePolicies(game, {seeds, strategies:[
  {id:"constant",sequence:["left"]},
  {id:"react",policy:({observation})=>observation.signal}, {id:"best"}]});
enumerateSequences(game, {seeds, alphabet:seeds, length:1});
```

The adapter owns its state shape. Use plain JSON data; no Dates, getters, object identity, hidden fields, key order semantics or implicit global RNG. Pure callbacks must terminate and expose all transition-relevant state (including timers, deck contents, costs or RNG position). An optional key(state) is checked for collisions; it never substitutes for the full canonical state. Memoization includes decision depth and, for net optimization, accrued value. Edge weights are relative integers 1..1,000,000; combine equivalent outcomes or identify disjoint elementary events by distinct event labels. Repeated labels fail. Log event labels only when they are safe to disclose. Use integer units for reward and cost: net = terminal reward + sum(edge reward − cost). Do not subtract non-fungible resources unless a conversion is intentional. A terminal state is checked before depth exhaustion. Never invent a terminal loss for a truncated branch.

Policy receives only {observation,depth,actions}; actions are sorted. Its function must not inspect closure secrets or future RNG. The supplied observation contract is an assumption, not an enforced sandbox. When optimal adaptive choices are requested, different internal decision states with the same public observation at the same depth are refused, including across seeds in comparePolicies. For partial observations use a public belief-state adapter or a fixed public policy. A separately optimized run on each hidden seed is an oracle, not a playable policy. Do not optimize upgrades after seeing later forecasts unless the game discloses them first.

Objective win (default) maximizes success probability; reward maximizes expected net instead. First enumerated action wins exact ties, not automatically shortest or best on any secondary metric. EXACT returns reduced n/d strings, one positive-mass witness if possible, an example loss for mixed outcomes, and unreachable-win decision states only in adaptive win mode. A sequence ending early is rejected if play still requires an action. A search over a specified alphabet proves statements only about that alphabet and length. comparePolicies ranks exact fractions with cross multiplication and compares ordinal ranks within the supplied cases. A weak Pareto improvement (no worse and better somewhere) is not strict dominance everywhere.

Limits per run: defaults 64 decisions (max 128), 1,024 expanded nodes, 16,000 edges, 32 choices per state, 256 outcomes per choice, existing DP cost 250,000 operations (max 1,000,000). comparePolicies defaults to 100 cases × strategies combined (max 4,000); enumerateSequences defaults to 1,000 prefix trials (max 100,000), short-circuiting when a string already fails. INCONCLUSIVE denotes budget exhaustion; partial counts are lower bounds, never absence proofs. INVALID denotes a bad contract or unsupported observation. These are computational limits, not wall-time or process isolation. Do not rerun an uncertain external operation to gather data.

## Interpret before adjusting

Compare success, net payout, margin, action cost and best alternatives separately. Report exact scenario denominators apart from empirical play frequencies. A legal policy can guarantee the minimum while scoring far below the optimum. For a synergy compare the four matched outcomes AB − A − B + baseline. Compare price, appearance probability, activation conditions and slot opportunity cost independently. Examine early and late horizons before suggesting a change. Recommend a bounded human playtest of discovery, enjoyment, agency and recovery instead of labeling the mathematical optimum “fun”.
