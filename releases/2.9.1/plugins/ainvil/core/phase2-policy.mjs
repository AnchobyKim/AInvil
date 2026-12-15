// Phase 2 M05-B. Opt-in experiment; a contract constrains submissions, never grants authority.
import { executionFingerprint, getIntegratedContractSupport } from "./execution-contract.mjs";
import { routeSpecialistTask } from "./specialist-router.mjs";
import { planTaskContext } from "./context-planner.mjs";
import { resolveWorkflowPolicy } from "./workflow-policy.mjs";

export const policyExperiment = "M05-B/1";
export const usingContract = run => run?.policy?.phase2Contract === policyExperiment;
const unique = list => [...new Set(list)];
const equal = (a, b) => executionFingerprint(a) === executionFingerprint(b);
const fail = code => { throw Object.assign(new Error(code + ": refresh or split the experimental request; no authority granted"), {code}); };
const qa = "qa-root-cause";
const flag = value => value === undefined ? "omitted" : value;
const ids = entries => entries.map(p => p.profileId);
const outputsRequired = (run, stage) => [run.task.requireSpecialists, stage.requireSpecialists, stage.task?.requireSpecialists].includes(true);

export function checkExperiment(plan) {
  if (plan?.policy?.phase2Contract === undefined) return [];
  if (!usingContract(plan)) return ["Unsupported phase2Contract"];
  const errors = [];
  if (plan.integrated !== undefined) errors.push("M05-B is scoped to offline non-integrated experimental plans");
  for (const task of [plan.task, ...(Array.isArray(plan.stages) ? plan.stages.map(s => s?.task) : [])]) {
    if (task?.requireIndependentReview !== undefined)
      errors.push("Declare requireIndependentReview on the plan or Review stage, not task");
    if (task?.requireSpecialists !== undefined && typeof task.requireSpecialists !== "boolean")
      errors.push("Explicit requireSpecialists must be boolean");
    if (task?.specialists !== undefined && !Array.isArray(task.specialists))
      errors.push("Explicit specialists must be a list");
  }
  return errors;
}

// Bind the experiment to its implementation and immutable inputs. Not a signature or host attestation.
export async function pinExperiment(run, planHash, declaration) {
  return {schemaVersion: policyExperiment, planHash,
    declaredReview: flag(declaration),
    implementationFingerprint: (await getIntegratedContractSupport()).implementationFingerprint,
    scope: executionFingerprint([run.projectId, run.workspaceInstanceId, run.runId])};
}
export async function checkPin(run, planHash) {
  const pin = run.experimentalRoutingPin;
  if (!usingContract(run) || !pin || ![true,false,"omitted"].includes(pin.declaredReview)
    || (pin.declaredReview === true) !== run.requireIndependentReview
    || !equal(pin, await pinExperiment(run, planHash, pin.declaredReview))
    || !equal(resolveWorkflowPolicy(run.policy, run.task), run.resolvedPolicy)) fail("ExperimentalPolicyDrift");
}

export function retainFloors(run, task) {
  // A nested override cannot erase a plan-level role, mandatory ref, or a strict QA floor.
  const mandatory = unique([...(run.task.specialists || []), ...(task.specialists || [])]);
  if (run.resolvedPolicy.mode === "strict") {
    const effective = resolveWorkflowPolicy(run.policy, {...task, risk: task.risk === "unknown" ? "high" : task.risk});
    if (effective.mode !== "strict" && !mandatory.includes(qa)) mandatory.push(qa);
  }
  task.specialists = mandatory;
  for (const name of ["changesVision","changesConfirmedIntent","changesCoreLoop"]) {
    if (run.task[name]) task[name] = true;
  }
  if (run.task.requiredRefs || task.requiredRefs) {
    for (const refs of [run.task.requiredRefs, task.requiredRefs]) if (refs !== undefined && !Array.isArray(refs)) fail("InvalidRequiredRefs");
    task.requiredRefs = unique([...(run.task.requiredRefs || []), ...(task.requiredRefs || [])]);
  }
}

// Collect required documents in declaration order; reject incompatible meanings for one ref.
export function mandatoryContext(run, stage) {
  const sources = new Map();
  for (const entries of [run.task.requiredContext, stage.requiredContext, stage.task?.requiredContext]) {
    if (entries === undefined) continue;
    if (!Array.isArray(entries)) fail("InvalidRequiredContext");
    for (const entry of entries) {
      if (!entry || typeof entry.ref !== "string") fail("InvalidRequiredContext");
      if (sources.has(entry.ref) && !equal(sources.get(entry.ref),entry)) fail("RequiredContextConflict");
      sources.set(entry.ref, entry);
    }
  }
  return [...sources.values()];
}

