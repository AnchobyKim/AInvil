// Phase 4 explicit integration. No entry point, task, model or outcome issues authority.
// The caller supplies a narrow MCP client, separately granted lease, verified transport,
// immutable journal and disk observer. No live behavior merely by importing.
import {createTaskContract, validatePlan} from './model-led.mjs';
import {executionFingerprint as hash,getIntegratedContractSupport,boundedExecutionCall} from './execution-contract.mjs';
import {createHostAdapter} from './phase3-host.mjs';
import {prepareRuntime,previewRuntime} from './phase4-session.mjs';
import {fixtureSchema,gameCard,verifyToolRequest,identity,makeArgs,readCard,verifyDiskReport,equal,check,sha} from './phase4-tools.mjs';
import {evaluateWorkflowEvidence} from './workflow-policy.mjs';
const held=(reason,state={})=>({status:'Held',reason,verified:false,approved:false,release:false,...state});
const accepted=(a,b)=>check(equal(a,b),'ScopeMismatch');
const supported=c=>{const p=c.obligations;
  check(!p.independentReview&&!p.strict&&!p.userApproval&&!p.releaseApproval&&
    !p.requiredSubmission.length&&!p.requiredPreparation.length&&!p.executionEvidence.length&&
    equal(p.workflow.requiredChecks,['DocumentReview']),'RequiresAdditionalReviewOrEvidence')};
