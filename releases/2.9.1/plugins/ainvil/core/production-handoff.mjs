// REQ-AINVIL-WORKFLOW-002: handoffs preserve intent and explicit evidence boundaries.
const owners = new Set(["Director Layer", "Orchestrator", "GDD Agent", "Unity Agent", "Input Agent", "User"]);

export function validateProductionHandoff(packet = {}, policy = null) {
  if (!packet || typeof packet !== "object" || Array.isArray(packet)) return { valid: false, errors: ["Handoff must be an object."], nextOwner: null };
  const errors = [];
  for (const field of ["objective", "currentOwner", "nextOwner", "validationLevel", "confidence"]) {
    if (typeof packet[field] !== "string" || !packet[field].trim()) errors.push(`Missing ${field}.`);
  }
  for (const field of ["currentOwner", "nextOwner"]) {
    if (packet[field] && !owners.has(packet[field])) errors.push(`Unsupported ${field}: ${packet[field]}.`);
  }
  for (const [field, prefix] of [["featureIds", "FEAT-"], ["requirementIds", "REQ-"], ["taskIds", "TASK-"], ["acceptanceIds", "AC-"]]) {
    if (!Array.isArray(packet[field]) || packet[field].length === 0 || packet[field].some((id) => typeof id !== "string" || !id.startsWith(prefix) || id.length === prefix.length)) {
      errors.push(`${field} requires non-empty stable ${prefix} IDs.`);
    }
  }
  for (const field of ["relevantDocuments", "expectedOutputs"]) {
    if (!Array.isArray(packet[field]) || !packet[field].length || packet[field].some((item) => typeof item !== "string" || !item.trim())) {
      errors.push(`${field} requires exact non-empty paths or artifact descriptions.`);
    }
  }
  for (const field of ["reviewIds", "openQuestions", "risks"]) {
    if (!Array.isArray(packet[field]) || packet[field].some((item) => typeof item !== "string" || !item.trim())) errors.push(`${field} must be an explicit array of non-empty strings.`);
  }
  if (!["High", "Medium", "Low"].includes(packet.confidence)) errors.push("confidence must be High, Medium, or Low.");
  const levels = ["Not Checked", "Document Review", "Static Analysis", "Unity Inspection", "Compile Verified", "Play Mode Verified", "Runtime Tested", "Visual Verified", "User Confirmed"];
  if (!levels.includes(packet.validationLevel)) errors.push("Unknown validation level.");
  if (packet.validationLevel && packet.validationLevel !== "Not Checked" && (!Array.isArray(packet.evidenceRefs) || !packet.evidenceRefs.length
    || packet.evidenceRefs.some((ref) => typeof ref !== "string" || !ref.trim()))) {
    errors.push("A claimed validation level requires evidenceRefs.");
  }
  if (policy?.mode === "strict" && !packet.reviewIds?.length) errors.push("Strict handoffs require review references.");
  return { valid: errors.length === 0, errors, nextOwner: packet.nextOwner || null };
}