// Keep advice, preparation and result duties distinct. Mandatory knowledge does not start an agent.
export function buildObligations(run, stage, routing) {
  const strict = run.resolvedPolicy.mode === "strict" || routing.policy.mode === "strict";
  const bulk = outputsRequired(run,stage);
  const required = unique([...ids([...routing.selected, ...routing.omitted].filter(r => r.required)),
    ...(bulk ? ids(routing.selected) : []), ...(strict ? [qa] : [])]);
  const submit = unique([...(bulk ? ids(routing.selected) : []), ...(strict ? [qa] : [])]);
  const explicit = stage.type === "Review" && (stage.requireIndependentReview === true || run.requireIndependentReview === true);
  const recommended = routing.independentReviewRequired || strict;
  const checks = [...run.resolvedPolicy.requiredChecks];
  const release = run.task.commercialRelease === true || run.stages.some(s => s.type === "Release");
  return {
    schemaVersion: policyExperiment, strict, stageId: stage.id,
    requiredPreparation: required, requiredSubmission: submit,
    independentReview: { requiredNow: explicit, plan: run.experimentalRoutingPin.declaredReview,
      reviewStage: flag(stage.requireIndependentReview), ownerAcceptanceSeparate: true },
    recommendations: { independentReview: recommended && !explicit, profiles: ids(routing.selected).filter(p => !required.includes(p)) },
    userApproval: { required: routing.userDecisionRequired, grantedHere: false },
    executionEvidence: { requiredChecks: checks, verifiedHere: false },
    releaseApproval: { required: release, grantedHere: false },
    workflowReviews: [...run.resolvedPolicy.requiredReviews],
    stageSignals: {checks: routing.policy.requiredChecks, reviews: routing.policy.requiredReviews},
    routingFingerprint: executionFingerprint(routing),
    agentExecution: "NotAuthorizedByThisContract",
    flags: {planSpecialists: flag(run.task.requireSpecialists), stageSpecialists: flag(stage.requireSpecialists),
      taskSpecialists: flag(stage.task?.requireSpecialists), outputFloor: bulk ? "AllSelected" : strict ? "StrictQA" : "None"}
  };
}

export function missingPreparation(contract, routing, work) {
  if (routing.status !== "Ready") return true;
  return contract.requiredPreparation.some(id => {
    const p = work.find(w => w.profileId === id);
    return p?.status !== "Ready" || !p.packet || p.packet.profileId !== id || !equal(routing,p.routing);
  });
}

// Called under the production workspace lock, AFTER standard packet validations.
// Do not trust a caller-provided list of duties, or consume historical approvals.
export async function checkExperimentalSubmission({c, run, stage, submission, sourceVersion, expectedRevision}) {
  const request = run.agentRequest;
  if (expectedRevision === undefined || expectedRevision !== run.revision
    || request?.expectedRevision !== run.revision) fail("ExperimentalRevisionRequired");
  if (request.stageId !== stage.id || request.requestId !== stage.requestId
    || request.continuation.sourceVersion !== sourceVersion) fail("ExperimentalSourceChanged");
  const task = {productionStage: {Design:"design", Implement:"implementation", Review:"validation"}[stage.type],
    ...run.task, ...stage.task, objective: stage.objective || run.objective,
    requirementIds: run.requirementIds, acceptanceIds: stage.acceptanceIds || (run.acceptanceIds?.length ? run.acceptanceIds : run.task.acceptanceIds) || []};
  retainFloors(run,task);
  const routing = routeSpecialistTask({ task, policy: run.policy, budget: stage.specialistBudget || run.task.specialistBudget,
    impact: stage.impactReport });
  const contract = buildObligations(run, stage, routing);
  if (!request.obligations || !equal(contract, request.obligations) || !equal(routing, request.specialistRouting)
    || request.independentReview.required !== contract.independentReview.requiredNow
    || missingPreparation(contract, routing, request.specialistWork)) fail("ExperimentalPreparationDrift");
  const supplied = ids(submission.specialistResults || []);
  if (contract.requiredSubmission.some(id => !supplied.includes(id))) fail("ExperimentalResultRequired");
  if (contract.userApproval.required) fail("ExperimentalUserDecisionPending");
  // Re-read the mandatory bundle with the production reader and its budget rules.
  // Optional retrieval is not replayed and no evidence/permission is minted here.
  const refs = await planTaskContext({ ...c, task, sourceVersion,
    requiredContext: mandatoryContext(run, stage),
    budget: { ...(stage.contextBudget || run.task.contextBudget), maxResults: 0 } });
  if (refs.status !== "Ready" || !equal(refs.context.required, request.context.required)
    || !equal(request.context, request.contextPlan.context)) fail("ExperimentalReferenceDrift");
  for (const id of unique([...contract.requiredPreparation,...supplied])) {
    const work = request.specialistWork.find(row => row.profileId === id);
    const { packetHash, ...content } = work.packet;
    if (work.packet.sourceVersion !== sourceVersion || executionFingerprint(content) !== packetHash
      || !equal(work.packet.context, work.contextPlan.context)
      || !equal(work.packet.context.required, refs.context.required)) fail("ExperimentalPacketDrift");
  }
}
