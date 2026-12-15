// M08-A/1. Trusted host callbacks are never taken from a plan or a task DTO.
// The memory-only authority acknowledgement is invalid after process restart.
// A packet-set receipt is not user approval, specialist submission or model understanding.
import {createHash,randomUUID} from 'node:crypto';
import {executionFingerprint as hash,getIntegratedContractSupport} from './execution-contract.mjs';
import {createTaskContract} from './model-led.mjs';
import {stageMaterials} from './phase3-context.mjs';
const sha=s=>createHash('sha256').update(s,'utf8').digest('hex');
const copy=x=>structuredClone(x);
const ok=(v,reason)=>{if(!v) throw Object.assign(new Error(reason),{hold:reason});};
const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=256;
const inFlight=new WeakSet(),authorityMemory=new WeakMap(),guards=new WeakMap();
const planner={id:'planner',stage:'planning',knowledge:[]};
const hold=(status,ledger)=>({status,ok:false,authorized:false,completed:false,executionStatus:'NotRun',ledger,provided:[],specialists:[],packets:[],digest:null});
const checkSignal=signal=>ok(!signal?.aborted,'Cancelled');
const checkPin=async contract=>ok((await getIntegratedContractSupport()).implementationFingerprint===contract.implementationFingerprint,'ImplementationChanged');
function validate(contract) {
 const {contractHash,version,obligations,...raw}=contract;
 ok(hash(contract)===hash(createTaskContract(raw)),'ContractDrift');
}
function snapshotView(view,contract){
 ok(view&&[view.sessionId,view.hostId,view.modelId].every(text)&&
    (text(view.epoch)||(Number.isSafeInteger(view.epoch)&&view.epoch>=0)),'MissingSessionIdentity');
 const pins={projectId:contract.projectId,instanceId:contract.instanceId,revision:contract.revision,
   implementationFingerprint:contract.implementationFingerprint,contractHash:contract.contractHash,
   permissionsDigest:hash(contract.permissions)};
 for(const [key,value] of Object.entries(pins))if(Object.hasOwn(view,key))ok(view[key]===value,'ScopeMismatch');
 return {...pins,sessionId:view.sessionId,hostId:view.hostId,modelId:view.modelId,epoch:view.epoch,
   continuity:view.continuity===true};
}
const checkView=async (channel,c,v)=>ok(hash(snapshotView(await channel.snapshot(),c))===hash(v),'SessionChanged');
function compact(packet) {
 const body=JSON.parse(packet.text);
 body.authority={id:'authority',revision:body.authority.revision,sha256:body.authority.sha256};
 const text=JSON.stringify(body),h=sha(text);
 return {...packet,id:packet.id+'-s-'+h.slice(0,10),text,chars:text.length,sha256:h};
}
function inspect(r) {
 ok(r.status==='Prepared',r.status||'PreparationHeld');
 ok(r.packets.length>0 && r.packets.every(p=>p.mandatory&&p.text.length<=12000&&p.text.length===p.chars&&sha(p.text)===p.sha256),'PacketIntegrity');
 const sources=new Map(),seq=new Map();
 for(const p of r.packets){
  const {authority,knowledge}=JSON.parse(p.text);
  ok(authority.id==='authority'&&sha(authority.content)===authority.sha256,'AuthorityIntegrity');
  if(sources.has('authority'))ok(sources.get('authority')===authority.content,'AuthorityIntegrity');
  sources.set('authority',authority.content);
  for(const k of knowledge){
   if(k.part!==undefined){ok(k.part===(seq.get(k.id)||0)+1,'SequenceMismatch');seq.set(k.id,k.part);}
   sources.set(k.id,(sources.get(k.id)??'')+k.content);
  }
 }
 ok(!r.ledger.missing.length&&r.ledger.required.length===sources.size,'MandatoryContextMissing');
 for(const id of r.ledger.required) {
   const entry=r.ledger.sources.find(x=>x.id===id&&x.mandatory);
   ok(entry&&sources.has(id)&&sha(sources.get(id))===entry.sha256,'MandatoryContextMissing');
   if(id.startsWith('profile:')){
     const {packetHash,...record}=JSON.parse(sources.get(id));
     ok(packetHash===entry.packetHash&&hash(record)===packetHash&&record.profileId===id.slice(8),'InvalidSpecialist');
   }
 }
}
const build=async ({contract,step=planner,signal,specialistOptions,budget=12000})=>{
 checkSignal(signal);validate(contract);await checkPin(contract);
 const r=await stageMaterials({contract,step,signal,specialistOptions,budget});
 if(r.status!=='Prepared')return hold(r.status,r.ledger);
 inspect(r);checkSignal(signal);
 return r;
};
export async function previewRuntime(args={}){
 try {
  const r=await build(args);
  if(r.status!=='Prepared')return r;
  return {...r,ok:true,authorized:false,executionStatus:'NotRun',deliveryConfirmed:false};
 }catch(e){return hold(e.hold||'InvalidPreparation');}
}
async function checkFresh(args,before) {
 const r=await build(args);
 ok(r.status==='Prepared'&&before===r.digest,'RevalidateContext');
}
export async function prepareRuntime({contract,step=planner,channel,signal,specialistOptions,mode='repeat',budget=12000}={}) {
 let ledger,owned=false;
 try {
   ok(['repeat','session'].includes(mode),'InvalidMode');
   ok(typeof channel?.snapshot==='function'&&typeof channel.verify==='function'&&
      (typeof channel.sendBatch==='function'||typeof channel.send==='function'),'DeliveryUnconfirmed');
   ok(!inFlight.has(channel),'SessionBusy');inFlight.add(channel);owned=true;
   const args={contract:copy(contract),step:copy(step),signal,specialistOptions,budget};
   const c=args.contract;
   const view=snapshotView(await channel.snapshot(),c);
   const r=await build(args);
   if(r.status!=='Prepared'){authorityMemory.delete(channel);return r;}
   ledger=copy(r.ledger);
   const binding=hash([view,ledger.catalogSHA,ledger.sources.map(x=>[x.id,x.revision,x.sha256]),r.digest]);
   const batch=typeof channel.sendBatch==='function';
   const isSession=mode==='session'&&view.continuity;
   // Unknown continuity ONLY permits fresh full content, in a single verified delivery.
   ok(view.continuity||batch||r.packets.length===1,'ContinuityUnconfirmed');
   const reuse=isSession&&authorityMemory.get(channel)===binding;
   authorityMemory.delete(channel);
   const packets=r.packets.map((p,i)=>isSession&&(i>0||reuse)?compact(p):copy(p));
   const unique=new Set(packets.map(x=>x.id));ok(unique.size===packets.length,'DuplicatePacket');
   const scope0={...ledger.scope,...view,deliveryId:randomUUID(),sourceDigest:r.digest,
     batchDigest:hash(packets.map(x=>[x.id,x.sha256])),authorityDigest:ledger.sources.find(s=>s.id==='authority').sha256};
   const scope={...scope0,scopeDigest:hash(scope0)};
   const assertScope=async()=>{checkSignal(signal);await checkView(channel,c,view);checkSignal(signal);};
   const before=copy(packets);
   ledger.delivery={version:'M08-A/1',requested:mode,active:isSession?'session':'repeat',scopeDigest:scope.scopeDigest,
     authorityReused:reuse,commonCopies:isSession?(reuse?0:1):packets.length,receiptScope:'TrustedAdapterOnly',
     modelUse:'Unknown',actualHostBytes:'NotMeasured',modelInputTokens:'NotMeasured'};
   ledger.providedAt=packets.map(({text,...q})=>({...q,delivery:'Unknown'}));
   await assertScope();
   const delivered=copy(packets);
   const receipts=batch?await channel.sendBatch(delivered,copy(scope)):null;
   if(batch)ok(Array.isArray(receipts)&&receipts.length===packets.length,'ReceiptCountMismatch');
   for(let i=0;i<packets.length;i++){
    await assertScope();
    const p=before[i];
    const response=batch?receipts[i]:await channel.send(delivered[i],copy(scope));
    ok(response&&response.id===p.id&&response.sha256===p.sha256&&
       Object.entries(scope).every(([k,v])=>response[k]===v)&&hash(delivered[i])===hash(p),'DeliveryUnconfirmed');
    ok(await channel.verify(copy(response),copy(p),copy(scope))===true,'DeliveryUnconfirmed');
    ledger.providedAt[i].delivery='AdapterConfirmed';
   }
   await checkFresh(args,r.digest);await assertScope();
   if(isSession)authorityMemory.set(channel,binding);else authorityMemory.delete(channel);
   ledger.unconfirmed=[];ledger.hostDelivery='AdapterConfirmed';
   const result={ok:true,status:'Ready',digest:r.digest,scopeDigest:scope.scopeDigest,packets:before,ledger,
     provided:r.requested,specialists:r.profiles,authorized:false,completed:false,executionStatus:'NotRun'};
   guards.set(result,{channel,plan:channel.plan,continuity:view.continuity,check:async()=>{await checkFresh(args,r.digest);await assertScope();}});
   return result;
 }catch(e){if(owned)authorityMemory.delete(channel);return hold(e.hold||'DeliveryUnconfirmed',ledger);}
 finally{if(owned)inFlight.delete(channel);}
}
// The planner receives a summary only AFTER full mandatory material delivery to the same trusted endpoint.
// The original host adapter still handles a single planning DTO and checks its limits.
export async function preparePlanningSession({delivery,channel,...args}={}){
 const r=await prepareRuntime({...args,step:planner,channel:channel??delivery});
 if(!r.ok)return r;
 if(guards.get(r)?.continuity!==true)return hold('ContinuityUnconfirmed',r.ledger);
 const text=JSON.stringify({protocol:'M08-A/1',boundTo:r.scopeDigest,mandatoryDigest:r.digest,parts:r.packets.length,
   specialists:r.specialists,receiptBoundary:'AdapterConfirmed',authorityGranted:false,modelUse:'Unknown'});
 const h=sha(text);
 const result={...r,packets:[{id:'binding-'+h.slice(0,18),stage:'planning',ids:r.ledger.required,text,sha256:h,chars:text.length,mandatory:true}]};
 guards.set(result,guards.get(r));
 return result;
}
export function guardPlanningTransport(ctx,transport){
 const guard=guards.get(ctx),assertCurrent=guard?.check;ok(guard?.channel===transport,'HostBindingRequired');
 ok(typeof assertCurrent==='function'&&typeof transport?.plan==='function','InvalidSession');
 return {async plan(input){await assertCurrent();ok(guard.plan===transport.plan,'HostBindingRequired');const result=await guard.plan.call(transport,input);await assertCurrent();return result;}};
}