export function trialPlan(c,plan,{prior,turn}={}){
  const v=validatePlan(c,plan);
  check(v.ok&&v.waves.length===3&&plan.steps.length===3,'PlanInvalid');
  const [survey,draft,finish]=plan.steps,steps=[survey,draft,finish];
  for(const [i,s] of steps.entries()){
    accepted(s.requirements,[c.requirements[i]]);accepted(s.acceptance,[c.acceptance[i]]);
    accepted(s.knowledge,c.knowledge);accepted(s.checks,c.checks);
    accepted(s.needs,i?[steps[i-1].id]:[]);
    accepted(s.files,i?['sign.txt']:[]);accepted(s.permissions??[],i?['write-fixture']:[]);
    check(s.stage==='planning'&&s.tool===(i?'fixture-write':'inspect')&&!s.skills?.length&&!s.parallel,'UnexpectedOperation');
  }
  check(survey.method==='survey'&&draft.method==='draft','TaskMethod');
  if(prior&&c.projectId==='pier-lab')check(['line','stack'].some(layout=>finish.method==='turn-'+turn+'-'+layout),'TurnRequired');
  else check(finish.method===(prior?'turn-'+turn:'turn-pending'),'TurnRequired');
  if(prior)accepted(plan.steps.slice(0,2),prior.steps.slice(0,2));
  return v;
}
export function effectDecision({receipt,original,validated=false}){
  if(!receipt||!original)return 'HoldNoRedispatch';
  if(!equal(receipt,original)||!validated||receipt.status!=='Applied')return 'EvidenceHold';
  return 'Verified';
}
export async function pinCurrent(c){
  const pin=await getIntegratedContractSupport();
  check(c.implementationFingerprint===pin.implementationFingerprint&&pin.executionEnabled===false&&!pin.executionLifecycle.defaultBackendCertified,'BuildMismatch');
}
async function ask(c,relay,feedback,attempt,log){
  await pinCurrent(c);
  // Unknown continuity: always deliver ALL text and the complete planning DTO together.
  // A response is untrusted until the owner verifies every fresh receipt for that same call.
  let session;
  const {projectId,instanceId,revision,implementationFingerprint}=c;
  const transport={async plan(input){
    let answer;
    const channel={
      snapshot:()=>relay.snapshot(),
      verify:(r,p,s)=>relay.verify(r,p,s),
      async sendBatch(packets,scope){
        const delivery=await relay.exchange({input,packets,scope});
        check(delivery&&delivery.response?.receiptId===input.receiptId,'NoProposal');
        answer=structuredClone(delivery.response);
        return delivery.receipts;
      }
    };
    session=await prepareRuntime({contract:c,channel,mode:'repeat'});
    check(session.ok&&session.status==='Ready'&&!session.ledger.unconfirmed.length&&
      session.ledger.hostDelivery==='AdapterConfirmed'&&session.ledger.delivery.active==='repeat','ContextUnconfirmed');
    return answer;
  }};
  const adapter=createHostAdapter({identity:{projectId,instanceId,revision,implementationFingerprint},tools:c.tools,maxPlans:1,transport});
  const plan=await adapter.propose({contract:c,packets:[],attempt,issues:feedback?[feedback]:[],completed:[]});
  const evidence={attempt,digest:session.digest,scope:session.scopeDigest,parts:session.ledger.providedAt.length,
    obligations:session.ledger.required,events:adapter.observations(),planHash:hash(plan)};
  log.push(evidence);
  return {plan,digest:session.digest};
}
async function confirm(c,digest){
  await pinCurrent(c);
  const fresh=await previewRuntime({contract:c});
  check(fresh.ok&&digest===fresh.digest,'ContextChanged');
}
function review(c,planRef,evidenceRef,impactRef){
  check(evaluateWorkflowEvidence(c.obligations.workflow,{artifacts:{
    requirements:[c.contractHash],acceptanceCriteria:[c.contractHash],implementationContract:[planRef],
    impactAnalysis:[impactRef],evidence:[evidenceRef]},
    checks:{DocumentReview:{status:'Passed',sourceMatches:true,proofRef:evidenceRef}}}).passed,'DocumentEvidence');
}
// Shared planning/validation only. No sign-card action or execution authority exported.
export {ask as askDocumentPlan, confirm as confirmDocumentContext, supported as requireDocumentOnly, review as checkDocumentProof};
export async function runRuntime({mode,root,contract:c,client,grant,relay,journal,signal}={}){
  const state={status:'Planning',channel:'ManualCloudRelay',planning:'NotRun',execution:'NotRun',verification:'NotRun',
   plans:[],operations:[],nativeModelBinding:'Unknown',modelTokens:'NotMeasured',release:false};
  let pending=null;
  try{
    const pier=c?.projectId==='pier-lab';
    check(mode===(pier?'owned-pier-v1':'owned-sign-v1')&&relay.kind==='ManualCloudRelay'&&client.kind==='IsolatedPrivateStdio','ExplicitRuntimeOnly');
    c=gameCardChecked(c);
    supported(c);
    grant=structuredClone(grant);
    const {until}=grant;
    const timed=fn=>boundedExecutionCall(fn,until,signal);
    const guard=()=>{check(!signal?.aborted,'Cancelled');verifyToolRequest(c,grant,'card_status',identity(c))};
    guard();await pinCurrent(c);
    accepted(await timed(()=>client.schema()),fixtureSchema(c));
    const call=(name,args)=>{guard();verifyToolRequest(c,grant,name,args);return timed(()=>client.call(name,args))};
    accepted(await call('card_contract',identity(c)),c);
    const status=await call('card_status',identity(c));
    accepted(status,{binding:identity(c),currentSHA:null});
    const impact={modifiable:c.modifiable,protected:c.protected,prior:status.currentSHA,revision:c.revision,rollback:'Keep isolated; no production effect'};
    await journal.fresh('intent',{contract:c,impact,identity:identity(c),grantDigest:hash(grant)});
    let first=await timed(()=>ask(c,relay,null,1,state.plans));
    trialPlan(c,first.plan);state.planning='PlanValidated';
    async function perform(action,proposal,turn='none'){
      guard();await confirm(c,proposal.digest);
      const r=makeArgs(c,action,{planHash:hash(proposal.plan),contextDigest:proposal.digest,turn,...(pier?{layout:action==='revise'?proposal.plan.steps[2].method.split('-')[2]:'none'}:{})});
      verifyToolRequest(c,grant,'card_apply',r);
      await journal.fresh('plan-'+action,{plan:proposal.plan,action,request:r});
      // Persist Core approval before allowing one operation over private stdio.
      await journal.authorize(action,{request:r,core:'PlanValidated',grant:hash(grant)});
      guard();pending=r.operationId;state.execution='Pending';
      const receipt=await call('card_apply',r);
      const original=await call('card_evidence',makeArgs(c,action));
      const snapshot=await readCard(root,c);
      const validated=verifyDiskReport({packet:receipt,contract:c,snapshot,request:r});
      check(effectDecision({receipt,original,validated})==='Verified','EvidenceMismatch');
      guard();await confirm(c,proposal.digest);
      const result={receipt,original,snapshot,request:r};
      await journal.fresh('proof-'+action,result);
      state.operations.push({action,operationId:r.operationId,status:'Verified',digest:hash(result)});
      state.execution='Applied';state.verification='ScopedReadback';pending=null;
      return result;
    }
    const seen=await perform('inspect',first);
    const turn=seen.receipt.turn;
    const feedback={code:'ObservedTurn',turn,operationId:seen.receipt.operationId,receipt:hash(seen.receipt),preserve:first.plan.steps.slice(0,2)};
    const second=await timed(()=>ask(c,relay,feedback,2,state.plans));
    trialPlan(c,second.plan,{prior:first.plan,turn});state.planning='ReplanValidated';
    const created=await perform('create',second);
    const final=await perform('revise',second,turn);
    // Same immutable operation, same arguments. Server must return the old receipt, never another effect.
    const repeated=await call('card_apply',final.request);
    accepted(repeated,{...final.receipt,duplicate:true});accepted(await readCard(root,c),final.snapshot);
    state.duplicate='ReturnedOriginal';
    const result={observed:turn,created:created.snapshot,applied:final.snapshot,operations:state.operations,scope:identity(c)};
    const report=await timed(()=>relay.assess(result));
    if(pier)check(report?.fileSHA===final.snapshot.currentSHA&&report.layout===final.request.layout,'ReadbackVerdictMismatch');
    check(report?.resultHash===hash(result)&&report?.action==='Accept'&&report?.turn===turn,'ObservationPending');
    guard();await confirm(c,second.digest);
    accepted(await readCard(root,c),final.snapshot);
    const proof={result,report,scope:'Design fixture only',verifier:'Immutable steps + source revision + disk reread'};
    review(c,hash(second.plan),hash(proof),hash(impact));
    await journal.fresh('verified',proof);
    return {...state,status:'VerifiedDesignCard',verified:true,verification:'ScopedReadback',modelReview:'Received',authorizedForProduction:false};
  }catch(e){
    return {...state,...held(pending?'RecoveryRequired':e.code||'RuntimeHold'),pending,redispatch:false};
  }
}
function gameCardChecked(value){const c=gameCard(value);accepted(c,value);return c}

