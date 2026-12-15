// Phase 3 isolated candidate; no ambient host, fs search, tool dispatch, model or permission grant.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContextExperiment, decodeContextState } from './phase2-context.mjs';
import { executionFingerprint } from './execution-contract.mjs';
const plugin = fileURLToPath(new URL('../', import.meta.url));
const sha = value => createHash('sha256').update(value).digest('hex');
const digest = x => sha(JSON.stringify(x));
const fail = code => { throw Object.assign(new Error(code), {code}); };
const own = (obj, key) => Object.hasOwn(obj, key);
const ids = x => [...new Set(x)];
const textId = s => typeof s==='string' && !!s.trim() && s.length<=256;
const version = 'M07-B/1';
const pin='4084f6078d319123150e3ed9548f5fa16ce8ce3cd30b6020952a3b8fbba84e98';
function checkedRead(relative, expected) {
  const f=path.resolve(plugin,relative);
  if (!f.startsWith(plugin) || realpathSync.native(f)!==f) fail('ReferenceBoundary');
  const s=lstatSync(f);
  if (!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>1024*1024) fail('ReferenceBoundary');
  const data=readFileSync(f);
  if (sha(data)!==expected) fail('ReferenceChanged');
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data);
}
const catalog=()=>JSON.parse(checkedRead('core/phase3-catalog.json',pin));
const aliases={
  planning:'planning', 'game-planning':'design G:balance G:ui', design:'G:entry G:requirements G:state G:documents G:delivery',
  gdd:'design', 'gdd-agent':'design', docs:'design', rules:'design G:balance',
  critique:'design G:critique', balance:'rules G:operations G:technical', ui:'design G:ui',
  coordination:'O:entry O:project O:handoff O:reviews O:delivery playbook', orchestrator:'coordination',
  resume:'coordination O:production O:pipeline O:resume records pipeline',
  unity:'U:entry U:backend U:state U:implementation U:delivery', 'unity-agent':'unity',
  implementation:'unity U:component U:code U:compile', code:'implementation',
  rendering:'unity U:content U:rendering U:performance', performance:'unity U:performance',
  blender:'unity U:content U:modeling', modeling:'blender', animation:'unity U:animation',
  'unity-ui':'unity U:ui U:component', 'ui-design':'ui',
  bridge:'unity U:bridge records', official:'unity U:official records',
  input:'unity U:input I:entry records', 'input-agent':'input',
  save:'implementation U:persistence U:input G:entry G:balance G:requirements',
  review:'coordination O:operations routing', release:'review O:pipeline O:production pipeline records',
  comparison:'campaign', pixel:'rendering pixel-contract', content:'unity U:content asset-contract',
  // Voluntarily add these scopes to knowledge / knowledgeByStage. A selected
  // scope is then pinned and required. No implicit reads for other stages.
  'visual-review':'rendering U:visual-review', 'pixel-handoff':'pixel U:pixel-handoff'
};
const experts=['game-systems','game-feel','qa-root-cause'];
function expand(names, db) {
  const values=new Set(['authority']);
  for (const key of names) add(key);
  return [...values];
  function add(k){
    if (values.has(k)) return;
    if (own(db,k)) {
      if (/^[OGU]:/.test(k)) values.add(k[0]+':entry');
      if (k.startsWith('U:')) values.add('U:backend');
      if (experts.includes(k)) values.add('routing');
      values.add(k);
    } else if (own(aliases,k)) for (const ref of aliases[k].split(' ')) add(ref);
    else fail('UnknownRequiredReference');
  }
}
// Search returns pinned metadata only. Search hits do not count as loaded references.
export function searchKnowledge(query='') {
  if (typeof query!=='string'||query.length>256) fail('InvalidQuery');
  return Object.entries(catalog()).filter(([k,v])=>[k,v.firstUse,v.category].join(' ').toLowerCase().includes(query.toLowerCase()))
    .map(([id,{firstUse,category,revision,sha256}])=>({id,firstUse,category,revision,sha256}));
}
// Read-only release preflight. Never rewrite pins or infer approval from changed files.
// Full inventory is intentionally separate from normal selective preparation.
export function checkContextCatalog() {
  const rows=[];
  const db=catalog(); // existing trusted pin + boundary check
  for(const [id,ref] of Object.entries(db)){
    let failure=null;
    try {
      const text=ref.inline??checkedRead(ref.path,ref.sha256);
      if(!text||sha(text)!==ref.sha256)fail('ReferenceChanged');
      if(ref.inline!==undefined ? id!=='planning'||ref.revision!=='M07-B/1'
        : !ref.revision?.endsWith(':'+ref.sha256.slice(0,16)))fail('ReferenceRevision');
    }catch(e){failure=e.code||'ReadFailure';}
    rows.push({id,revision:ref.revision,sha256:ref.sha256,failure});
  }
  return {ok:rows.length>0&&rows.every(r=>r.failure===null),catalogSHA:pin,rows};
}
function blocks(text) {
  // Keep paragraphs, lists, tables and code fences intact. Never truncate a large block.
  const chunks=[];let current='',fence=null;
  for (const line of text.match(/[^\n]*\n|[^\n]+$/g)??[]) {
    const marker=/^\s*([\x60~]{3,})/.exec(line)?.[1];
    if (marker && !fence) fence=marker;
    else if (marker && marker[0]===fence?.[0] && marker.length>=fence.length) fence=null;
    current+=line;
    if (!fence && !line.trim() && !/^#{1,6} [^\n]+\r?\n\s*$/.test(current)) {chunks.push(current);current='';}
  }
  if (current) chunks.push(current);
  if (!chunks.length || chunks.join('')!==text || fence) fail('InvalidKnowledgeBlock');
  return chunks;
}
// Refill slack at document boundaries with whole paragraphs, in source order.
// Start from an already valid packing; never turn an existing BudgetHold into a pass.
// No compressed authority or cross-call content cache. M08-A still owns session reuse.
function refill(groups, entries, render, budget, check) {
  if(groups.length<2)return groups;
  const next=[];
  let group=[],space=budget-render([]).length;
  const room=space;
  const width=x=>JSON.stringify(x).length+(group.length?1:0);
  const add=x=>{space-=width(x);group.push(x);};
  const flush=()=>{next.push(group);group=[];space=room;};
  for(const entry of entries){
    check();
    if(width(entry)<=space){add(entry);continue;}
    let chunks;
    try { chunks=blocks(entry.content); } catch { return groups; }
    let part=1, content='';
    const piece=()=>({...entry,content,part});
    for (const block of chunks){
      const cost=JSON.stringify(block).length-2;
      if(width(piece())+cost>space){
        if(content){add(piece());part++;content='';}
        if(!group.length)return groups;
        flush();
        if(width(piece())+cost>space)return groups;
      }
      content+=block;
    }
    if(content)add(part===1?entry:piece());
  }
  if(group.length)flush();
  if(next.length>=groups.length)return groups;
  let size=0;
  for(const part of next){
    const text=render(part);
    if(text.length>budget)return groups;
    size+=Buffer.byteLength(text);
  }
  return size<groups.reduce((n,g)=>n+Buffer.byteLength(render(g)),0)?next:groups;
}
function validateScope(s) {
  if (![s.projectId,s.instanceId,s.stage].every(textId) || !(textId(s.revision)||Number.isSafeInteger(s.revision)&&s.revision>=0)) fail('ScopeRequired');
  for (const k of ['requestId','stepId','implementationFingerprint','contractHash']) if (s[k]!==undefined&&!textId(s[k])) fail('InvalidScope');
  for (const k of ['required','optional']) if (!Array.isArray(s[k])||s[k].length>128||!s[k].every(textId)) fail('InvalidRequest');
  if (!Number.isInteger(s.budget)||s.budget<128||s.budget>12000) fail('InvalidBudget');
}
const scopeOf=({projectId,instanceId,stage,revision,requestId,stepId,implementationFingerprint,contractHash})=>({
  projectId,instanceId,revision,stage,...(requestId===undefined?{}:{requestId}),...(stepId===undefined?{}:{stepId}),
  ...(implementationFingerprint===undefined?{}:{implementationFingerprint}),...(contractHash===undefined?{}:{contractHash})});
const item=(id,meta,text)=>({id,revision:meta.revision,sha256:meta.sha256,content:text});
export function prepareContext(options={}) {
  const req={required:[],optional:[],budget:12000,...options};
  const scope=scopeOf(req);
  const ledger={version,scope,catalogSHA:pin,required:[],optional:[],prepared:[],providedAt:[],missing:[],stale:[],
    omitted:[],sources:[],failures:[],budget:req.budget,unconfirmed:[],hostDelivery:'Unknown',modelUse:'Unknown',modelInputTokens:'NotMeasured',
    actualHostBytes:'NotMeasured',permissionGranted:false};
  const check=()=>{if(req.signal?.aborted) fail('Cancelled');};
  const stop=(status,more=[])=>{
    ledger.missing=ids([...ledger.missing,...ledger.required.filter(id=>!ledger.prepared.includes(id))]);
    ledger.unconfirmed=[...ledger.required];
    return {ok:false,status,provided:[],specialists:[],ledger,packets:[],digest:null,errors:[status,...more]};
  };
  try{
    validateScope(req);
    const db=catalog(), names=ids([req.stage,...req.required]);
    for(const id of names) if (!own(db,id)&&!own(aliases,id)) ledger.missing.push(id);
    if(ledger.missing.length) return stop('MissingCriticalContext');
    ledger.required=expand(names,db);
    if (names.includes('ui') && ledger.required.includes('U:entry')) ledger.required=ids([...ledger.required,'U:ui']);
    const pending=ids(req.optional).filter(id=>!ledger.required.includes(id)&&!names.includes(id));
    ledger.optional=pending;
    ledger.unconfirmed=[...ledger.required];
    const prev=req.previousLedger;
    if(prev && (!Array.isArray(prev.sources)||prev.version!==version||!prev.scope)) return stop('InvalidPreviousLedger');
    const changed=prev && (prev.scope.projectId!==scope.projectId||prev.scope.instanceId!==scope.instanceId||
      prev.scope.revision!==scope.revision||prev.catalogSHA!==pin);
    const loaded=new Map();
    function get(id,mandatory) {
      check();
      const meta=db[id];
      const old=prev?.sources.find(x=>x.id===id);
      if(old&&(changed||old.sha256!==meta.sha256||old.revision!==meta.revision)) ledger.stale.push(id);
      const text=meta.inline??checkedRead(meta.path,meta.sha256);
      if (!text.length||sha(text)!==meta.sha256) fail('ReferenceChanged');
      ledger.prepared.push(id);
      ledger.sources.push({id,mandatory,category:meta.category,revision:meta.revision,sha256:meta.sha256,
        stage:req.stage,sourceBytes:Buffer.byteLength(text),refreshed:ledger.stale.includes(id)});
      loaded.set(id,item(id,meta,text));
    }
    for (const id of ledger.required) {
      try{get(id,true);}catch(e){
        if(e.code==='Cancelled') throw e;
        ledger.missing.push(id);ledger.stale=ids([...ledger.stale,id]);ledger.failures.push({id,reason:e.code||'ReadFailure'});
      }
    }
    if(ledger.missing.length) return stop('MissingCriticalContext');
    const auth=loaded.get('authority');
    const render=parts=>JSON.stringify({version,scope,authority:auth,knowledge:parts});
    const fits=parts=>render(parts).length<=req.budget;
    if(!fits([])) return stop('BudgetHold',['authority']);
    const groups=[];let group=[];
    for(const id of ledger.required.slice(1)){
      check();
      const entry=loaded.get(id);
      if(fits([...group,entry])){group.push(entry);continue;}
      if(group.length){groups.push(group);group=[];}
      if(fits([entry])) {group.push(entry);continue;}
      let content='',part=1;
      const split=txt=>({...entry,part,content:txt});
      for(const block of blocks(entry.content)){
        if(fits([split(content+block)])){content+=block;continue;}
        if(!content) return stop('BudgetHold',[id]);
        groups.push([split(content)]);part++;content=block;
        if(!fits([split(content)])) return stop('BudgetHold',[id]);
      }
      if(content) group.push(split(content));
    }
    if(group.length||!groups.length) groups.push(group);
    const selected=refill(groups,ledger.required.slice(1).map(id=>loaded.get(id)),render,req.budget,check);
    ledger.packing={original:groups.length,selected:selected.length,authority:'FullPerPreparedPacket'};
    const packets=selected.map((parts,i)=>{
      const text=render(parts),h=sha(text);
      return {id:'ctx-'+(i+1)+'-'+h.slice(0,20),stage:req.stage,ids:['authority',...ids(parts.map(p=>p.id))],
        text,chars:text.length,sha256:h,mandatory:true};
    });
    const mandatoryDigest=digest({version,scope,required:ledger.required,packets:packets.map(p=>p.sha256)});
    const now=req.now??(()=>performance.now()), start=now(), limit=req.optionalMs??25;
    if(!Number.isFinite(start)||!Number.isFinite(limit)||limit<0) return stop('InvalidClock');
    for(const id of pending){
      check();
      let reason;
      const elapsed=now()-start;
      if(!Number.isFinite(elapsed)||elapsed<0||elapsed>=limit) reason='Time';
      else if(!own(db,id)) reason='NotIndexed';
      else {
        try{
          get(id,false);
          const body=render([loaded.get(id)]),h=sha(body);
          const end=now()-start;
          if(!Number.isFinite(end)||end<0||end>=limit) reason='Time';
          else if(body.length>req.budget) reason='Budget';
          else packets.push({id:'extra-'+packets.length+'-'+h.slice(0,20),stage:req.stage,ids:['authority',id],text:body,chars:body.length,sha256:h,mandatory:false});
        }catch(e){if(e.code==='Cancelled') throw e;reason='Unavailable';}
      }
      if(reason) ledger.omitted.push({id,reason});
    }
    check();
    ledger.providedAt=packets.map(({id,ids,stage,sha256,chars,mandatory})=>({id,ids,stage,sha256,chars,mandatory,delivery:'Unknown'}));
    ledger.mandatoryDigest=mandatoryDigest;
    const ok=selected.length===1;
    return {ok,status:ok?'Ready':'NeedsContextSplit',provided:ok?names:[],specialists:[],ledger,packets,digest:mandatoryDigest,
      errors:ok?[]:['DeliverAndVerifyAllRequiredPartsBeforeAction']};
  }catch(e){const code=e.code==='ENOENT'?'MissingCatalog':e.code||'InvalidRequest'; ledger.failures.push({reason:code});return stop(code);}
}

import {prepareSpecialistTask} from './specialist-router.mjs';
function providerRequest({contract,step,signal,previousLedger,budget=12000,optional=[]}) {
  const {requiredPreparation=[],requiredSubmission=[]}=contract.obligations||{};
  const required=ids([...(contract.knowledge||[]),...(contract.knowledgeByStage?.[step.stage]||[]),...(step.knowledge||[]),...(step.skills||[]),...requiredPreparation,...requiredSubmission]);
  return {stage:step.stage,required,optional,projectId:contract.projectId,instanceId:contract.instanceId,
    revision:contract.revision,requestId:contract.requestId,stepId:step.id,implementationFingerprint:contract.implementationFingerprint,contractHash:contract.contractHash,signal,previousLedger,budget};
}
export function contextProvider(args) {
  return prepareContext(providerRequest(args));
}
// Only the trusted owner composes transport and specialistOptions, not task/step JSON.
// Neither raw receipts nor bodies are retained in the ledger. Acknowledgement is
// limited to the supplied adapter's boundary, never model use, approval or execution.
async function deliver(original, request, transport, preparedProfiles) {
  const r=original;
  const held=code=>({...r,ok:false,status:code,errors:[code],provided:[],specialists:[]});
  if(!['Ready','NeedsContextSplit'].includes(r.status)) return r;
  if(r.ledger.required.some(k=>experts.includes(k)&&!preparedProfiles.includes(k)))return held('NeedsSpecialistPacket');
  if(!transport||typeof transport.send!=='function'||typeof transport.verify!=='function')return held('DeliveryUnconfirmed');
  const scope=scopeOf(request);
  const confirmed=new Set();
  for(const p of r.packets.filter(x=>x.mandatory)){
    if(request.signal?.aborted)return held('Cancelled');
    try{
      const packet=structuredClone(p);
      const response=await transport.send(packet,structuredClone(scope));
      if(request.signal?.aborted)return held('Cancelled');
      if(!response||response.id!==p.id||response.sha256!==p.sha256||
        Object.entries(scope).some(([key,val])=>response[key]!==val)||
        ![p.sha256,sha(packet.text)].every(x=>x===response.sha256)||
        await transport.verify(structuredClone(response),structuredClone(p),structuredClone(scope))!==true)return held('DeliveryUnconfirmed');
      confirmed.add(p.id);
      r.ledger.providedAt.find(row=>row.id===p.id).delivery='AdapterConfirmed';
    }catch{return held('DeliveryUnconfirmed');}
    r.ledger.unconfirmed=r.ledger.required.filter(id=>r.packets.some(x=>x.mandatory&&x.ids.includes(id)&&!confirmed.has(x.id)));
  }
  if(request.signal?.aborted)return held('Cancelled');
  const again=prepareContext({...request,optional:[]});
  if(!again.digest||again.digest!==(r.ledger.baseDigest??r.ledger.mandatoryDigest)||r.ledger.unconfirmed.length)return held('RevalidateContext');
  r.ledger.hostDelivery='AdapterConfirmed';
  return {...r,status:'Ready',ok:true,errors:[],provided:ids([request.stage,...request.required]),specialists:preparedProfiles};
}
export async function deliverContext(request,transport) {
  const options={required:[],...request};
  return deliver(prepareContext(options),options,transport,[]);
}
export async function provideStage(args){ return collectStage(args,false); }
// This path only constructs materials. A prepared packet is neither delivery nor a capability.
export async function stageMaterials(args){ return collectStage(args,true); }
async function collectStage(args,materialOnly){
  const request=providerRequest(args), r=prepareContext(request);
  if(!r.digest)return r;
  const hold=code=>({...r,status:code,errors:[code],provided:[],specialists:[],ok:false});
  const active=r.ledger.required.filter(k=>experts.includes(k));
  const auth=JSON.parse(r.packets[0].text).authority;
  for(const profileId of active){
    const o=args.specialistOptions;
    if(!o||o.sourceVersion!==request.revision||!o.task||request.signal?.aborted) return hold('NeedsSpecialistPacket');
    try{
      for (const [target,source] of [['requirements','requirementIds'],['acceptance','acceptanceIds']]){
        if(Array.isArray(args.contract[target]) && executionFingerprint(args.contract[target])!==executionFingerprint(o.task[source]||[]))return hold('SpecialistScopeMismatch');
      }
      const s=await prepareSpecialistTask({...o,profileId,task:{...o.task,specialists:ids([...(o.task.specialists||[]),...active])}});
      if(s.status!=='Ready'||!s.packet)return hold('NeedsSpecialistPacket');
      const {packetHash,...packetData}=s.packet;
      if(packetHash!==executionFingerprint(packetData)||s.packet.profileId!==profileId||s.packet.sourceVersion!==request.revision)return hold('InvalidSpecialist');
      const key='profile:'+profileId;
      const content=JSON.stringify(s.packet);
      const text=JSON.stringify({version,scope:scopeOf(request),authority:auth,knowledge:[{id:key,content}]});
      r.ledger.required.push(key);r.ledger.unconfirmed.push(key);
      if(materialOnly&&text.length>request.budget){
        // Split a serialized profile at complete top-level JSON field boundaries only.
        const pieces=Object.entries(s.packet).map(([k,v])=>v===undefined?null:JSON.stringify({[k]:v}).slice(1,-1)).filter(Boolean);
        if('{'+pieces.join(',')+'}'!==content) return hold('InvalidSpecialist');
        const render=(raw,part)=>JSON.stringify({version,scope:scopeOf(request),authority:auth,knowledge:[{id:key,part,content:raw}]});
        const groups=[];let part='{';
        for(let i=0;i<pieces.length;i++){
          const piece=pieces[i]+(i===pieces.length-1?'}':',');
          if(render(part+piece,groups.length+1).length>request.budget){
            if(part==='{')return hold('SpecialistBudgetHold');
            groups.push(part);part='';
          }
          part+=piece;
          if(render(part,groups.length+1).length>request.budget)return hold('SpecialistBudgetHold');
        }
        groups.push(part);
        for(const [ix,raw] of groups.entries()){
          const body=render(raw,ix+1),h=sha(body),id='profile-'+profileId+'-'+(ix+1)+'-'+h.slice(0,20);
          const meta={id,stage:request.stage,ids:['authority',key],chars:body.length,sha256:h,mandatory:true};
          r.packets.push({...meta,text:body});r.ledger.providedAt.push({...meta,delivery:'Unknown'});
        }
        r.ledger.prepared.push(key);
        r.ledger.sources.push({id:key,mandatory:true,category:'professional',revision:request.revision,stage:request.stage,sha256:sha(content),packetHash,sourceBytes:Buffer.byteLength(content)});
        continue;
      }
      if(text.length>request.budget){r.ledger.missing.push(key);return hold('SpecialistBudgetHold');}
      const h=sha(text),id='profile-'+profileId+'-'+h.slice(0,20);
      const meta={id,stage:request.stage,ids:['authority',key],chars:text.length,sha256:h,mandatory:true};
      r.packets.push({...meta,text});
      r.ledger.providedAt.push({...meta,delivery:'Unknown'});r.ledger.prepared.push(key);
      r.ledger.sources.push({id:key,mandatory:true,category:'professional',revision:request.revision,stage:request.stage,
        sha256:sha(content),packetHash,sourceBytes:Buffer.byteLength(content)});
    }catch{return hold('NeedsSpecialistPacket');}
  }
  if(active.length) {
    r.ledger.baseDigest=r.digest;
    r.digest=digest([r.digest,...r.packets.filter(p=>p.id.startsWith('profile-')).map(p=>p.sha256)]);
    r.ledger.mandatoryDigest=r.digest;
  }
  if(materialOnly)return {...r,status:'Prepared',ok:false,provided:[],specialists:[],profiles:active,requested:ids([request.stage,...request.required])};
  return deliver(r,request,args.transport,active);
}
// Preserve native M05-A pipeline A1 serialization only when explicitly requested.
// New Model-Led state has no agentRequest duplication. It binds the immutable
// identity once, not full prompt/knowledge bodies, via a separate versioned envelope.
export async function runWithStorage(mode,fn) {
  if(!['A0','A1'].includes(mode)||typeof fn!=='function')fail('InvalidStorageMode');
  return createContextExperiment(mode).run(fn);
}
const identityFields=['projectId','instanceId','revision','implementationFingerprint','contractHash','requestId'];
function identitySeal(x) {
  if(!x||identityFields.some(k=>!(textId(x[k])||k==='revision'&&Number.isSafeInteger(x[k])&&x[k]>=0)))fail('MissingStateIdentity');
  return executionFingerprint(x);
}
const schema='M07-B/identity/1';
export function packState(state,identity,mode='A0'){
  if(!['A0','A1'].includes(mode))fail('InvalidStorageMode');
  const seal=identitySeal(identity);
  if(identitySeal(state?.identity)!==seal||!state.version||own(state,'contextStore'))fail('IdentityMismatch');
  const data=JSON.parse(JSON.stringify(state));
  if(executionFingerprint(data)!==executionFingerprint(state))fail('NonSerializableState');
  if(mode==='A1')delete data.identity;
  const value={schema,mode,identitySeal:seal,data};
  return {...value,checksum:executionFingerprint(value)};
}
export function unpackState(record,identity) {
  const seal=identitySeal(identity);
  if(!record||record.schema!==schema||!['A0','A1'].includes(record.mode)||record.identitySeal!==seal)fail('IdentityMismatch');
  const {checksum,...value}=record;
  if(Object.keys(value).length!==4||executionFingerprint(value)!==checksum||!value.data?.version)fail('InvalidState');
  const data=JSON.parse(JSON.stringify(value.data));
  if(value.mode==='A1'){
    if(own(data,'identity'))fail('InvalidState');
    data.identity=structuredClone(identity);
  }
  if(identitySeal(data.identity)!==seal||own(data,'contextStore'))fail('IdentityMismatch');
  return data;
}
export const readLegacyContext = record=>decodeContextState(record);

