# AInvil Orchestrator · Strategy

## Product Differentiation

Differentiate AInvil from generic Unity MCP tools:

| Unity MCP | AInvil |
| --- | --- |
| Exposes Unity operations. | Runs a game production workflow from idea to validation. |
| Helps an LLM manipulate scenes, assets, scripts, and prefabs. | Understands design intent and maps it to Unity artifacts. |
| Usually stops after tool execution. | Tracks requirements, implementation, validation confidence, and document sync. |
| Has little long-term creative or production memory. | Maintains project state, open questions, traceability, and next recommended action. |

Do not prioritize adding more raw Unity APIs until the game-production workflow is healthy. Immediate priority capabilities are:

1. Design Critic / Design Review.
2. GDD Completeness Checker.
3. Traceability Matrix.
4. Project Dashboard / Resume State.
5. Unity Validation Pipeline.

Do not add more specialist agents for these capabilities by default. Use the Director Layer for supervisory judgment and the existing Orchestrator, GDD Agent, Unity Agent, and Input Agent for execution.
