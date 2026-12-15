import { digest, findingsReport, finite, identifier, index, integer, object, requireThat, rows } from "./production-qa-shared.mjs";

const origins = ["fixture", "editor", "device"];
const numericMetrics = ["minFps", "maxFrameTimeMs", "maxCpuMs", "maxGpuMs", "maxMemoryMb", "maxMemoryGrowthMb"];

function rect(value, label) {
  const { x, y, width, height } = object(value, label);
  return { x: finite(x, label, -1e6, 1e6), y: finite(y, label, -1e6, 1e6),
    width: finite(width, label, Number.EPSILON, 1e6), height: finite(height, label, Number.EPSILON, 1e6) };
}

const contained = (inner, outer) => inner.x >= outer.x && inner.y >= outer.y
  && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
const intersects = (a, b) => a.x < b.x+b.width && b.x < a.x+a.width && a.y < b.y+b.height && b.y < a.y+a.height;

export function verifyPlatformMatrix({ expected, observations } = {}) {
  const cells = index(rows(expected, "matrix cells", 256, 1), "matrix cell");
  const records = index(rows(observations, "observations", 256), "observation");
  const groups = new Map(), findings = [], evaluatedCells = [];
  for (const id of records.keys()) requireThat(cells.has(id), `Observation outside requested matrix: ${id}`);
  for (const [id, cell] of cells) {
    requireThat(origins.includes(cell.origin), "Unknown required observation origin");
    const viewport = { x: 0, y: 0, width: integer(cell.width, "viewport width", 1, 32768), height: integer(cell.height, "viewport height", 1, 32768) };
    for (const key of ["platform", "locale", "input"]) identifier(cell[key], key);
    const report = (severity, code, details = {}) => findings.push({ severity, code, cellId: id, ...details });
    const controls = index(rows(cell.controls ?? [], "expected controls", 512), "control");
    const steps = index(rows(cell.steps ?? [], "expected steps", 128), "step");
    for (const step of steps.values()) identifier(step.channel, "required observation channel");
    const budgets = Object.entries(object(cell.budgets ?? {}, "performance budgets"));
    for (const [metric, limit] of budgets) {
      requireThat(numericMetrics.includes(metric), `Unknown performance metric: ${metric}`);
      finite(limit, "performance budget", 0);
    }
    if (cell.parityGroup !== undefined) {
      identifier(cell.parityGroup, "parity group");
      requireThat(typeof cell.parityInputHash === "string" && /^[a-f0-9]{64}$/.test(cell.parityInputHash),
        "Parity group requires a canonical hash for the common initial state, seed and commands");
      if (!groups.has(cell.parityGroup)) groups.set(cell.parityGroup, { count: 0, reference: null });
    }
    const observed = records.get(id);
    if (!observed) {
      report("missing", "MissingObservation");
      continue;
    }
    if (["width", "height", "platform", "locale", "input", "origin"].some((field) => cell[field] !== observed[field])
      || typeof observed.evidenceRef !== "string" || !observed.evidenceRef.trim()) {
      report("missing", "ObservationProvenanceMismatch", { requiredOrigin: cell.origin, submittedOrigin: observed.origin });
      continue;
    }
    const safe = rect(observed.safeArea, "safe area");
    if (!contained(safe, viewport)) report("fail", "InvalidSafeArea");
    const elements = index(rows(observed.controls ?? [], "observed controls", 512), "observed control");
    const overlapGroups = new Map();
    for (const [controlId, contract] of controls) {
      const element = elements.get(controlId);
      if (!element) {
        report("missing", "MissingControl", { controlId });
        continue;
      }
      const bounds = rect(element.bounds, "control bounds");
      if (!contained(bounds, contract.safe === false ? viewport : safe)) report("fail", "ControlClipped", { controlId });
      if (contract.minHit !== undefined && Math.min(bounds.width, bounds.height) < finite(contract.minHit, "min hit size", 0)) report("fail", "HitAreaTooSmall", { controlId });
      if (contract.checkText) {
        if (typeof element.textFits !== "boolean") report("missing", "MissingTextMeasurement", { controlId });
        else if (!element.textFits) report("fail", "TextOverflow", { controlId });
      }
      if (contract.overlapGroup) {
        const group = overlapGroups.get(contract.overlapGroup) ?? [];
        for (const other of group) if (intersects(bounds, other.bounds)) report("fail", "ControlOverlap", { controlId, otherId: other.id });
        group.push({ id: controlId, bounds });
        overlapGroups.set(contract.overlapGroup, group);
      }
    }
    const observedSteps = index(rows(observed.steps ?? [], "observed steps", 128), "observed step");
    for (const [stepId, contract] of steps) {
      const step = observedSteps.get(stepId);
      if (!step || contract.channel !== step.channel || typeof step.passed !== "boolean") report("missing", "MissingRequiredInteractionPath", { stepId });
      else if (!step.passed) report("fail", "InteractionFailed", { stepId });
    }
    for (const [metric, limit] of budgets) {
      const value = observed.metrics?.[metric];
      if (!Number.isFinite(value) || value < 0) report("missing", "MissingPerformanceMeasurement", { metric });
      else if (metric === "minFps" ? value < limit : value > limit) report("fail", "OverPerformanceBudget", { metric, value, limit });
    }
    if (cell.parityGroup !== undefined) {
      if (observed.parityInputHash !== cell.parityInputHash || !observed.parity || !Object.hasOwn(observed.parity, "state")
        || !Object.hasOwn(observed.parity, "rng")) report("missing", "MissingComparableState", { group: cell.parityGroup });
      else {
        const hash = digest({ state: observed.parity.state, rng: observed.parity.rng }), group = groups.get(cell.parityGroup);
        const reference = group.reference;
        if (!reference) group.reference = { hash, id, inputHash: cell.parityInputHash };
        else if (reference.inputHash !== cell.parityInputHash) report("missing", "ParityInputsDiffer", { referenceCell: reference.id });
        else if (reference.hash !== hash) report("fail", "StateOrRngMismatch", { referenceCell: reference.id });
        if (!reference || reference.inputHash === cell.parityInputHash) group.count += 1;
      }
    }
    evaluatedCells.push({ id, origin: observed.origin, evidenceRef: observed.evidenceRef });
  }
  for (const [group, { count }] of groups) if (count < 2) findings.push({ severity: "missing", code: "MissingParityPair", group });
  return findingsReport(findings, { evaluatedCells, expectedCells: cells.size,
    limitation: "Submitted observations only; provenance is declared by the caller. Editor and fixture observations cannot fill device cells." });
}
