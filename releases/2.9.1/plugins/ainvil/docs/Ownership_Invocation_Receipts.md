# Owned component invocation receipts

Requirement: `REQ-AINVIL2-EXEC-001`. This is a local Bridge ownership contract, not Backend certification.

The HTTP response `result` contains the component invocation receipt. Its own `result` field is the user method's return value, serialized by `MethodResultToJson`. There is no separate `returnValue` field. A method returning a JSON string still returns a JSON **string**, not an object. Cold legacy calls retain their existing response shape.

```json
{
  "result": {
    "ok": true,
    "targetPath": "Driver",
    "componentType": "Example.Driver",
    "methodName": "GetDebugStateJson",
    "returnType": "System.String",
    "result": "{\"ready\":true,\"sessionId\":\"session\"}",
    "invocation": {
      "backendInstanceId": "instance",
      "workspaceInstanceId": "workspace",
      "operationId": "ATTEMPT-original",
      "sessionId": "session",
      "targetPath": "Driver",
      "componentType": "Example.Driver",
      "methodName": "GetDebugStateJson"
    }
  }
}
```

`DispatchOwned` first enforces the existing ownership proof, instance, generation, expiry and command fences. After a successful invocation, `BindInvocationOwnership` adds metadata from that fenced owner and the actual invocation receipt. The user payload never supplies the trusted operation/workspace/backend identity. `BeginOperation` binds its session to its original operation arguments and matching driver receipt. Other state receipts must match the established session. The component's existing short `Type.Name` spelling remains supported; an explicitly qualified namespace cannot be substituted.

`ObserveDriver` validates the invocation receipt before reading any user payload. JObject payloads remain objects. Only `GetDebugStateJson` and `GetTraceJson` returning `System.String` explicitly allow parsing an object from JSON text. The original string in the receipt is not replaced. Ordinary strings, malformed JSON, JSON scalars, arrays, null and absent payloads cannot serve as driver observations. Methods on other components retain their ordinary payload contracts.

Only `GetState`, `BeginOperation`, `GetOperationState`, `StopOperation` and `RestoreOperation` provide lifecycle observations. Their accepted operation/session identity and boolean state fields are checked. An initial pre-Begin `GetState` discovers the driver session without inheriting a prior operation's stop/restoration flags. Generic debug payloads cannot certify quiescence or restoration even if they contain similarly named properties. Payload identity, when present, must agree with the trusted invocation metadata.

Invocation or observation failures stay inside the existing dispatch error boundary. The original error propagates, and potentially applied effects leave an uncertain command requiring reconciliation. Persistence failures are logged without replacing that original error. The existing stop/restoration readback and immutable collection/Commit contracts remain authoritative. Unknown effects never authorize automatic release.

Evidence and limitations: `docs/ainvil/I5_OBSERVER_RECOVERY_REPORT.ko.md` in the host repository. Native fixture results are partial; the final short-name compatibility revision has exact-C# and Node coverage, but has not been loaded in a new Unity process. Do not infer permission to rerun a game or migrate any historical Owner.
