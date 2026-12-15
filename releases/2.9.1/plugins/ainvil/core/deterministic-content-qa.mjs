import { digest, findingsReport, identifier, index, integer, object, requireThat, rows } from "./production-qa-shared.mjs";

const modes = ["golden", "repeat", "restored", "reference"];

function findCycle(edges) {
  const state = new Map();
  for (const start of edges.keys()) {
    if (state.has(start)) continue;
    const path = [{ id: start, next: 0 }];
    state.set(start, "open");
    while (path.length) {
      const frame = path.at(-1), next = edges.get(frame.id)[frame.next++];
      if (next === undefined) {
        state.set(frame.id, "closed");
        path.pop();
      } else if (state.get(next) === "open") {
        return [...path.slice(path.findIndex(({ id }) => id === next)).map(({ id }) => id), next];
      } else if (!state.has(next)) {
        state.set(next, "open");
        path.push({ id: next, next: 0 });
      }
    }
  }
  return null;
}

function validateTrace(test, trace, mode, content, report, maxDepth) {
  object(trace, mode);
  requireThat(trace.seed === test.seed && digest(trace.initialState) === digest(test.initialState),
    `${test.id}/${mode} has a different seed or initial state`);
  const steps = rows(trace.steps, "trace steps", test.commands.length, test.commands.length);
  let previousDraw = integer(test.initialRngCount ?? 0, "initial RNG count", 0, Number.MAX_SAFE_INTEGER);
  return steps.map((step, stepIndex) => {
    object(step, "trace step");
    const scope = { caseId: test.id, mode, step: stepIndex };
    requireThat(digest(step.command) === digest(test.commands[stepIndex]), `${test.id}/${mode} has a different command at ${stepIndex}`);
    const events = rows(step.events, "events", 4096);
    const depths = new Map();
    for (const event of events) {
      const id = identifier(event?.id, "event ID");
      identifier(event.kind, "event kind");
      object(event.payload, "event payload");
      requireThat(!depths.has(id), `Duplicate event in step: ${id}`);
      const depth = event.parentId == null ? 1 : (depths.get(event.parentId) || 0) + 1;
      if (event.parentId != null && !depths.has(event.parentId)) report("fail", "InvalidEventParent", { ...scope, eventId: id });
      if (depth > maxDepth) report("fail", "EffectDepthLimit", { ...scope, eventId: id, depth });
      if (event.contentId != null && !content.has(event.contentId)) report("fail", "UnknownEventContent", { ...scope, contentId: event.contentId });
      depths.set(id, depth);
    }
    const rng = rows(step.rng, "RNG draws", 4096);
    for (const draw of rng) {
      const position = integer(draw?.position, "RNG position", 1, Number.MAX_SAFE_INTEGER);
      identifier(draw.stream, "RNG stream");
      requireThat(Object.hasOwn(draw, "value"), "RNG draw requires a value");
      if (position !== previousDraw + 1) report("fail", "RngSequenceGap", { ...scope, expected: previousDraw + 1, actual: position });
      previousDraw = position;
    }
    return { events, rng, stateHash: digest(object(step.state, "step state")) };
  });
}

