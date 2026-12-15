// Explicit local artifact actions only. This does not authorize product decisions or Unity mutations.
const supported = new Set(["RunBenchmark", "RefreshIndex", "RetrieveContext", "AssessEvidence", "GenerateHandoff"]);
const forbiddenParameters = ["outputPath", "storePath", "reportPath", "workspaceRoot", "handlers", "recordWriter"];

export function createLocalArtifactTransition(options = {}) {
  rejectArtifactOutputParameters(options);
  const type = options.type;
  if (!supported.has(type)) throw new Error(`Unsupported local artifact transition: ${type}`);
  const parameters = { projectRoot: options.projectRoot || null, query: options.query || "", maxChars: options.maxChars || 12000,
    maxResults: options.maxResults || 8, hops: options.hops ?? 1, packet: options.packet || null };
  if (["RefreshIndex", "RetrieveContext"].includes(type) && !parameters.projectRoot) throw new Error(`${type} requires projectRoot.`);
  if (type === "RetrieveContext" && !parameters.query.trim()) throw new Error("RetrieveContext requires a query.");
  if (type === "GenerateHandoff" && !parameters.packet) throw new Error("GenerateHandoff requires a packet.");
  const transitionId = `TRANS-Local-${type}`;
  const transition = { transitionId, transitionType: type, targetArtifactId: `LOCAL-${type}`, status: "Available", prerequisites: [], missingPrerequisites: [], evidenceRefs: [] };
  return {
    transitionId, parameters,
    report: { reportId: `WFR-Local-${type}`, nextAction: null },
    plan: { planId: `WTP-Local-${type}`, transitionCandidates: [transition] },
    approval: { approvalId: `WTA-Local-${type}`, approvalRecords: [{ transitionId, transitionType: type, approvalClass: "AutoEligible", executionReadiness: "Ready", evidenceRefs: [], missingEvidence: [], missingReviews: [] }] }
  };
}

export function rejectArtifactOutputParameters(parameters = {}) {
  for (const key of forbiddenParameters) if (Object.hasOwn(parameters, key)) throw new Error(`Local artifact tasks do not accept ${key}; outputs use fixed workspace paths.`);
}

export function validateLocalArtifactExecutionRecord(record = {}) {
  const errors = [];
  const type = record.transitionType;
  if (!supported.has(type)) errors.push("Unsupported local artifact transition type.");
  if (record.transitionId !== `TRANS-Local-${type}`) errors.push("Local transition ID does not match its supported type.");
  const inputs = record.inputs || {};
  for (const [field, expected] of [["sourceReportId", `WFR-Local-${type}`], ["sourcePlanId", `WTP-Local-${type}`], ["sourceApprovalId", `WTA-Local-${type}`],
    ["transitionId", record.transitionId], ["targetArtifactId", `LOCAL-${type}`]]) {
    if (inputs[field] !== expected) errors.push(`Invalid local execution ${field}.`);
  }
  try { rejectArtifactOutputParameters(inputs.parameters); } catch (error) { errors.push(error.message); }
  if (record.approvalClass !== "AutoEligible") errors.push("Local artifact approval must be AutoEligible.");
  if (record.status === "Succeeded" && (inputs.mode !== "apply" || inputs.allowMutations !== true)) errors.push("Succeeded local artifacts require explicit applied execution.");
  const allowed = type === "RunBenchmark" ? ["benchmarks/reports/latest-benchmark-report.md", "benchmarks/reports/latest-benchmark-report.json"]
    : [`reports/artifact_tasks/${type}-latest.json`, ...(type === "RefreshIndex" ? ["index/project-index.json"] : [])];
  for (const file of [...(record.outputs?.createdFiles || []), ...(record.outputs?.updatedFiles || [])]) {
    if (!allowed.includes(file)) errors.push(`Unsupported local artifact output: ${file}`);
  }
  return { valid: errors.length === 0, errors };
}
