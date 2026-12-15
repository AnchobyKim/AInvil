// Phase 4.2: one private, document-only MCP profile, no task answers, files, CLI or model runtime.
// Explicit review-first flow: one or two proposals; every proposal receives a bound review.
// Legacy begin remains compatible. Public inline briefs are data only, never path references.
import {randomUUID} from 'node:crypto';
import {createTaskContract,validatePlan} from './model-led.mjs';
import {executionFingerprint as hash,getIntegratedContractSupport} from './execution-contract.mjs';
import {sha,check,equal} from './phase4-tools.mjs';
import {askDocumentPlan,confirmDocumentContext,requireDocumentOnly,checkDocumentProof} from './phase4-runtime.mjs';
import {reviewProductionDesign,compareStrategyOutcomes,analyzeLevelReachability} from './design-analysis.mjs';
const name='ainvil_design_session';
const tools=[{name,description:'One operator-mediated public game-design document; begin with flow:review-first for optional revision after analysis (default legacy two plans). Public inline brief requires matching briefSHA. UTF-16 goal <=4096, brief <=32000, reply document <=16000, rationale <=4000. No project access or gameplay verification.',
  inputSchema:{type:'object',properties:{action:{enum:['begin','respond']},goal:{type:'string',maxLength:4096},flow:{enum:['review-first']},publicBrief:{type:'string',maxLength:32000},briefSHA:{type:'string',pattern:'^[a-f0-9]{64}$'},requestHash:{type:'string',pattern:'^[a-f0-9]{64}$'},payload:{type:'object'}},required:['action'],additionalProperties:false}}];
const exact=(v,keys)=>v&&Object.getPrototypeOf(v)===Object.prototype&&equal(Object.keys(v).sort(),[...keys].sort());
const text=(v,max)=>typeof v==='string'&&v.isWellFormed()&&v.trim()&&v.length<=max&&!/[\x00-\x08\x0b-\x1f\x7f]/.test(v);
// Only a public inline document may contain CRLF. Validate and hash the exact unmodified UTF-8 input.
const validBrief=v=>typeof v==='string'&&v.isWellFormed()&&v.trim()&&v.length<=32000&&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|\r(?!\n)/.test(v);
const methods=['design-review-loop','design-compare-strategies','level-analyze'];
const matches=['ReadyForPlaytestDesign','Compared','Completed'];
const boundary={files:[],permissions:[],writes:false,playerInput:false,automatedRelay:false,nativeModelBinding:'Unknown',
  hostWireBytes:'NotMeasured',modelTokens:'NotMeasured',quality:'NotAssessed',gameplayVerified:false,release:false};
