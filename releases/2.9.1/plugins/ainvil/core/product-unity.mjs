// Opt-in one-shot isolated Unity UI repair. Never registered by default.
// The private host owns the project pin, allowed file, signed-off digest and Build capability.
// No path, executable, script, approval or verification data from a plan is authority.
import {randomUUID} from 'node:crypto';
import {createTaskContract,validatePlan} from './model-led.mjs';
import {executionFingerprint as hash, getIntegratedContractSupport,createExecutionAttempt} from './execution-contract.mjs';
import {askDocumentPlan,confirmDocumentContext} from './phase4-runtime.mjs'; // shared planning only
import {sha,check,equal} from './phase4-tools.mjs';
import {evaluateWorkflowEvidence} from './workflow-policy.mjs';
const name='ainvil_unity_ui_review';
const fields=(a,keys)=>a&&Object.getPrototypeOf(a)===Object.prototype&&equal(Object.keys(a).sort(),[...keys].sort());
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const txt=x=>typeof x==='string'&&x.trim()&&x.length<=1600;
export function validateUnityRequest(c,a){
  const v=validatePlan(c,a.plan);
  check(v.ok&&a.plan.steps.length===2&&v.waves.length===2,'InvalidPlan');
  const [edit,build]=a.plan.steps;
  check(edit.tool==='fixture-write'&&edit.method==='replace-exact'&&equal(edit.files,c.modifiable)&&
    equal(edit.permissions,['write-fixture','unity-ui-edit'])&&build.tool==='evaluate'&&build.method==='validation-player'&&
    equal(build.permissions,['unity-validation'])&&equal(build.needs,[edit.id])&&
    [edit,build].every(s=>s.stage==='implementation'&&!s.parallel&&!s.skills?.length&&equal(s.knowledge,c.knowledge)),'OutsideUnityScope');
  check(Array.isArray(a.edits)&&a.edits.length>0&&a.edits.length<=8&&a.edits.every(e=>
    fields(e,['before','after'])&&txt(e.before)&&txt(e.after)&&e.before!==e.after)&&txt(a.reason),'EditShape');
  return v;
}
export function createUnityProfile(h){
  const tools=[{name,description:'Single isolated UI review and validation build, explicit host lease only.',
    inputSchema:{type:'object',properties:{action:{enum:['begin']}},required:['action'],additionalProperties:false}}];
  let started=false;
  async function call(tool,args){
    check(!started&&tool===name&&fields(args,['action'])&&args.action==='begin','SessionUnavailable');started=true;
    const until=Date.now()+600000,alive=()=>check(Date.now()<until,'SessionExpired');
    const pin=await getIntegratedContractSupport(),s=await h.inspect();
    check(hex(s.revision)&&s.revision===h.revision&&pin.implementationFingerprint===h.pin,'SourceDrift');
    const c=createTaskContract({kind:'minor-code',risk:'low',requestId:randomUUID(),instanceId:h.instance,projectId:h.project,
      revision:s.revision,implementationFingerprint:h.pin,goal:h.goal,owners:['author'],tools:['fixture-write','evaluate'],
      permissions:['write-fixture','unity-ui-edit','unity-validation'],modifiable:[h.file],ownerByFile:{[h.file]:'author'},
      requirements:['REQ-UI'],acceptance:['AC-UI'],acceptanceByRequirement:{'REQ-UI':['AC-UI']},criteria:{'AC-UI':h.goal},
      knowledge:h.knowledge,checks:['Compile','RuntimeState','PlayerInput','VisualObservation'],
      policy:{visual:true,requiresInput:true,requireIndependentReview:true},
      budget:{maxSteps:2,maxParallel:1,maxPlans:1,maxOperations:2,maxWallMs:600000}});
    const events=[],pending=new Set();
    let a;
    const relay={snapshot:async()=>({hostId:'OperatorRelay',sessionId:c.instanceId,modelId:'operator-declared-only',epoch:'1',continuity:false}),
      async exchange({input,packets,scope}){
        const {scopeDigest,...base}=scope,observed=packets.map(p=>[p.id,sha(p.text)]);
        check(hash(base)===scopeDigest&&hash(observed)===scope.batchDigest&&scope.contractHash===c.contractHash&&
          input.contract.contractHash===c.contractHash&&packets.length&&packets.every((p,i)=>p.sha256===observed[i][1]),'DeliveryMismatch');
        a=await h.exchange('plan',{input,packets,scope,inspection:s,methods:['replace-exact','validation-player']});
        check(fields(a,['receiptId','scopeDigest','observed','inspectionHash','plan','edits','reason'])&&equal(a.observed,observed)&&
          a.scopeDigest===scopeDigest&&a.receiptId===input.receiptId&&a.inspectionHash===hash(s),'ReplyMismatch');
        const receipts=packets.map(p=>({id:p.id,sha256:p.sha256,...scope}));
        for(const r of receipts)pending.add(hash(r));
        return {receipts,response:{receiptId:input.receiptId,plan:a.plan}};
      },async verify(r,p,scope){return pending.delete(hash(r))&&equal(r,{id:p.id,sha256:sha(p.text),...scope})}};
    const {plan,digest}=await askDocumentPlan(c,relay,null,1,events);
    check(!pending.size&&equal(plan,a.plan),'PlanBinding');
    const v=validateUnityRequest(c,a);
    const planHash=hash(plan),binding={contract:c.contractHash,planHash,context:digest,inspection:hash(s),edits:hash(a.edits)};
    h.record('validated',{binding,events,verification:v,contract:c});
    const proposed=await h.prepare(a.edits,binding);
    check(hex(proposed.after)&&proposed.before===s.revision&&proposed.after!==s.revision,'Unchanged');
    const approval=await h.approve({...binding,...proposed});
    check(approval===hash({...binding,...proposed}),'HostApprovalRequired');
    const history=[];
    for(const [id] of v.waves){
      await confirmDocumentContext(c,digest);alive();
      const step=plan.steps.find(x=>x.id===id),isEdit=step.tool==='fixture-write';
      const attempt=createExecutionAttempt({runId:c.requestId,stageId:id,sourceVersion:isEdit?s.revision:proposed.after,
        input:{approval,method:step.method},policy:{contract:c.contractHash},projectId:c.projectId,workspaceInstanceId:c.instanceId});
      h.record(step.tool+'-reserved',attempt);
      const outcome=await (isEdit?h.commit(approval):h.build(approval));
      check(outcome.after===proposed.after&&outcome.ok===true,'EffectHeld');
      const receipt={id,method:step.method,attempt:attempt.attemptId,outcome,outcomeHash:hash(outcome)};
      h.record(step.tool+'-observed',receipt);history.push(receipt);
    }
    await confirmDocumentContext(c,digest);alive();
    const resultHash=hash({history,approval});
    const review=await h.exchange('review',{resultHash,history,obligations:c.obligations});
    check(fields(review,['action','comment','resultHash'])&&['AcceptBuild','Hold'].includes(review.action)&&txt(review.comment)&&review.resultHash===resultHash,'ReviewMismatch');
    await confirmDocumentContext(c,digest);alive();
    const workflow=evaluateWorkflowEvidence(c.obligations.workflow,{artifacts:{requirements:[c.contractHash],acceptanceCriteria:[c.contractHash],implementationContract:[planHash],impactAnalysis:[approval],evidence:[resultHash]},
      checks:{Compile:{status:'Passed',sourceMatches:true,proofRef:history[1].outcomeHash}}});
    return {status:review.action==='AcceptBuild'?'BuildReviewedOnly':'Held',authority:'OneCloneOneFileValidationBuild',channel:'ManualCloudRelay',
      binding,approval,history,resultHash,review,workflow,independentReview:'Pending',playerInputVerified:false,verified:false,release:false,
      hostWireBytes:'NotMeasured',modelTokens:'NotMeasured',nativeModelBinding:'Unknown'};
  }
  return {tools,call};
}


