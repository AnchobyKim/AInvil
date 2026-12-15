# Strategic analysis

[English README](../../README.md) · [한국어](STRATEGY_ANALYSIS.ko.md) · [Architecture](ARCHITECTURE.md) · [First run](FIRST_RUN.md#try-strategy-search-without-unity)

AInvil's public strategy tool answers bounded questions about **declared game rules**. Can one fixed series of moves win for every chance outcome? When is it worth adapting to a clue? Which branch makes a strategy fail? An exact result applies to the model supplied to the tool, not automatically to the Unity project, the real player experience or an unseen random seed.

## A five-state example: follow the forecast or ignore it?

An action reveals the equally likely dry or wet forecast. Choose to open or cover after observing it. Opening wins in dry weather, and covering wins in wet weather. All edge costs and intermediate rewards are zero; the win terminal pays one point, the loss terminal pays zero.

```mermaid
flowchart LR
  S["Observe forecast"]
  D["Dry (½)"]
  W["Wet (½)"]
  Win["Win · reward 1"]
  Lose["Loss · reward 0"]
  S --> D
  S --> W
  D -->|"open"| Win
  D -->|"cover"| Lose
  W -->|"open"| Lose
  W -->|"cover"| Win
  classDef good fill:#18704D,color:#fff,stroke:#18704D
  classDef bad fill:#9B4136,color:#fff,stroke:#9B4136
  class Win good
  class Lose bad
```

| Action rule | Exact win probability | Expected net reward | Losing witness |
| --- | ---: | ---: | --- |
| Observe, then always open | 1/2 | 1/2 | Wet → open → loss |
| Observe, then always cover | 1/2 | 1/2 | Dry → cover → loss |
| Observe, open if dry, cover if wet | 1/1 | 1/1 | None in this graph |

Both fixed sequences and their adaptive comparisons were checked against the bundled **2.9.1 platform server over stdio** using verified release bytes, without launching Codex or Unity. Each analyzed policy had expected cost 0 and expected action count 2. The witness is one positive-probability branch, not an estimate of all failure cases or a real-game playtest.

## Which analysis should I choose?

| Public mode | Input in addition to the graph | What it evaluates |
| --- | --- | --- |
| `adaptive` | None | Choose actions from the current public state and maximize win probability. |
| `fixed-policy` | `policy`: a state/action entry for every decision state | Evaluate a declared observation-based policy, with no built-in search for a better policy. |
| `fixed-sequence` | `sequence`: ordered action IDs | Evaluate a depth-indexed sequence that commits to the next move regardless of the observed state. Illegal or missing actions do not count as a normal loss. |
| `compare` | `sequence` | Evaluate the fixed sequence and the best adaptive win policy on the **same** graph. This public wrapper uses one declared scenario; it is not a multisite or seed-population comparison. |
| `enumerate` | `length`: 1–16 | Try action words of the given length, up to the trial limit, and count legal words that always win in the declared graph. Unused suffixes after termination count as different words, not as different policies. |

### What “exact” means

The [search module](../../releases/2.9.1/plugins/ainvil/core/strategy-search.mjs) enumerates reachable states with bounded recursion and memoizes states by canonical identity and depth (and net reward where the local reward objective needs it). The [exact-balance solver](../../releases/2.9.1/plugins/ainvil/core/exact-balance.mjs) uses integer outcome weights and exact rational arithmetic. It works back from terminal values and compares legal actions without floating-point ranking. Ordered first action breaks a tie in the objective; a larger payoff need not win that tie.

The **public MCP always optimizes win probability** in adaptive mode. It also reports the selected policy's expected net reward (edge rewards minus costs plus terminal reward), cost and action count using rational values. Maximizing expected reward is a separate objective supported by the **trusted local JavaScript module**; it is not a selectable field of the public MCP. Likewise, local adapters can describe more state and scenario logic than the public worker accepts; passing a graph does not connect an adapter to a running game.

`EXACT` means the bounded declared calculation finished. The analyzer returns `INCONCLUSIVE` when a search ceiling prevents a conclusion and `INVALID` for invalid data or illegal fixed behavior. A live request can separately fail at the MCP envelope, adapter fingerprint, Worker, wall deadline or cancellation boundary. No result from an incomplete search proves that a winning strategy is absent.

## Data and limits of the public MCP

The [platform schema](../../releases/2.9.1/plugins/ainvil/mcp-server/platform-server.mjs) requires exactly `adapterId`, `adapterHash`, `mode`, `publicState` and `budget`. Use the registered `public-graph-v1` adapter and the digest in the installed tool schema. The platform checks the [worker](../../releases/2.9.1/plugins/ainvil/core/public-graph-worker.mjs) bytes, and the worker checks five strategy dependency digests as a bundle. The public call cannot accept a project path, arbitrary code, an import request or a hidden-state lookup.

- **Graph:** `information: "fully-public"`, one initial decision state, up to 64 declared states, up to 8 distinct action IDs, 16 outcomes per action and 256 declared edges. An action normalizes its positive integer weights into probabilities. Combine repeated outcomes with identical destination, cost and reward into one weighted entry.
- **Budgets** (all six are required, integers ≥1): at most 512 visited state-depth entries, 4,096 explored edges, 150,000 calculation operations and depth 16 **per trial**. Up to 256 trials per batch. The wall ceiling is 5,000 ms and includes Worker startup. Declared graph size is not the same as visited size.
- **Request/runtime:** 32 KiB JSON input ceiling and 128 KiB result ceiling inside the worker. The server can hold two concurrent strategy workers. Wall deadline or cancellation can terminate a worker; V8 heap/stack limits are not an OS process memory limit.
- **Information:** naming each state does not prove the game actually reveals it. State IDs and permitted actions must reflect information a player has at the decision. A model that exposes future draws, hidden enemy state or private RNG is not a valid player-policy comparison. Aggregate hidden states only when the resulting public model is justified; general partially observed optimization is not part of this interface.

### The graph used above

In `compare` mode, this is `publicState`. Change only the second action in `sequence` to compare the always-cover variant.

```json
{
  "information": "fully-public",
  "start": "forecast",
  "states": [
    {"id":"forecast","actions":[{"id":"observe","outcomes":[{"to":"dry","weight":1,"cost":0,"reward":0},{"to":"wet","weight":1,"cost":0,"reward":0}]}]},
    {"id":"dry","actions":[{"id":"open","outcomes":[{"to":"success","weight":1,"cost":0,"reward":0}]},{"id":"cover","outcomes":[{"to":"failure","weight":1,"cost":0,"reward":0}]}]},
    {"id":"wet","actions":[{"id":"open","outcomes":[{"to":"failure","weight":1,"cost":0,"reward":0}]},{"id":"cover","outcomes":[{"to":"success","weight":1,"cost":0,"reward":0}]}]},
    {"id":"success","win":true,"reward":1},
    {"id":"failure","win":false,"reward":0}
  ],
  "sequence": ["observe", "open"]
}
```

A small sufficient budget for this example:
```json
{ "maxStates": 64, "maxEdges": 256, "maxOperations": 4096,
  "maxDepth": 4, "maxTrials": 8, "wallMs": 5000 }
```

Prefer the [checksum-verified release ZIP](INSTALL.md#1-download-and-verify) for offline use. Files taken from a Git worktree can have transformed line endings. A Windows checkout converting the pinned LF bytes to CRLF produced `StrategyAdapterMismatch` while the ZIP's bytes worked. If the fingerprint is rejected, verify the named release and the running plugin copy; do not regenerate trusted pins to make a transformed copy pass.

## Use it on a real design

Start with a precise difference worth testing: e.g., does a forecast change survival probability, score or both? Define legal actions, terminal conditions, observations and outcome weights from the current rules. Compare the fixed and adaptive results, inspect a losing witness, and replay representative cases in the actual game or its deterministic engine. Keep the math, game-rules parity and human playtest evidence separate. If two strategies both win, compare payout and behavior; a high win rate by itself is not a diagnosis of poor balance or a claim about fun.

