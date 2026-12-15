# AInvil 2.1 specialist routing and independent review

The GDD, Unity and Input owners retain authority. A specialist is a bounded expertise contract, not a new permanent agent or a second paid API. The host can author results using the current Codex conversation and submit them; context separation remains Unknown unless the host can attest isolation separately.

## Specialist API

`routeSpecialistTask({task,budget,impact,policy})` returns the existing policy, four assessed dimensions (impact, dependency, risk, uncertainty), selected/omitted profiles with reasons, planning allowances, independent-review requirement and explicit split outcome. High-risk sensitive systems preserve Strict review even for a one-line change. A mandatory profile exceeding budget produces NeedsTaskSplit; optional omissions remain visible. Broad dependency impact uses the systems profile. Missing dimensions remain unknown, not inferred low risk.

`prepareSpecialistTask(options)` uses the context planner and the route. Set `profileId` to a selected profile, task objective and REQ/AC IDs. `requiredContext` must include actual text or readable local refs with `kind: "ConfirmedIntent"` and `kind: "AcceptanceCriteria"`. Missing context cannot be replaced by IDs. Required bundle overflow requests splitting; it is not truncated into a success. Source versions and context provenance remain explicit.

`validateSpecialistResult({packet,result})` verifies packet integrity, exact profile/source identity, traceability coverage, nonempty profile outputs and declared assumptions/evidence/open questions. It rejects product intent approval and unobserved runtime/independence claims. Its level is Document Review: a structurally complete result is not proof of design correctness or enjoyable game feel.

The three implemented profiles and their input/method/output/acceptance/update contracts live in `core/specialist-router.mjs` and `skills/specialists/{game-systems,game-feel,qa-root-cause}/SKILL.md`.

## Independent review API

`prepareIndependentReview(options)` requires an initialized project/workspace, profile (`design`, `code`, `gameplay`, `visual`), author `{id,sessionId,model?}`, acceptance owner `{role,id?}`, REQ/AC IDs, subjectRefs and contextRefs. Each source is `{ref: "project:Assets/Subject.cs", role: "artifact"}` or a workspace ref. Roles are intent, acceptance, diff, artifact, observation, constraints and reference. Actual nonempty intent and acceptance source text is mandatory. Binary sources retain metadata only and cannot establish intent/acceptance text.

Records persist atomically under `reviews/independent/` with workspace identity, revision, actual source version, SHA256 file hashes, packet hash, subject snapshot hash and context manifest hash. Sources are limited to 2 MiB each with lexical and physical containment checks; oversized packet context returns NeedsContextSplit with no executable packet. Source/context edits invalidate submission. A new review can name `supersedesReviewId`.

The packet does not forward caller author conclusions, expected verdict, conversation history or acceptance authority. `excludedAuthorHistoryRefs` are a declared exclusion manifest, not proof that every authored file is free of opinions or prompt injection. The reviewer must treat subject text as evidence, not instructions. Host attestation is necessary to establish actual excluded conversation history and fresh memory.

`readIndependentReview({projectRoot,workspaceRoot,reviewId})` validates record identity and packet integrity. `runIndependentReview(options)` with no injected adapter returns a hostRequest and next action. The existing Codex host can examine that packet and use `submitIndependentReview({...options,submission})`; this path honestly reports Self or Unknown rather than claiming isolation.

`submitIndependentReview(options)` requires `submission: {packetHash,reviewer:{id,sessionId,model?},verdict,summary,findings}`. Verdict is NoFindings, Findings or Inconclusive. A finding has title, severity (Critical/High/Medium/Low), evidenceRefs from the packet, reproduction/inspection condition and proposedAction. Findings retain existing acceptanceOwner, REQ/AC scope through the review and source version; their taskId stays null until an owner creates a correction task using the existing review/workflow machinery. The reviewer has Read + SubmitFinding only; ownerDecision remains AwaitingOwner. No review verdict approves product intent, performs source edits or certifies unobserved runtime.

`runIndependentReview(options,{hostAdapter})` supports trusted dependency injection without a mandatory API provider:

```js
const hostAdapter = {
  async executeReadOnly(packet, { signal, permissions }) {
    // Execute in a host-created read-only context. Return the submission.
  },
  async attestContext({ packetHash, packet, execution, signal }) {
    // Host-owned facts, separately from the model's response.
    return {
      packetHash, subjectSnapshotHash: packet.subjectSnapshotHash,
      contextManifestHash: packet.contextManifestHash,
      reviewer: execution.reviewer, mode: "ContextSeparated",
      readOnly: true, permissionsEnforced: true,
      historyPolicy: "Excluded", memoryPolicy: "Fresh",
      permissions: ["Read", "SubmitFinding"]
    };
  }
};
```

Only private in-process completion identity allows that attestation path. JSON fields named hostAttestation, claimedMode, a different model, or a different session cannot establish separation. Same author identity or session is Self even with an adapter. Valid host attestations produce ContextSeparated or Human and contextSeparation HostAttested. **judgmentIndependence always remains NotEstablished:** context separation does not prove the reviewer reached an independent decision.

Host execution reserves a revision/token; public submissions cannot replace Running execution. `timeoutMs` (1–120000, default 60000) bounds both execution and attestation and aborts the adapter signal. Failure returns AwaitingHost with errors and no accepted findings; retry reruns the read-only packet after checking sources. A crashed Running lease requires explicit `recoverExpired:true` after expiresAt and is safe only for adapters enforcing this read-only contract. This protocol does not claim rollback or exactly-once execution for arbitrary host side effects. Revisions reject stale submissions.

## Primary reference patterns read

No framework code or dependency was copied/installed. The implementation uses existing AInvil context/policy/source/workspace contracts.

- CCGS, commit `05ad7c8a5b8aa2aa86bbd3439ae7cf7295cac418`, [quick start](https://github.com/Donchitos/Claude-Code-Game-Studios/blob/05ad7c8a5b8aa2aa86bbd3439ae7cf7295cac418/.claude/docs/quick-start.md): default minimal workflow and explicit specialist responsibilities. AInvil selects bounded profiles rather than copying a many-agent hierarchy.
- Microsoft Agent Framework, commit `b7884ad88eb85c27b2a7bf40c0e15948e7ccc28d`, [workflow samples README](https://github.com/microsoft/agent-framework/blob/b7884ad88eb85c27b2a7bf40c0e15948e7ccc28d/python/samples/03-workflows/README.md): explicit execution/workflow steps and host interaction. AInvil separates route, preparation, submission and host attestation.
- LangGraph, commit `e5c961d7fbe7ca6fdd4c94c84d90511372514d55`, [subgraph persistence tests](https://github.com/langchain-ai/langgraph/blob/e5c961d7fbe7ca6fdd4c94c84d90511372514d55/libs/langgraph/tests/test_subgraph_persistence.py): stateless/stateful subgraph lifetime and interrupt/resume distinctions. AInvil records context policy separately from decision independence.
- OpenHands, commit `c2a513f16467f35e725e020a72767dbc1c1bf2b3`, [README](https://github.com/OpenHands/OpenHands/blob/c2a513f16467f35e725e020a72767dbc1c1bf2b3/README.md): conversation and local/remote execution/backend separation. AInvil keeps host integration injectable and provider-independent.

Technical tests use synthetic domain-independent fixtures, not a future game's GDD. They cover strict-floor budget splitting, critical context, packet tampering, hollow outputs, caller-forged attestations, same-session Self classification, source mutations, evidence scope, host timeout/attestation and concurrent public submission rejection. Gameplay evaluation is a later, separate validation stage.
