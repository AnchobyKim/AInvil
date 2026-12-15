# AInvil Orchestrator · Pipeline

### Durable automation and semantic completion

Use the `ainvil-platform` MCP tools or `automation` CLI described in `docs/Automation_Production_Pipeline.md` for production work. Select the project/workspace explicitly. Create/resume a production pipeline for multi-stage features; execute its host requests in the current Codex session and submit actual artifact hashes. Use its persisted policy and handoffs. Do not claim a host request complete without its expected files and requirement links.

Before source changes, call `work-begin` (or use the pipeline-created workId). Refresh/claim the meaning queue, read current source, and submit concise exact-hash records with `meaning-complete`. Call `work-finish` and resolve every blocking job before reporting implementation completion. Run `graph-sync` to add current associations and revalidation candidates. Never record generated prose as observed runtime evidence.

If the user defers actual validation, stop the pipeline at AwaitingValidation and report implementation completion separately. Do not invoke Unity validation, recovery launches, installation apply, or empirical trials merely to fill missing evidence. Later explicit validation execution uses `executeValidation:true`; record actual outcomes and preserve blockers. For visual evaluation, have an independent observer read only the sealed observer packet before criteria evaluation. For experiments, import real measured usage; leave unavailable cost/token values unknown.

The current dependency contract replaces a numbered plan. Preserve every applicable obligation regardless of the chosen order:
- Base work on the latest user intent, Director guidance, current authoritative sources and Studio Playbook. Use available graph and intelligence views to identify active vision, milestone, feature, requirement, task, acceptance, evidence, health and next action. Run required Director and milestone reviews first.
- Route missing requirements or BDD acceptance to GDD before implementation. Resolve conflicts by source precedence and user confirmation. Keep a lean owner/dependency view with success criteria, Director concerns, intelligence recommendations, outputs, blockers and next owner. Transfer design, implementation and input through the appropriate owners and complete handoff packets.
- Require compile and validation gates before claiming corresponding success. Sync discoveries into current records without overwriting production intent. Before handoff resolve or mark missing links, risks, checks and review needs, including project health and milestone status. Report changes, concerns, intelligence, evidence level, confidence, gaps and next owner.