function guardValue(v,d=0) {
  check(d<=12,'PayloadDepth');
  if(Array.isArray(v)){check(v.length<=48,'ArrayLimit');for(const x of v)guardValue(x,d+1);}
  else if(v!==null&&typeof v==='object'){
    check(Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length<=48,'Record');
    for(const [k,x] of Object.entries(v)){
      check(!Object.hasOwn(Object.prototype,k)&&!['prototype','path','file','url','command','shell','script','sourceVersion','projectRoot','workspaceRoot','budget'].includes(k),'UnexpectedField');
      guardValue(x,d+1);
    }
  } else check(v===null||typeof v==='boolean'||Number.isFinite(v)||typeof v==='string','Type');
}
async function contract(goal,source,flow){
  const {implementationFingerprint}=await getIntegratedContractSupport();
  const c=createTaskContract({requestId:randomUUID(),instanceId:randomUUID(),projectId:'public-design',
    revision:hash({goal,methods,source,flow}),implementationFingerprint,goal,owners:['designer'],tools:['evaluate'],
    requirements:['REQ-DESIGN'],acceptance:['AC-DESIGN'],acceptanceByRequirement:{'REQ-DESIGN':['AC-DESIGN']},
    knowledge:['G:entry','G:requirements','G:operations','G:balance','G:state','G:critique','G:documents','G:technical','G:ui','G:delivery'],checks:['DocumentReview'],
    confirmed:['Only a game design document. Do not execute code, change projects or claim playtesting.'],
    criteria:{'REQ-DESIGN':goal,'AC-DESIGN':'Deliver an actionable design, authored assumptions and observable playtest checks. Document assumptions and justify any revision using the analysis.'},
    budget:{maxSteps:3,maxPlans:2,maxOperations:6,maxParallel:1,maxWallMs:600000}});
  requireDocumentOnly(c);return c;
}
// Same pure analyzers as core/automation.mjs; no broad automation proxy or project-state wrapper.
function analyze(method,p,sourceVersion){
  let output;
  if(method===methods[0]){
    check(exact(p,['design'])&&Array.isArray(p.design?.loop)&&p.design.loop.length>0,'Design');
    output=reviewProductionDesign({...p,sourceVersion});
  } else if(method===methods[1]){
    check(exact(p,['strategies','scenarios','objectives','outcomes'])&&p.strategies.length<=6&&p.scenarios.length<=8,'Strategies');
    output=compareStrategyOutcomes({...p,sourceVersion});
  } else {
    check(method===methods[2]&&exact(p,['graph','abilities'])&&p.graph.nodes.length<=24,'Level');
    output=analyzeLevelReachability({...p,sourceVersion,budget:{maxOperations:5000,timeBudgetMs:1000}});
  }
  check(output.sourceVersion===sourceVersion&&Buffer.byteLength(JSON.stringify(output))<=32000,'OutputLimit');
  return output;
}
async function stage(c,answer,proposal,prior,n,alive){
  const {plan,digest}=proposal;
  const v=validatePlan(c,plan);
  check(v.ok&&equal(plan,answer.plan)&&Array.isArray(answer.calls)&&answer.calls.length===plan.steps.length,'InvalidPlan');
  check(text(answer.document,16000)&&text(answer.rationale,4000)&&answer.priorHash===(prior?hash(prior):null),'RevisionBinding');
  if(prior)check(prior.document!==answer.document||hash(prior.calls.map(x=>x.parameters))!==hash(answer.calls.map(x=>x.parameters)),'NoRevision');
  for(const [i,s] of plan.steps.entries()){
    const a=answer.calls[i];
    check(s.stage==='planning'&&s.tool==='evaluate'&&methods.includes(s.method)&&!s.parallel&&!s.skills?.length&&
      equal(s.knowledge,c.knowledge)&&exact(a,['stepId','parameters'])&&a.stepId===s.id,'InvalidMethod');
  }
  const result={turn:n,contractHash:c.contractHash,plan,planHash:hash(plan),contextDigest:digest,priorHash:answer.priorHash,
    rationale:answer.rationale,document:answer.document,documentSHA:sha(answer.document),calls:[]};
  for(const [id] of v.waves){
    const i=plan.steps.findIndex(s=>s.id===id),{method}=plan.steps[i],{parameters}=answer.calls[i];
    alive();await confirmDocumentContext(c,digest);alive();
    const binding={contractHash:c.contractHash,turn:n,id,method,parameters,documentSHA:result.documentSHA,planHash:result.planHash,contextDigest:digest};
    const sourceVersion=hash(binding),output=analyze(method,parameters,sourceVersion);
    result.calls.push({stepId:id,method,parameters,sourceVersion,output,outputHash:hash(output)});
  }
  check(result.calls.length===answer.calls.length,'Incomplete');
  await confirmDocumentContext(c,digest);
  return result;
}
async function session({goal,flow='legacy',publicBrief=null,briefSHA=null},exchange,alive) {
  const source=publicBrief===null?null:{sha256:briefSHA,utf16:publicBrief.length};
  const c=await contract(goal,source,flow),events=[],pending=new Set(),seen=new Set(),history=[],reviews=[];
  let answer,prior=null,assessment;
  const choice=flow==='review-first';
  const material=source?{inputDocument:{...source,publicBrief,authority:false}}:{};
  const relay={
    snapshot:async()=>({hostId:'OperatorRelay',sessionId:c.instanceId,modelId:'operator-declared-only',epoch:'1',continuity:false}),
    async exchange({input,packets,scope}){
      const {scopeDigest,...raw}=scope,observed=packets.map(p=>[p.id,sha(p.text)]);
      check(!pending.size&&scopeDigest===hash(raw)&&scope.batchDigest===hash(observed)&&scope.instanceId===c.instanceId&&
        scope.contractHash===c.contractHash&&input.contract.contractHash===c.contractHash&&packets.length&&
        packets.every((p,i)=>p.sha256===observed[i][1])&&!seen.has(scope.deliveryId)&&!seen.has(input.receiptId),'DeliveryMismatch');
      seen.add(scope.deliveryId);seen.add(input.receiptId);
      answer=await exchange({stage:'plan'+input.attempt,input,packets,scope,methods,boundary,...material});
      check(exact(answer,['receiptId','observed','scopeDigest','plan','calls','document','rationale','priorHash'])&&
        equal(observed,answer.observed)&&answer.scopeDigest===scopeDigest&&answer.receiptId===input.receiptId,'ReceiptMismatch');
      const receipts=packets.map(p=>({id:p.id,sha256:p.sha256,...scope}));
      for(const r of receipts)pending.add(hash(r));
      return {receipts,response:{receiptId:input.receiptId,plan:answer.plan}};
    },
    async verify(r,p,s){return pending.delete(hash(r))&&equal(r,{id:p.id,sha256:sha(p.text),...s})}
  };
  for(let n=1;n<=c.budget.maxPlans;n++){
    alive();
    const feedback=prior?{reason:'Use the actual output below to revise your design and analysis inputs',prior,priorHash:hash(prior),review:reviews.at(-1)??null}:null;
    const proposal=await askDocumentPlan(c,relay,feedback,n,events);
    check(!pending.size,'ReceiptPending');
    const result=await stage(c,answer,proposal,prior,n,alive);
    history.push(result);prior=result;
    if(!choice&&n<c.budget.maxPlans)continue;
    const resultHash=hash(prior);
    const ready=prior.calls.every(x=>x.output.status===matches[methods.indexOf(x.method)]&&hash(x.output)===x.outputHash);
    const actions=[...(ready?['Accept']:[]),...(choice&&n<c.budget.maxPlans?['Replan']:[]),'Hold'];
    assessment=await exchange({stage:'review',result:prior,resultHash,contract:c,boundary,actions,...material});
    check(exact(assessment,['action','resultHash','comment','criteria'])&&assessment.resultHash===resultHash&&
      equal(assessment.criteria,c.acceptance)&&text(assessment.comment,4000)&&actions.includes(assessment.action)&&assessment.action!=='Hold','ReviewHeld');
    alive();await confirmDocumentContext(c,prior.contextDigest);alive();
    reviews.push(assessment);
    if(assessment.action==='Accept')break;
  }
  check(assessment?.action==='Accept','ReviewHeld');
  const resultHash=hash(prior);
  const evidence=hash({resultHash,reviews,events}),impact=hash(boundary);
  checkDocumentProof(c,prior.planHash,evidence,impact);
  return {status:'DocumentReviewed',channel:'ManualCloudRelay',authority:'DocumentOnly',modelProvenance:'OperatorDeclared',
    boundary,contract:c,events,history,resultHash,assessment,reviews,source,flow,evidence,impact};
}
// One profile instance = one one-shot in-memory conversation. A bad reply terminates it.
export function createDesignProfile(){
  let state='Idle',until=0,n=0,maxTurns=3,pending=null,notify=null;
  const alive=()=>check(state==='Running'&&Date.now()<until,'HeldOrExpired');
  function submit(value){
    const cb=notify;notify=null;cb(value);
  }
  function exchange(request){
    alive();check(++n<=maxTurns&&!pending,'Budget');
    return new Promise((resolve,reject)=>{
      const requestHash=sha(JSON.stringify(request));
      pending={requestHash,resolve,reject};state='Waiting';
      submit({status:'AwaitingRelay',turn:n,requestHash,request:structuredClone(request)});
    });
  }
  async function call(tool,args){
    if(state==='Running'||state==='Done')throw new Error('SessionUnavailable');
    try {
      check(tool===name&&Buffer.byteLength(JSON.stringify(args))<=131072,'Envelope');
      guardValue(args);args=structuredClone(args);
      if(state==='Idle'){
        const keys=['action','goal'];
        if(Object.hasOwn(args,'flow')){
          check(args.flow==='review-first','UnsupportedFlow');keys.push('flow');maxTurns=4;
        }
        if(Object.hasOwn(args,'publicBrief')){
          check(validBrief(args.publicBrief)&&sha(args.publicBrief)===args.briefSHA,'BriefMismatch');
          keys.push('publicBrief','briefSHA');
        }
        check(exact(args,keys)&&args.action==='begin'&&text(args.goal,4096),'PublicGoalRequired');
        until=Date.now()+600000;
        state='Running';
        return new Promise(resolve=>{
          notify=resolve;
          session(args,exchange,alive).then(result=>{state='Done';submit(result);},
            ()=>{state='Done';submit({status:'Held',turn:n,verified:false,boundary})});
        });
      }
      check(state==='Waiting'&&Date.now()<until&&exact(args,['action','requestHash','payload'])&&
        args.action==='respond'&&pending?.requestHash===args.requestHash,'Handoff');
      state='Running';
      return new Promise(resolve=>{
        notify=resolve;
        const receive=pending.resolve;pending=null;receive(args.payload);
      });
    }catch{
      state='Done';
      if(pending){notify=()=>{};pending.reject(new Error('Closed'));pending=null;}
      throw new Error('DesignSessionHeld');
    }
  }
  return {tools:structuredClone(tools),call};
}