// Distinct controlled worker handoff. The decision to start a worker is ALWAYS outside this module.
// Asset and runtime evidence checks remain pending; no completion or native certification from this receipt.
export function workerContract(kind,manifest,preflightHash,pin){
  check(['blender','unity'].includes(kind)&&/^[0-9a-f]{64}$/.test(preflightHash),'Target');
  const art=kind==='blender';
  const card={requestId:'owned-'+kind,projectId:manifest.projectId,instanceId:manifest.instanceId,
    revision:preflightHash,implementationFingerprint:pin,kind:art?'asset':'idea',policy:{visual:art},
    owners:['liaison'],knowledge:[art?'U:modeling':'U:bridge'],permissions:art?['write-fixture']:[],
    tools:[art?'fixture-write':'inspect'],modifiable:art?['RadioRequest.json']:[],
    goal:art?'Request the preflighted radio build from the isolated artist; no game import or production verdict.':
      'Request only the preflighted existing state observation of the owned Unity fixture, no input or mutation.',
    requirements:['handoff'],acceptance:['matching-response'],checks:['identity','artifact'],
    budget:{maxSteps:1,maxPlans:1,maxOperations:1,maxParallel:1,maxWallMs:600000}};
  return createTaskContract(card);
}
export function workerPlan(c,plan,kind){
  const a=validatePlan(c,plan);
  check(a.ok&&plan.steps.length===1,'WorkerPlanInvalid');
  const s=plan.steps[0];
  check(!s.skills?.length&&s.stage==='planning'&&s.method===(kind==='blender'?'build-radio':'inspect')&&s.tool===c.tools[0],'WorkerScope');
  accepted(s.knowledge,c.knowledge);accepted(s.files,c.modifiable);accepted(s.permissions??[],c.permissions);
  const o=c.obligations;
  check(!o.strict&&!o.requiredPreparation.length&&!o.requiredSubmission.length&&!o.independentReview&&
    !o.userApproval&&!o.releaseApproval,'AdditionalAuthority');
  return a;
}
export async function requestWorker({kind,manifest,approval,relay,journal,pin,preflightHash,monitor,signal}={}){
  const log=[];let reserved=false;
  try{
    const c=workerContract(kind,manifest,preflightHash,pin);
    const permit=async()=>{
      check(!signal?.aborted&&approval?.approved===true&&approval.kind===kind&&approval.instanceId===c.instanceId&&
        approval.projectId===c.projectId&&approval.preflightHash===preflightHash&&approval.pin===pin&&
        approval.started<=Date.now()&&Date.now()<approval.until&&approval.until-approval.started<=c.budget.maxWallMs,'WorkerGrant');
      check(await monitor.current()===preflightHash,'PreflightChanged');await pinCurrent(c);
    };
    check(relay?.kind==='ManualCloudRelay','ExplicitRuntimeOnly');
    await permit();await journal.fresh('worker-intent',{contract:c,approval:hash(approval)});
    const response=await boundedExecutionCall(()=>ask(c,relay,null,1,log),approval.until,signal);
    workerPlan(c,response.plan,kind);
    await confirm(c,response.digest);await permit();
    const intent={kind,action:response.plan.steps[0].method,operationId:hash([c.contractHash,kind,preflightHash]),
      planHash:hash(response.plan),instanceId:c.instanceId,projectId:c.projectId,implementationFingerprint:pin,preflightHash};
    await journal.fresh('worker-plan',{contractHash:c.contractHash,proposal:response.plan,contextDigest:response.digest,log,intent});
    await permit();reserved=true;
    // Only a fixed local request is published. An independently approved worker verifies this receipt
    // out of band before dispatching the exact fixed inspection/build. No user or model command is evaluated.
    const observed=await boundedExecutionCall(()=>monitor.request(intent),approval.until,signal);
    await permit();await confirm(c,response.digest);
    const {receipt,observedHash,summary}=observed;
    check(receipt&&typeof receipt==='object'&&Object.entries(intent).every(([k,v])=>receipt[k]===v)&&receipt.operationId===intent.operationId&&receipt.status==='Applied'&&
      receipt.kind===kind&&receipt.action===intent.action&&receipt.instanceId===intent.instanceId&&receipt.projectId===intent.projectId&&
      /^[0-9a-f]{64}$/.test(observedHash)&&receipt.artifactSHA256===observedHash,'WorkerResult');
    const report={kind,action:intent.action,operationId:intent.operationId,artifactSHA256:observedHash,summary,
      unresolved:c.obligations.executionEvidence,scope:'Isolated handoff only; independent review still required'};
    await journal.fresh('worker-receipt',{intent,receipt,report});
    const verdict=await boundedExecutionCall(()=>relay.assess(report),approval.until,signal);
    check(verdict.resultHash===hash(report)&&['Review','Hold'].includes(verdict.action),'JudgmentPending');
    await permit();check(await monitor.readback()===observedHash,'ArtifactChanged');
    await journal.fresh('worker-return',{report,verdict});
    return {status:'ScopedWorkerObserved',planning:'PlanValidated',execution:'Observed',receiptVerified:true,
      binding:'ManualCloudRelay',followup:verdict.action,verification:'IndependentReviewRequired',completed:false,verified:false,
      obligations:c.obligations,release:false,nativeModelBinding:'Unknown',redispatch:false,log};
  }catch(e){return held(reserved?'HoldNoRedispatch':e.code||'WorkerHold',{issue:e.code||'Unknown',redispatch:false,log})}
}
