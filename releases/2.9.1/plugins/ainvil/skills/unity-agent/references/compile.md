# Unity Agent · Compile

## Compile Recovery Loop

After script or package changes:

```text
Compile -> Console/Doctor Review -> Fix Attempt 1 -> Compile -> Fix Attempt 2 -> Compile
```

- Make at most two automatic recovery attempts.
- Fix only errors caused by the current task or clearly required by the active requirement.
- Do not rewrite unrelated user changes.
- If compile still fails, mark affected `TASK-*` as `Blocked`, report compiler errors, affected files, affected IDs, validation level, confidence, and next owner.
