// AInvil 2.9 M07-A / 1. Planning and bounded offline adapters only.
// No client plan, receipt string or packet is itself a capability or proof.
import { readFile, open, lstat, realpath, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { executionFingerprint as hash, getIntegratedContractSupport, boundedExecutionCall, createExecutionAttempt } from './execution-contract.mjs';
import { resolveWorkflowPolicy, evaluateWorkflowEvidence } from './workflow-policy.mjs';
import { routeSpecialistTask } from './specialist-router.mjs';
import { buildObligations } from './phase2-policy.mjs';

export const modelLedVersion = 'M07-A/1';
export const policyVersion = 'M07-Policy/1';
export const modelLedStages = Object.freeze(['planning','design','implementation','rendering','blender','input','save','review','release','coordination']);
const kinds = ['idea','minor-code','asset','core-rules','economy','save-recovery','permission-evidence','architecture','release'];
const toolNames = ['inspect','draft','evaluate','fixture-write'];
const high = kinds.slice(3);
const unique = a => [...new Set(a)];
const eq = (a,b) => hash(a) === hash(b);
const text = v => typeof v === 'string' && !!v.trim() && v.length<=4096;
const obj = v => v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const id = v => typeof v === 'string' && /^[a-z0-9][a-z0-9_.:-]{0,119}$/i.test(v) && !Object.hasOwn(Object.prototype,v);
const hex = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const list = (v,p=id) => Array.isArray(v) && v.length<=128 && v.every(p) && unique(v).length===v.length;
const relative = v => text(v) && v.length<190 && v.split('/').every(x => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(x) && !x.endsWith('.') && !/^(con|nul|prn|aux|com[1-9]|lpt[1-9])(\.|$)/i.test(x));
const covers = (set,needed) => Array.isArray(set) && needed.every(k => set.includes(k));
const ensure = (ok,code) => { if(!ok) throw Object.assign(new Error(code),{code}); };
const freeze = o => { if (o && typeof o==='object') { for(const v of Object.values(o)) freeze(v); Object.freeze(o); } return o; };
const copy = o => structuredClone(o);
const allowed = (obj,keys) => Object.keys(obj).every(k => keys.includes(k));
const budgetDefaults = {maxSteps:8,maxPlans:3,maxOperations:12,maxParallel:3,maxWallMs:60000};
const limit = {maxSteps:64,maxPlans:8,maxOperations:96,maxParallel:8,maxWallMs:600000};

function policyFor(c) {
  const strict = c.policy.strict === true || high.includes(c.kind) || c.risk==='high';
  const config = {mode:strict ? 'strict':'standard'};
  const task = {kind:c.kind==='idea'?'document':'feature',risk:c.risk,dependency:'low',uncertainty:'low',
    specialists:unique([...c.policy.requiredPreparation,...c.policy.requiredSubmission]),
    changesRules:c.kind==='core-rules',commercialRelease:c.kind==='release',changesConfirmedIntent:c.policy.changesConfirmedIntent,
    requiresInput:c.policy.requiresInput,visual:c.policy.visual};
  const routing = routeSpecialistTask({task,policy:config});
  ensure(routing.status==='Ready','SpecialistSplitRequired');
  const resolvedPolicy=resolveWorkflowPolicy(config,task);
  // Only reuse the pure duty computation, not M05-B's offline activation or authority.
  const base=buildObligations({task,stages:[],resolvedPolicy,requireIndependentReview:c.policy.requireIndependentReview,
    experimentalRoutingPin:{declaredReview:c.policy.requireIndependentReview}}, {id:'review',type:'Review'}, routing);
  return {version:policyVersion, strict,
    requiredPreparation:unique([...base.requiredPreparation,...c.policy.requiredPreparation]),
    requiredSubmission:unique([...base.requiredSubmission,...c.policy.requiredSubmission]),
    independentReview:high.includes(c.kind) || base.independentReview.requiredNow || c.policy.requireIndependentReview || c.policy.existingIndependentReview,
    recommendations:unique([...c.policy.recommendations,...base.recommendations.profiles,...(base.recommendations.independentReview ? ['independent-review']:[])]),
    userApproval:base.userApproval.required || c.policy.userApproval,
    executionEvidence:unique([...c.policy.executionEvidence,...resolvedPolicy.requiredChecks.filter(n=>n!=='DocumentReview')]),
    releaseApproval:base.releaseApproval.required || c.policy.releaseApproval,
    workflow:resolvedPolicy, grantsAuthority:false};
}

// Inputs come from the trusted request owner, never from the planner.
// "requirements" and "acceptance" are stable IDs. Specification text stays separate.
export function createTaskContract(input) {
  ensure(obj(input),'InvalidContract');
  const c = {kind:'idea',risk:'low',owners:[],tools:[],permissions:[],confirmed:[],suggestions:[],modifiable:[],protected:[],
    knowledge:[],knowledgeByStage:{},prerequisites:{},acceptanceByRequirement:{},ownerByFile:{},toolOwners:{},criteria:{},
    recovery:'hold-on-unknown',...copy(input)};
  ensure(allowed(c,['kind','risk','owners','tools','permissions','confirmed','suggestions','modifiable','protected','knowledge','knowledgeByStage',
    'prerequisites','acceptanceByRequirement','ownerByFile','toolOwners','criteria','recovery','policy','budget','requestId','projectId','instanceId',
    'revision','implementationFingerprint','goal','requirements','acceptance','checks']),'UnexpectedContractField');
  if (c.implementationFingerprint!==undefined) ensure(hex(c.implementationFingerprint),'InvalidFingerprint');
  ensure([c.requestId,c.projectId,c.instanceId,c.revision].every(id) && text(c.goal) && kinds.includes(c.kind) &&
    ['low','medium','high'].includes(c.risk) && c.recovery==='hold-on-unknown','InvalidContractIdentity');
  for(const k of ['requirements','acceptance','checks','owners','tools']) ensure(list(c[k]) && c[k].length,'MissingContract:'+k);
  ensure(list(c.permissions) && list(c.confirmed,text) && list(c.suggestions,text) && list(c.knowledge) &&
    covers(toolNames,c.tools) && list(c.modifiable,relative) && list(c.protected,relative),'InvalidScope');
  ensure(unique(c.modifiable.map(k=>k.toLowerCase())).length===c.modifiable.length,'AmbiguousScope');
  if(c.tools.includes('fixture-write')) ensure(c.permissions.includes('write-fixture') && c.modifiable.length>0,'NoFixtureScope');
  for(const k of ['prerequisites','acceptanceByRequirement','ownerByFile','toolOwners','criteria','knowledgeByStage'])
    ensure(obj(c[k]),'InvalidContractMap:'+k);
  for(const [k,v] of Object.entries(c.knowledgeByStage)) ensure(modelLedStages.includes(k) && list(v),'InvalidStageKnowledge');
  for(const [k,v] of Object.entries(c.prerequisites)) ensure(c.requirements.includes(k) && list(v) && covers(c.requirements,v) && !v.includes(k),'InvalidPrerequisite');
  for(const [k,v] of Object.entries(c.acceptanceByRequirement)) ensure(c.requirements.includes(k) && list(v) && covers(c.acceptance,v),'InvalidAcceptance');
  for(const [k,v] of Object.entries(c.criteria)) ensure([...c.requirements,...c.acceptance,...c.checks].includes(k) && text(v),'InvalidCriteria');
  for(const [k,v] of Object.entries(c.ownerByFile)) ensure(c.modifiable.includes(k) && c.owners.includes(v),'InvalidFileOwner');
  for(const [k,v] of Object.entries(c.toolOwners)) ensure(c.tools.includes(k) && list(v) && covers(c.owners,v),'InvalidToolOwner');
  const booleans=['strict','requireIndependentReview','existingIndependentReview','userApproval','releaseApproval','changesConfirmedIntent','requiresInput','visual'];
  const fields=['requiredSubmission','requiredPreparation','recommendations','executionEvidence'];
  ensure((c.policy===undefined || obj(c.policy)) && (c.budget===undefined || obj(c.budget)),'InvalidPolicy');
  c.policy={...Object.fromEntries(booleans.map(k=>[k,false])),...Object.fromEntries(fields.map(k=>[k,[]])),...c.policy};
  ensure(allowed(c.policy,[...booleans,...fields]) && booleans.every(k=>typeof c.policy[k]==='boolean') && fields.every(k=>list(c.policy[k])),'InvalidPolicy');
  c.budget={...budgetDefaults,...c.budget};
  ensure(allowed(c.budget,Object.keys(limit)) && Object.entries(c.budget).every(([k,n])=>Number.isSafeInteger(n)&&n>0&&n<=limit[k]),'InvalidBudget');
  const base={...c,version:modelLedVersion,obligations:policyFor(c)};
  return freeze({...base,contractHash:hash(base)});
}

function checkContract(c) {
  const {version,obligations,contractHash,...raw}=c;
  ensure(version===modelLedVersion && hex(contractHash) && eq(createTaskContract(raw),c),'ContractDrift');
}
const overlaps = (a,b) => a.toLowerCase()===b.toLowerCase() || a.toLowerCase().startsWith(b.toLowerCase()+'/') || b.toLowerCase().startsWith(a.toLowerCase()+'/');
const sameFile=(a,b)=>a.files.some(x=>b.files.some(y=>overlaps(x,y)));
const stepFields=['id','owner','stage','tool','method','files','needs','requirements','acceptance','knowledge','checks','skills','parallel','permissions'];
const required=(c,s)=>unique([...c.knowledge,...(c.knowledgeByStage[s.stage]||[])]);
export function validatePlan(c,plan) {
  const issues=[],waves=[];
  const bad=(code,step=null,missing=[])=>issues.push({code,step,missing});
  const result=()=>({ok:issues.length===0,issues,waves:issues.length?[]:waves,obligations:c?.obligations,executionStatus:'NotRun'});
  try { checkContract(c); } catch { bad('ContractDrift');return result(); }
  if(!obj(plan) || !allowed(plan,['steps','suggestions']) || !list(plan.suggestions??[],text) || !Array.isArray(plan.steps) || !plan.steps.length) {
    bad('ExpectedSteps');return result();
  }
  if(plan.steps.length>c.budget.maxSteps || plan.steps.length>c.budget.maxOperations){bad('PlanBudget');return result();}
  const byId=new Map();
  for(const s of plan.steps){
    if(!obj(s)||!id(s.id)||!allowed(s,stepFields)||!id(s.owner)||!id(s.tool)||!text(s.method)||!list(s.files,relative)||
       !['needs','requirements','acceptance','knowledge','checks'].every(k=>list(s[k])) || !list(s.skills??[]) || !list(s.permissions??[]) ||
       (s.parallel!==undefined && typeof s.parallel!=='boolean') || !modelLedStages.includes(s.stage)){bad('MalformedStep',id(s?.id)?s.id:null);continue;}
    if(byId.has(s.id)){bad('DuplicateStep',s.id);continue;}
    byId.set(s.id,s);
    if(!c.owners.includes(s.owner)) bad('OwnerOutsideScope',s.id);
    if(!c.tools.includes(s.tool)||!covers(c.permissions,s.permissions||[])|| (c.toolOwners[s.tool]&&!c.toolOwners[s.tool].includes(s.owner))) bad('ToolOutsideScope',s.id);
    if((s.tool==='fixture-write')!==!!s.files.length || (s.tool==='fixture-write' && !s.permissions?.includes('write-fixture'))) bad('ReadWriteMismatch',s.id);
    if(s.files.some(f=>!c.modifiable.includes(f) || c.protected.some(p=>overlaps(p,f)) || (c.ownerByFile[f]&&c.ownerByFile[f]!==s.owner))) bad('FileOutsideScope',s.id);
    for(const k of ['requirements','acceptance','checks']) if(!s[k].length || !covers(c[k],s[k])) bad('Invalid:'+k,s.id);
    if(s.stage==='release' && c.kind!=='release')bad('ReleaseScopeRequired',s.id);
    if(s.stage==='save' && !c.obligations.independentReview)bad('IndependentReviewRequired',s.id);
    if(s.stage==='input' && !c.policy.requiresInput)bad('InputEvidenceRequired',s.id);
    if(['rendering','blender'].includes(s.stage)&&!c.policy.visual)bad('VisualEvidenceRequired',s.id);
    const missing=required(c,s).filter(x=>!s.knowledge.includes(x));
    if(missing.length) bad('MissingKnowledge',s.id,missing);
    if(!covers(s.checks,c.checks)) bad('MissingChecks',s.id,c.checks.filter(k=>!s.checks.includes(k)));
    for(const r of s.requirements) if(!covers(s.acceptance,c.acceptanceByRequirement[r]||[])) bad('MissingAcceptance',s.id,c.acceptanceByRequirement[r]);
  }
  if(issues.length) return result();
  for(const k of ['requirements','acceptance']) {
    const missing=c[k].filter(x=>!plan.steps.some(s=>s[k].includes(x)));
    if(missing.length) bad('Coverage:'+k,null,missing);
  }
  for(const s of plan.steps) if(!s.needs.every(x=>byId.has(x))) bad('UnknownDependency',s.id);
  if(issues.length) return result();
  const prior = new Map();
  while(prior.size<byId.size){
    const free=plan.steps.filter(s=>!prior.has(s.id)&&s.needs.every(x=>prior.has(x)));
    if(!free.length){bad('DependencyCycle');break;}
    const group=free[0].parallel ? free.filter(s=>s.parallel) : free.slice(0,1);
    if(group.length>c.budget.maxParallel) bad('ParallelBudget');
    for(const [i,s] of group.entries()){
      const ancestors=unique(s.needs.flatMap(n=>[n,...prior.get(n)]));
      for(const r of s.requirements){
        for(const need of c.prerequisites[r]||[])
          if(!ancestors.some(n=>byId.get(n).requirements.includes(need))) bad('MissingPrerequisite',s.id,[need]);
      }
      for(const t of group.slice(0,i)){
        if(s.owner===t.owner||sameFile(s,t)|| (s.tool===t.tool && s.tool==='fixture-write')) bad('ParallelConflict',s.id,[t.id]);
      }
      prior.set(s.id,ancestors);
    }
    waves.push(group.map(s=>s.id));
  }
  for(const [i,s] of plan.steps.entries())for(const t of plan.steps.slice(i+1)){
    if(s.tool==='fixture-write' && sameFile(s,t)){
      if(!prior.get(s.id)?.includes(t.id)&&!prior.get(t.id)?.includes(s.id)) bad('UnorderedWriters',s.id,[t.id]);
      if(eq(s.files,t.files)&&eq(s.requirements,t.requirements)) bad('DuplicateEffect',s.id,[t.id]);
    }
  }
  return result();
}

// Storage adapter: one trusted, existing isolated workspace per request. The
// journal is immutable per version and write-ahead; crashed locks require manual
// recovery. No stale lock is reclaimed and no history is discarded on resume.
export function createMemoryStore() {
  let record=null, busy=false;
  return {
    async withLease(fn) {
      ensure(!busy,'StoreBusy');busy=true;
      try { return await fn({load:async()=>copy(record), save:async x=>{record=copy(x);}}); }
      finally { busy=false; }
    },
    snapshot:()=>copy(record)
  };
}

export function createFileStore(folder) {
  const root=resolve(folder);
  ensure(typeof folder==='string' && folder===root,'AbsoluteScratchRequired');
  return {async withLease(fn) {
    ensure(await realpath(root)===root && (await lstat(root)).isDirectory(),'UnsafeScratch');
    const lock=join(root,'m07-running.lock');
    const ticket=await open(lock,'wx');
    let n=0,previous=null;
    try {
      // Journal records are durable before dispatch. A missing, torn or corrupt
      // record holds, never creates an implicit fresh run in a nonempty store.
      const {readdir}=await import('node:fs/promises');
      const entries=(await readdir(root)).filter(x=>x!=='m07-running.lock').sort();
      ensure(entries.length<=1024,'JournalBudget');
      let value=null;
      for(const name of entries){
        ensure(name===String(++n).padStart(5,'0')+'.json','JournalGap');
        const file=join(root,name);
        const st=await lstat(file);
        ensure(st.isFile()&&st.nlink===1&&st.size<=4194304,'JournalUnsafe');
        const row=JSON.parse(await readFile(file,'utf8'));
        ensure(row.n===n && row.previous===previous && row.digest===hash([n,previous,row.value]),'JournalDrift');
        value=row.value;previous=row.digest;
      }
      return await fn({load:async()=>copy(value),save:async next=>{
        ensure(++n<=1024,'JournalBudget');
        const digest=hash([n,previous,next]);
        const encoded=JSON.stringify({n,previous,value:next,digest});
        ensure(Buffer.byteLength(encoded)<=4194304,'RecordBudget');
        const path=join(root,String(n).padStart(5,'0')+'.json');
        const f=await open(path,'wx');
        try {await f.writeFile(encoded);await f.sync();} finally {await f.close();}
        previous=digest;value=copy(next);
      }});
    } finally {await ticket.close();await unlink(lock);}
  }};
}

const held = (reason,more={}) => ({status:'Held',reason,verified:false,authorized:false,...more});
const observedSummary = row => ({id:row.id,operationId:row.operationId,status:row.status,resultDigest:row.receipt?.resultDigest||null});
const stableContext = (s,p,c) => p?.status==='Ready' && hex(p.digest) && covers(p.provided,[...s.knowledge,...(s.skills||[])]) &&
  covers(p.specialists||[],c.obligations.requiredPreparation);
const proofOK = (proof,row,identity,c,s) => {
  const p=c.obligations;
  if(!(proof?.passed===true && obj(proof.identity) && eq(proof.identity,identity) && proof.operationId===row.operationId &&
    proof.contextDigest===row.contextDigest && proof.resultDigest===row.receipt.resultDigest && text(proof.proofRef) &&
    covers(proof.checks,s.checks) && covers(proof.accepted,s.acceptance) && covers(proof.requirements,s.requirements) &&
    covers(proof.submissions||[],p.requiredSubmission) && evaluateWorkflowEvidence(p.workflow,proof.workflowEvidence).passed))return false;
  // Typed offline evidence cannot unlock native, release or human approval.
  if(p.executionEvidence.length || p.releaseApproval) return false;
  if(p.independentReview && (!id(proof.reviewer)||c.owners.includes(proof.reviewer)||!text(proof.reviewRef)))return false;
  return true;
};

export async function runModelLed({contract,adapter,store,planOnly=false,packets=[],storageMode='A0',codec,signal,mode='model-led'}={}) {
  try {
    ensure(mode==='model-led','ExplicitModeRequired');
    const c=freeze(copy(contract));checkContract(c);
    ensure(typeof planOnly==='boolean' && Array.isArray(packets),'InvalidRequest');
    ensure(['A0','A1'].includes(storageMode),'UnsupportedStorage');
    if(storageMode==='A1')ensure(typeof codec?.packState==='function' && typeof codec?.unpackState==='function','A1Unsupported');
    const pin=(await getIntegratedContractSupport()).implementationFingerprint;
    if(c.implementationFingerprint)ensure(c.implementationFingerprint===pin,'ImplementationChanged');
    const identity=freeze({requestId:c.requestId,projectId:c.projectId,instanceId:c.instanceId,revision:c.revision,
      contractHash:c.contractHash,implementationFingerprint:pin});
    if(!store && planOnly)store=createMemoryStore();
    ensure(typeof store?.withLease==='function','StoreRequired');
    return await store.withLease(async journal=>{
      let state,seq=0;
      const previous=await journal.load();
      if(previous!==null){
        ensure(previous.version===modelLedVersion && previous.mode===storageMode &&
          eq(previous.identity,identity) && previous.digest===hash([previous.mode,identity,previous.seq,previous.body]),'StateMismatch');
        seq=previous.seq;
        state=storageMode==='A1'?await codec.unpackState(previous.body,identity):previous.body;
        ensure(eq(state.identity,identity) && state.version===modelLedVersion && Number.isSafeInteger(seq) && seq>0,'IdentityDrift');
        if(state.plan)ensure(validatePlan(c,state.plan).ok && hash(state.plan)===state.planHash,'StoredPlanDrift');
      } else {
        state={version:modelLedVersion,identity,startedAt:Date.now(),attempts:0,plan:null,planHash:null,steps:{},history:[],issues:[],status:'Planning'};
      }
      const save=async()=>{
        const body=storageMode==='A1'?await codec.packState(copy(state),identity,'A1'):copy(state);
        if(storageMode==='A1')ensure(eq(state,await codec.unpackState(copy(body),identity)),'A1RoundTrip');
        seq++;
        await journal.save({mode:storageMode,version:modelLedVersion,identity,seq,body,digest:hash([storageMode,identity,seq,body])});
      };
      const deadline=state.startedAt+c.budget.maxWallMs;
      const invoke=async (name,input)=>{
        ensure(typeof adapter?.[name]==='function','MissingAdapter:'+name);
        ensure(Date.now()>=state.startedAt,'ClockRollback');
        return await boundedExecutionCall(abort=>adapter[name]({...copy(input),identity,contract:c,signal:abort}),deadline,signal);
      };
      const checkPin = async()=>ensure((await getIntegratedContractSupport()).implementationFingerprint===pin,'ImplementationChanged');
      const already=()=>Object.values(state.steps);
      const validateStored=async()=>{
        for(const row of already()){
          if(row.status!=='Verified') return held('RecoveryRequired',{operationId:row.operationId,applicationStatus:row.status});
          const step=state.plan?.steps.find(s=>s.id===row.id);
          ensure(step && hash(step)===row.stepHash,'CompletedStepDrift');
          const p=await invoke('prepare',{step});
          if(!stableContext(step,p,c) || p.digest!==row.contextDigest) return held('ContextDrift');
          const proof=await invoke('verify',{step,operationId:row.operationId,contextDigest:row.contextDigest,receipt:row.receipt});
          if(!proofOK(proof,row,identity,c,step) || hash(proof)!==row.proofDigest) return held('ProofDrift');
        }
      };
      if(already().length && planOnly) return held('ExistingExecutionNotAPlan');
      const stop=await validateStored(); if(stop)return stop;
      for(;;){
        if(signal?.aborted)return held('ExecutionCancelled');
        if(Date.now()>=deadline)return held('ExecutionTimeout');
        if(!state.plan || state.status==='Replan'){
          if(state.attempts>=c.budget.maxPlans)return held('PlanningBudget',{issues:state.issues});
          state.attempts++; await save();
          const proposed=await invoke('propose',{attempt:state.attempts,issues:state.issues,completed:already().map(observedSummary),packets});
          const plan=copy(proposed);
          const checked=validatePlan(c,plan);
          if(checked.ok)for(const row of already()){
            const newer=plan.steps.find(s=>s.id===row.id);
            if(!newer || hash(newer)!==row.stepHash)checked.issues.push({code:'PreserveVerifiedStep',step:row.id,missing:[]});
          }
          state.issues=checked.issues;
          if(state.issues.length){state.status='Replan';await save();continue;}
          state.plan=plan;state.planHash=hash(plan);state.status='Planned';await save();
        }
        const checked=validatePlan(c,state.plan);
        ensure(checked.ok && hash(state.plan)===state.planHash,'PolicyDrift');
        if(planOnly)return {status:'PlanValidated',plan:copy(state.plan),issues:[],waves:checked.waves,obligations:c.obligations,
          completed:false,authorized:false,executionStatus:'NotRun',identity};
        // No bridge runtime, real release or production capability is exported.
        if(c.obligations.executionEvidence.length||c.obligations.releaseApproval)return held('RuntimeOrReleaseRequired');
        const wave=checked.waves.find(ids=>ids.some(k=>!state.steps[k]));
        if(!wave) {
          await checkPin();
          const hold=await validateStored();if(hold)return hold;
          state.status='CompletedOffline';await save();
          return {status:state.status,identity,operations:already().map(observedSummary),attempts:state.attempts,
            productionVerified:false,releaseApproved:false,modelPerformance:'NotMeasured'};
        }
        const waiting=wave.filter(k=>!state.steps[k]).map(k=>state.plan.steps.find(s=>s.id===k));
        if(waiting.length+state.history.length>c.budget.maxOperations)return held('OperationBudget');
        const requests=[];
        for(const step of waiting){
          const prepared=await invoke('prepare',{step});
          if(!stableContext(step,prepared,c))return held('MissingContext',{step:step.id});
          const contextDigest=prepared.digest;
          const grant=await invoke('authorize',{step,contextDigest});
          if(!(grant?.allowed===true && id(grant.grantId) && obj(grant.identity) && eq(grant.identity,identity) &&
            grant.contextDigest===contextDigest && covers(grant.tools,[step.tool]) && covers(grant.files,step.files) &&
            covers(grant.permissions||[],step.permissions||[]) && (!c.obligations.userApproval || grant.userApproved===true)))return held('GrantRequired',{step:step.id});
          const binding=createExecutionAttempt({runId:c.requestId,stageId:step.id,projectId:c.projectId,workspaceInstanceId:c.instanceId,
            sourceVersion:c.revision,input:{step,identity,contextDigest},policy:c.obligations});
          const operationId=binding.idempotencyKey;
          const row={id:step.id,stepHash:hash(step),operationId,contextDigest,status:'Reserved'};
          requests.push({step,operationId,contextDigest,row});
        }
        await checkPin();
        for(const req of requests) {
          const p=await invoke('prepare',{step:req.step});
          if(!stableContext(req.step,p,c) || p.digest!==req.contextDigest)return held('ContextDrift');
        }
        if(signal?.aborted || Date.now()>=deadline)return held(signal?.aborted?'ExecutionCancelled':'ExecutionTimeout');
        ensure(typeof adapter?.execute==='function' && typeof adapter?.verify==='function','ExecutionUnsupported');
        // All independent reservations are committed before any adapter call.
        for(const {row} of requests){state.steps[row.id]=row;state.history.push({operationId:row.operationId,status:'Reserved'});}
        state.status='Pending';await save();
        const rows=await Promise.allSettled(requests.map(({step,operationId,contextDigest})=>invoke('execute',{step,operationId,contextDigest})));
        let uncertain=false;
        for(const [i,{row}] of requests.entries()){
          const receipt=rows[i].status==='fulfilled'?rows[i].value:null;
          if(receipt?.operationId===row.operationId && ['Applied','NotApplied'].includes(receipt.status) && hex(receipt.resultDigest)){
            row.receipt={operationId:row.operationId,status:receipt.status,resultDigest:receipt.resultDigest};
            row.status=receipt.status;
          }else{row.status='Unknown';uncertain=true;}
          state.history[state.history.length-requests.length+i].status=row.status;
        }
        await save();
        if(uncertain)return held('RecoveryRequired',{operations:already().map(observedSummary)});
        let retry=false;
        for(const {step,row,operationId,contextDigest} of requests){
          const proof=await invoke('verify',{step,operationId,contextDigest,receipt:row.receipt});
          if(row.status==='NotApplied'){
            if(!(proof?.notApplied===true && obj(proof.identity) && eq(proof.identity,identity) &&
               proof.operationId===operationId && proof.contextDigest===contextDigest && proof.resultDigest===row.receipt.resultDigest &&
               text(proof.proofRef)))return held('RecoveryRequired',{operationId});
            delete state.steps[step.id];retry=true;
            state.issues.push({code:'VerifiedNotApplied',step:step.id,missing:[]});
          } else {
            if(!proofOK(proof,row,identity,c,step))return held('EvidenceRequired',{step:step.id});
            row.status='Verified';row.proofDigest=hash(proof);
          }
        }
        state.status=retry?'Replan':'Progress';await save();
        // Optional planner critique sees only verified outcome IDs and digests.
        // It may change outstanding work, never undo a verified step or waive checks.
        if(!retry && typeof adapter.assess==='function' && already().length<state.plan.steps.length){
          const next=await invoke('assess',{completed:already().map(observedSummary),planHash:state.planHash});
          if(next?.action==='Replan'){
            state.status='Replan';state.issues=[{code:'ReviewRemainingPlan',step:null,missing:[]}];await save();
          }else if(next?.action!=='Continue')return held('AssessmentPending');
        }
        if(retry && state.attempts>=c.budget.maxPlans)return held('PlanningBudget',{issues:state.issues});
      }
    });
  } catch(error) {
    // No raw exception strings, host credentials, prompt text or partial proof.
    const code=error?.code;
    return held(typeof code==='string' && /^[A-Za-z0-9_:.-]{1,64}$/.test(code)?code:'AdapterOrStorageFault');
  }
}

export function runHarness({mode,legacy,...options}={}) {
  if(mode==='legacy' && typeof legacy==='function')return legacy(options);
  if(mode==='model-led')return runModelLed(options);
  return held('ExplicitModeRequired');
}