export function verifyDeterministicContent({ content, cases, requiredModes = modes, maxDepth = 32 } = {}) {
  const catalog = index(rows(content, "content", 10000, 1), "content");
  index(rows(cases, "cases", 1024, 1), "case");
  const required = new Set(rows(requiredModes, "required modes", modes.length, 1));
  requireThat(required.has("golden") && [...required].every((mode) => modes.includes(mode)), "Required modes must include golden");
  integer(maxDepth, "max effect depth", 1, 256);
  const findings = [];
  const report = (severity, code, scope) => findings.push({ severity, code, ...scope });
  const edges = new Map();
  const covered = new Set();
  for (const [id, entry] of catalog) {
    const calls = rows(entry.calls ?? [], "synchronous calls", 256);
    for (const ref of [...rows(entry.references ?? [], "references", 512), ...calls]) {
      identifier(ref, "content reference");
      if (!catalog.has(ref)) report("fail", "UnknownContentReference", { contentId: id, reference: ref });
    }
    edges.set(id, calls.filter((ref) => catalog.has(ref)));
  }
  const cycle = findCycle(edges);
  if (cycle) report("fail", "UnboundedCallCycle", { path: cycle });
  for (const test of cases) {
    if (typeof test.seed === "string") identifier(test.seed, "canonical seed");
    else integer(test.seed, "numeric seed", 0, Number.MAX_SAFE_INTEGER);
    object(test.initialState, "initial state");
    rows(test.commands, "commands", 1024, 1);
    rows(test.contentIds, "case content IDs", 1000, 1);
    rows(test.acceptanceIds, "case acceptance IDs", 64, 1).forEach((id) => identifier(id, "acceptance ID"));
    for (const id of test.contentIds) requireThat(catalog.has(id), `Unknown case content: ${id}`);
    const traces = object(test.traces, "traces"), scope = { caseId: test.id, contentIds: test.contentIds, acceptanceIds: test.acceptanceIds };
    const before = findings.length;
    const results = new Map();
    for (const [mode, trace] of Object.entries(traces)) {
      requireThat(["actual", ...modes].includes(mode), `Unknown trace mode: ${mode}`);
      if (mode === "restored") {
        integer(trace?.resumedAfter, "resumedAfter", 0, test.commands.length - 1);
        object(trace.checkpointState, "restored checkpoint state");
        integer(trace.checkpointRngCount, "restored checkpoint RNG count", 0, Number.MAX_SAFE_INTEGER);
      }
      results.set(mode, validateTrace(test, trace, mode, catalog, report, maxDepth));
    }
    const actual = results.get("actual");
    for (const mode of new Set(["actual", ...required])) if (!results.has(mode)) report("missing", "MissingTrace", { ...scope, mode });
    if (!actual) continue;
    for (const [mode, expected] of results) {
      if (mode === "actual") continue;
      const start = mode === "restored" ? traces.restored.resumedAfter : 0;
      if (mode === "restored") {
        const stateHash = start ? actual[start - 1].stateHash : digest(test.initialState);
        const priorDraws = traces.actual.steps.slice(0, start).flatMap(({ rng }) => rng);
        const rngCount = priorDraws.at(-1)?.position ?? test.initialRngCount ?? 0;
        if (digest(traces.restored.checkpointState) !== stateHash || traces.restored.checkpointRngCount !== rngCount) {
          report("fail", "RestoreCheckpointMismatch", { ...scope, mode, step: start, expectedRngCount: rngCount });
        }
      }
      for (let step = start; step < actual.length; step += 1) {
        const fields = ["events", "rng", "stateHash"].filter((field) => digest(actual[step][field]) !== digest(expected[step][field]));
        if (fields.length) {
          report("fail", "TraceMismatch", { ...scope, mode, step, fields, reproduction: {
            seed: test.seed, initialStateHash: digest(test.initialState), prefixLength: step + 1
          } });
          break;
        }
      }
    }
    if (before === findings.length) {
      const exercised = new Set(actual.flatMap(({ events }) => events.map(({ contentId }) => contentId)));
      for (const id of test.contentIds) if (exercised.has(id)) covered.add(id);
    }
  }
  const missing = [...catalog.keys()].filter((id) => !covered.has(id));
  for (const contentId of missing) report("missing", "NoPassingSemanticCase", { contentId });
  return findingsReport(findings, { coveredContentIds: [...covered], contentCount: catalog.size,
    limitation: "Trace data only. The caller supplies approved goldens and records engine runs, save/load and reference calculations." });
}

export function draftGoldenContentCases({ content, cases, requiredModes, maxDepth } = {}) {
  const declared = index(rows(cases, "golden case specs", 1024, 1), "golden case");
  const draftCases = [...declared.values()].map(({ id, seed, initialState, initialRngCount, contentIds, acceptanceIds, expected }) => {
    const steps = rows(expected, "authored expected steps", 1024, 1);
    for (const step of steps) requireThat(Object.hasOwn(object(step, "expected step"), "command"), "Expected step requires a command");
    return { id, seed, initialState, ...(initialRngCount !== undefined && { initialRngCount }),
      contentIds, acceptanceIds, commands: steps.map(({ command }) => command),
      traces: { golden: { seed, initialState, steps } } };
  });
  const draft = { content, cases: draftCases, ...(requiredModes !== undefined && { requiredModes }),
    ...(maxDepth !== undefined && { maxDepth }) };
  const report = verifyDeterministicContent(draft);
  return { status: report.status === "Fail" ? "Fail" : "Draft", findings: report.findings.filter(({ severity }) => severity === "fail"),
    draft, limitation: "Compiles authored expectations into a verifier request. Engine evidence and independent approval remain separate." };
}

// In-process callers supply the fresh-state replay. Automation requests cannot inject executable callbacks.
export async function minimizeFailingCommands(commands, reproduce, maxRuns = 64) {
  rows(commands, "commands", 1024, 1);
  requireThat(typeof reproduce === "function", "A replay callback is required");
  integer(maxRuns, "maximum replay runs", 2, 1024);
  const original = await reproduce(structuredClone(commands));
  identifier(original, "original failure signature");
  let runs = 1, current = [...commands], index = 0;
  while (index < current.length && runs < maxRuns) {
    const candidate = current.filter((_, i) => i !== index);
    runs += 1;
    if (await reproduce(structuredClone(candidate)) === original) {
      current = candidate;
      index = 0;
    } else index += 1;
  }
  return { commands: current, runs, failureSignature: original, singleRemovalMinimal: index === current.length };
}