// Phase 5.3. Private operator-only continuation of the Unity UI profile.
// No ambient editor, model, file, input or shell access. Only pre-bound host callbacks.
// Inputs here mean a human-supervised software-input request, not a verified PlayerInput track.
import {evaluatePlaytestPredicate} from './playtest-harness.mjs';
const playName='ainvil_unity_playtest';
const methods=Object.freeze({
 'inspect-source':['inspect','implementation',[]],
 'inspect-scene':['inspect','rendering',[]],
 'observe-player':['inspect','rendering',['observe-window']],
 'probe-player':['evaluate','input',['observe-window','request-game-input']],
 'replace-exact':['fixture-write','implementation',['write-fixture','unity-ui-edit']],
 'validation-player':['evaluate','implementation',['unity-validation']]
});
export function validatePlaytestRequest(c,a,state){
 const validated=validatePlan(c,a.plan);
 check(validated.ok && validated.waves.every(w=>w.length===1) &&
       validated.waves.length+state.operations<=c.budget.maxOperations,'InvalidPlaytestPlan');
 let prev=null,modified=state.modified,built=state.built,observed=state.observed;
 const p=a.plan.steps;
 check(txt(a.reason)&&Array.isArray(a.edits)&&Array.isArray(a.probes),'RequestShape');
 for(const s of p){
  const m=Object.hasOwn(methods,s.method)?methods[s.method]:null;
  check(m&&s.tool===m[0]&&s.stage===m[1]&&equal(s.permissions,m[2])&&equal(s.knowledge,c.knowledge)&&
    !s.parallel&&!s.skills?.length&&equal(s.needs,prev?[prev]:[])&&
    equal(s.files,s.method==='replace-exact'?c.modifiable:[]),'PlaytestScope');
  if(s.method==='replace-exact'){
    check(!modified&&observed&&state.reviewedObservation,'ObserveAndReviewFirst');modified=true;
  } else if(s.method==='validation-player'){
    check(modified&&!built,'UnboundOrRepeatBuild');built=true;
  } else if(['probe-player','observe-player'].includes(s.method)){
    check(modified===built&&p.at(-1)===s,'StalePlayerOrMissingReview');
    observed=true;
  }
  prev=s.id;
 }
 const changes=p.some(s=>s.method==='replace-exact');
 check(!changes?a.edits.length===0:a.edits.length>0 && a.edits.length<=8 && a.edits.every(e=>
    fields(e,['before','after'])&&txt(e.before)&&txt(e.after)&&e.before!==e.after),'EditShape');
 check(p.at(-1).method==='probe-player'?a.probes.length>0&&a.probes.length<=10&&a.probes.every(txt):!a.probes.length,'ProbeShape');
 return validated;
}
// A host may reduce scope before creating a fresh lease. No authority can be requested by the plan.
// A second edit/build requires another contract; never restart uncertain external effects here.
const scopes=Object.freeze({
  inspect:['inspect-source','inspect-scene'],
  visual:['inspect-source','inspect-scene','observe-player'],
  input:['inspect-source','inspect-scene','observe-player','probe-player'],
  repair:Object.keys(methods)
});
export function createPlaytestProfile(h){
 const scope=h.scope===undefined?'repair':h.scope;
 check(typeof scope==='string'&&Object.hasOwn(scopes,scope),'UnknownPlaytestScope');
 const selected=Object.fromEntries(scopes[scope].map(k=>[k,methods[k]]));
 const toolsGranted=[...new Set(Object.values(selected).map(x=>x[0]))];
 const permissionsGranted=[...new Set(Object.values(selected).flatMap(x=>x[2]))];
 const repairs=scope==='repair';
 let started=false;
 const tools=[{name:playName,description:'Private supervised playtest; explicitly bound clone and operator only.',
  inputSchema:{type:'object',properties:{action:{enum:['begin']}},required:['action'],additionalProperties:false}}];
 async function call(tool,args){
  check(!started&&tool===playName&&fields(args,['action'])&&args.action==='begin','SessionUnavailable');started=true;
  const pin=await getIntegratedContractSupport(),s=await h.inspect();
  check(hex(s.revision)&&s.revision===h.revision&&pin.implementationFingerprint===h.pin,'SourceDrift');
  const c=createTaskContract({kind:'minor-code',risk:'low',requestId:randomUUID(),instanceId:h.instance,projectId:h.project,
   revision:s.revision,implementationFingerprint:h.pin,goal:h.goal,owners:['author'],tools:toolsGranted,
   permissions:permissionsGranted,
   modifiable:repairs?[h.file]:[],ownerByFile:repairs?{[h.file]:'author'}:{},requirements:['REQ-UI'],acceptance:['AC-UI'],
   acceptanceByRequirement:{'REQ-UI':['AC-UI']},criteria:{'AC-UI':h.goal},knowledge:h.knowledge,
   checks:['Compile','RuntimeState','PlayerInput','VisualObservation'],
   policy:{visual:true,requiresInput:true,requireIndependentReview:true},
   budget:{maxSteps:6,maxParallel:1,maxPlans:6,maxOperations:12,maxWallMs:600000}});
  const until=Date.now()+c.budget.maxWallMs,alive=()=>check(Date.now()<until,'SessionExpired');
  const state={operations:0,modified:false,built:false,observed:false,reviewedObservation:false,postBuildObserved:false};
  const events=[],history=[],reviews=[];
  let feedback=null,approval=null,source=s.revision,buildProof=null;
  h.record('contract',c);
  for(let turn=1;turn<=c.budget.maxPlans;turn++){
   alive();const prefix='p'+turn+'-',pending=new Set();let a;
   const relay={snapshot:async()=>({hostId:'OperatorRelay',sessionId:c.instanceId,modelId:'operator-declared-only',epoch:String(turn),continuity:false}),
    async exchange({input,packets,scope}){
     const {scopeDigest,...base}=scope,observed=packets.map(p=>[p.id,sha(p.text)]);
     check(hash(base)===scopeDigest&&hash(observed)===scope.batchDigest&&scope.contractHash===c.contractHash&&
       input.contract.contractHash===c.contractHash&&packets.length&&packets.every((p,i)=>p.sha256===observed[i][1]),'DeliveryMismatch');
     const inspection={...s,source,previous:feedback,state:{...state}};
     a=await h.exchange(prefix+'plan',{input,packets,scope,inspection,methods:structuredClone(selected)});
     check(fields(a,['receiptId','scopeDigest','observed','inspectionHash','plan','edits','probes','reason'])&&
       equal(a.observed,observed)&&a.scopeDigest===scopeDigest&&a.receiptId===input.receiptId&&
       a.inspectionHash===hash(inspection),'ReplyMismatch');
     const receipts=packets.map(p=>({id:p.id,sha256:p.sha256,...scope}));
     for(const r of receipts)pending.add(hash(r));
     return {receipts,response:{receiptId:input.receiptId,plan:a.plan}};
    },async verify(r,p,scope){return pending.delete(hash(r))&&equal(r,{id:p.id,sha256:sha(p.text),...scope})}};
   const {plan,digest}=await askDocumentPlan(c,relay,feedback,turn,events);
   check(!pending.size&&equal(plan,a.plan),'PlanBinding');
   const v=validatePlaytestRequest(c,a,state);
   check(plan.steps.every(x=>Object.hasOwn(selected,x.method)),'OutsideHostLease');
   const binding={contract:c.contractHash,source,turn,planHash:hash(plan),context:digest,reply:hash(a),prior:hash({history,reviews})};
   h.record(prefix+'validated',{binding,event:events.at(-1),verification:v});
   const priv=plan.steps.some(x=>['replace-exact','validation-player'].includes(x.method));
   let expectedAfter=source;
   if(priv){
    const proposed=a.edits.length?await h.prepare(a.edits,binding):{after:source,before:source};
    check(proposed.before===source&&hex(proposed.after)&&(!a.edits.length||proposed.after!==source),'SourceBinding');
    expectedAfter=proposed.after;
    const permit={...binding,...proposed};
    approval=await h.approve(prefix,permit);
    check(approval===hash(permit),'HostApprovalRequired');
   }
   const current=[];
   for(const [id] of v.waves){
    await confirmDocumentContext(c,digest);alive();
    const step=plan.steps.find(x=>x.id===id),method=step.method;
    const attempt=createExecutionAttempt({runId:c.requestId,stageId:prefix+id,sourceVersion:source,
     input:{approval,method,binding},policy:{contract:c.contractHash},projectId:c.projectId,workspaceInstanceId:c.instanceId});
    h.record(prefix+id+'-reserved',attempt);
    let outcome;
    if(method==='replace-exact'){
     outcome=await h.commit(approval);check(outcome.after===expectedAfter&&outcome.after!==source&&hex(outcome.after)&&outcome.original===source,'CommitMismatch');
     source=outcome.after;state.modified=true;state.reviewedObservation=false;state.observed=false;
    }else if(method==='validation-player'){
     outcome=await h.build(approval);check(outcome.after===source&&outcome.receipt?.result==='Succeeded','BuildMismatch');
     state.built=true;buildProof=hash(outcome);
    }else if(method==='inspect-source'||method==='inspect-scene') outcome=await h.read(method,source);
    else{
     outcome=await h.observe(prefix,method,state.built,a.probes,attempt,source);
     check(outcome.source===source&&Array.isArray(outcome.frames)&&outcome.frames.length>0&&
       outcome.frames.every(frame=>hex(frame.sha256))&&hex(outcome.trace)&&outcome.kind==='WindowsManualRelay','MissingFrame');
     if(method==='probe-player') check(outcome.frames.length>=2&&
       evaluatePlaytestPredicate({observation:'frame',operator:'changed'},{frame:outcome.frames[0].sha256},{frame:outcome.frames.at(-1).sha256})&&
       evaluatePlaytestPredicate({observation:'events',operator:'gt',value:0},{events:0},{events:outcome.events.length}),'InputEffectUnconfirmed');
     // Receipt present, not a freshness or gameplay attestation; independent review still required.
     state.observed=true;if(state.built)state.postBuildObserved=true;
    }
    check(outcome.ok===true&&hash(JSON.parse(JSON.stringify(outcome)))===hash(outcome),'EffectHeldOrUnstable');
    const receipt={turn,id,method,attempt:attempt.attemptId,outcome,outcomeHash:hash(outcome)};
    h.record(prefix+id+'-observed',receipt);history.push(receipt);current.push(receipt);state.operations++;
   }
   await confirmDocumentContext(c,digest);alive();
   const resultHash=hash({history,reviews,binding});
   const review=await h.exchange(prefix+'review',{resultHash,current,obligations:c.obligations});
   check(fields(review,['action','comment','resultHash'])&&['Replan','Stop','Hold'].includes(review.action)&&
     txt(review.comment)&&review.resultHash===resultHash,'ReviewMismatch');
   await confirmDocumentContext(c,digest);alive();
   if(state.observed)state.reviewedObservation=true;
   reviews.push(review);
   feedback={turn,resultHash,action:review.action,comment:review.comment,outcomes:current.map(x=>x.outcomeHash)};
   h.record(prefix+'decision',feedback);
   if(review.action!=='Replan')break;
  }
  const resultHash=hash({history,reviews,events});
  const workflow=evaluateWorkflowEvidence(c.obligations.workflow,{artifacts:{requirements:[c.contractHash],
   acceptanceCriteria:[c.contractHash],implementationContract:events.map(x=>x.planHash),impactAnalysis:approval?[approval]:[],evidence:[resultHash]},
   checks:buildProof?{Compile:{status:'Passed',sourceMatches:true,proofRef:buildProof}}:{}});
  const missing=state.modified&&(!state.built||!state.postBuildObserved);
  return {status:reviews.at(-1)?.action==='Stop'&&!missing?'OperatorReviewedOnly':'Held',
   scope,needsBuildOrPostBuildObservation:missing,restartAuthorized:false,channel:'ManualCloudRelay',authority:'PrivateClone',
   resultHash,state,events,reviews,history,workflow,independentReview:'Pending',playerInputVerified:false,
   nativeModelBinding:'Unknown',verified:false,release:false,modelTokens:'NotMeasured',hostWireBytes:'NotMeasured'};
 }
 return {tools,call};
}

