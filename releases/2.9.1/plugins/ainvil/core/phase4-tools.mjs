// M08-B/1 private platform profile. No shell/URL/path/content supplied by a model.
import {createHash} from 'node:crypto';
import {open,readFile,lstat,realpath} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {executionFingerprint as hash,getIntegratedContractSupport} from './execution-contract.mjs';
import {createTaskContract} from './model-led.mjs';
export const sha=b=>createHash('sha256').update(b).digest('hex');
export const check=(b,code)=>{if(!b)throw Object.assign(new Error(code),{code})};
export const equal=(a,b)=>a!==undefined&&b!==undefined&&hash(a)===hash(b);
const proper=o=>o&&Object.getPrototypeOf(o)===Object.prototype;
const keys=(o,list)=>proper(o)&&equal(Object.keys(o).sort(),[...list].sort());
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
// The explicit ferry fixture is deliberately finite: no model-controlled file path or bytes.
const ferry=c=>c.projectId==='pier-lab';
export function gameCard({instanceId,implementationFingerprint,revision}){
  const pier=/^pier-[0-9a-f]{20}$/.test(instanceId);
  check(hex(implementationFingerprint)&&hex(revision)&&(pier||/^card-[0-9a-f]{20}$/.test(instanceId)),'Identity');
  return createTaskContract({requestId:pier?'pier-wayfinding':'route-card',projectId:pier?'pier-lab':'lantern-lab',instanceId,revision,implementationFingerprint,
    kind:'idea',goal:pier?'Ferry terminal puzzle: direct the player to Pier 7. Survey the unread berth note. Then choose a concise accessible sign layout: a single route line with flanking arrow, or stack the direction and double arrow. Keep a text direction in either layout.':'Read the isolated lantern-game sign brief, draft one short sign, then add its verified turn. Text design only.',
    confirmed:pier?['Only the isolated sign. Keep PIER 7 as the heading. Show exactly the observed route; do not predict it.']:['No code or game changes. Only the local wayfinding design card.'],
    owners:['designer'],knowledge:['O:entry'],checks:['match-brief'],permissions:['write-fixture'],
    requirements:['survey','draft','finish'],acceptance:['observed','legible','correct-turn'],
    prerequisites:{draft:['survey'],finish:['draft']},protected:['brief.json'],modifiable:['sign.txt'],
    acceptanceByRequirement:{survey:['observed'],draft:['legible'],finish:['correct-turn']},
    tools:['inspect','fixture-write'],ownerByFile:{'sign.txt':'designer'},
    criteria:{survey:'Read the observed route before choosing arrow.',draft:pier?'Create exactly PIER 7 and a newline.':'Create the EXIT sign.',finish:pier?'After inspect, choose line or stack layout and include that route word and arrow.':'Append a single accurate turn.'},
    budget:{maxSteps:3,maxPlans:2,maxOperations:3,maxParallel:1,maxWallMs:540000}});
}
export const identity=c=>Object.fromEntries(['projectId','instanceId','revision','implementationFingerprint','contractHash'].map(k=>[k,c[k]]));
const actions=['inspect','create','revise'],reads=['card_status','card_contract'];
export const opId=(c,action)=>hash([identity(c),c.requestId,action]);
export const makeArgs=(c,action,extras={})=>({...identity(c),...action?{action,operationId:opId(c,action)}:{},...extras});
const ids=['projectId','instanceId','revision','implementationFingerprint','contractHash'];
const def=(name,desc,fields,extra={})=>({name,description:desc,inputSchema:{type:'object',additionalProperties:false,
  properties:{...Object.fromEntries(fields.map(k=>[k,{type:'string'}])),...extra},required:fields}});
export const fixtureSchema=(c={})=>[
  def('card_status','Read bound isolated design state.',ids),
  def('card_contract','Read the approved narrow contract.',ids),
  def('card_apply','Inspect, create or revise a single scoped sign.',[...ids,'action','operationId','planHash','contextDigest','turn',...(ferry(c)?['layout']:[])],
    {action:{type:'string',enum:actions},turn:{type:'string',enum:['none','left','right']},...(ferry(c)?{layout:{type:'string',enum:['none','line','stack']}}:{})}),
  def('card_evidence','Get original receipt only; no dispatch.',[...ids,'action','operationId'],{action:{type:'string',enum:actions}})];
export function verifyToolRequest(c,grant,name,args,now=Date.now()){
  check(proper(grant)&&equal(grant.identity,identity(c))&&grant.approved===true&&grant.scope===(ferry(c)?'owned-pier-card-v1':'owned-design-card-v1')&&
    Number.isSafeInteger(grant.until)&&Number.isSafeInteger(grant.start)&&now>=grant.start&&now<grant.until&&
    grant.until-grant.start<=c.budget.maxWallMs,'Grant');
  const spec=fixtureSchema(c).find(t=>t.name===name);
  check(spec&&keys(args,spec.inputSchema.required),'Schema');
  check(ids.every(k=>args[k]===c[k]),'WrongBinding');
  if(reads.includes(name))return name;
  check(actions.includes(args.action)&&args.operationId===opId(c,args.action),'BadOperation');
  if(name==='card_apply'){
    check(hex(args.planHash)&&hex(args.contextDigest)&&
      (args.action==='revise'?['left','right'].includes(args.turn):args.turn==='none'),'BadAction');
    if(ferry(c))check(args.action==='revise'?['line','stack'].includes(args.layout):args.layout==='none','Layout');
    if(args.action!=='inspect')check(equal(c.modifiable,['sign.txt'])&&c.permissions.includes('write-fixture')&&
      grant.write===true&&c.tools.includes('fixture-write'),'WriteNotGranted');
  }
  return args.action;
}
export async function safeData(file,mayBeAbsent=false){
  try{
    const s=await lstat(file);
    check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<=32768&&await realpath(file)===resolve(file),'FileBoundary');
    const f=await open(file,'r');
    try{const o=await f.stat();check(o.ino===s.ino&&o.dev===s.dev&&o.nlink===1&&o.size===s.size,'Changed');
      return await f.readFile('utf8');}finally{await f.close()}
  }catch(e){if(mayBeAbsent&&e.code==='ENOENT')return null;throw e}
}
async function fresh(file,data){
  const f=await open(file,'wx');
  try{await f.writeFile(data);await f.sync()}finally{await f.close()}
}
const draft=c=>ferry(c)?'PIER 7\n':'EXIT\n';
const revised=(c,turn,layout)=>draft(c)+(ferry(c)&&layout==='stack'?(turn==='left'?'LEFT\n<<':'RIGHT\n>>'):(turn==='left'?'<- LEFT':'RIGHT ->'))+'\n';
export async function readCard(root,c){
  for(const f of [root,join(root,'output')])check((await lstat(f)).isDirectory()&&await realpath(f)===resolve(f),'DirBoundary');
  const source=await safeData(join(root,'brief.json'));
  check(sha(source)===c.revision,'Revision');
  const v=JSON.parse(source);check(keys(v,ferry(c)?['turn','instanceId','nonce']:['turn','instanceId'])&&(!ferry(c)||hex(v.nonce))&&v.instanceId===c.instanceId&&['left','right'].includes(v.turn),'Brief');
  const content=await safeData(join(root,'output','sign.txt'),true);
  return {turn:v.turn,content,currentSHA:content===null?null:sha(content)};
}
export function verifyDiskReport({packet,contract:c,snapshot,request:r}){
  check(proper(packet)&&equal(packet.binding,identity(c))&&r.operationId===opId(c,r.action)&&packet.operationId===r.operationId&&
    packet.requestHash===hash(r)&&packet.status==='Applied'&&packet.action===r.action,'Receipt');
  const expected=r.action==='inspect'?null:r.action==='create'?draft(c):revised(c,snapshot.turn,r.layout);
  check(packet.turn===snapshot.turn&&snapshot.content===expected&&snapshot.currentSHA===(expected===null?null:sha(expected))&&
    packet.after===snapshot.currentSHA&&packet.before===(r.action==='revise'?sha(draft(c)):null)&&
    (r.action!=='revise'||r.turn===snapshot.turn),'DiskMismatch');
  return true;
}
export async function createFixtureProfile({root,contract:c,grant}){
  check(root===resolve(root)&&equal(c,gameCard(c))&&equal(grant.identity,identity(c)),'Identity');
  const frozen=structuredClone(grant);await readCard(root,c);
  const folder=join(root,'ledger');
  check((await lstat(folder)).isDirectory()&&await realpath(folder)===folder,'LedgerBoundary');
  let busy=false;
  const entry=(action,suffix)=>join(folder,action+'.'+suffix+'.json');
  const read=async action=>{
    const reserved=await safeData(entry(action,'reservation'),true),commit=await safeData(entry(action,'result'),true);
    if(!reserved&&!commit)return null;
    check(reserved&&commit,'RecoveryRequired');
    const q=JSON.parse(reserved),packet=JSON.parse(commit);
    check(packet.operationId===opId(c,action)&&packet.requestHash===hash(q)&&packet.action===action&&
      packet.status==='Applied'&&equal(packet.binding,identity(c))&&q.action===action,'LedgerDrift');
    return packet;
  };
  async function call(name,raw){
    check(!busy,'Busy');busy=true;
    try{
      const r=structuredClone(raw),action=verifyToolRequest(c,frozen,name,r);
      check((await getIntegratedContractSupport()).implementationFingerprint===c.implementationFingerprint,'Build');
      const before=await readCard(root,c);
      if(name==='card_contract')return c;
      if(name==='card_status')return {binding:identity(c),currentSHA:before.currentSHA};
      const existing=await read(action);
      if(name==='card_evidence'){check(existing,'NoReceipt');return existing}
      if(existing){check(existing.requestHash===hash(r),'OperationConflict');return {...existing,duplicate:true}}
      const index=actions.indexOf(action);
      for(const prior of actions.slice(0,index))check(await read(prior),'Prerequisite');
      check(before.content===(action==='revise'?draft(c):null),'UnexpectedState');
      if(action==='revise')check(r.turn===before.turn,'WrongTurn');
      const permissionFile=join(root,'authorizations',action+'.json');
      const approval=JSON.parse(await safeData(permissionFile));
      check(equal(approval,{request:r,core:'PlanValidated',grant:hash(frozen)}),'CoreApproval');
      verifyToolRequest(c,frozen,name,r);
      await fresh(entry(action,'reservation'),JSON.stringify(r));
      // From here any interruption is an unknown outcome. No replay on an incomplete journal.
      const file=join(root,'output','sign.txt');
      if(action==='create')await fresh(file,draft(c));
      if(action==='revise'){
        const handle=await open(file,'r+');
        try{
          const s=await handle.stat(),l=await lstat(file);
          check(!l.isSymbolicLink()&&l.isFile()&&s.nlink===1&&s.ino===l.ino&&s.dev===l.dev&&
            await realpath(file)===file&&await handle.readFile('utf8')===draft(c),'DraftChanged');
          const tail=Buffer.from(revised(c,r.turn,r.layout).slice(draft(c).length));
          check((await handle.write(tail,0,tail.length,Buffer.byteLength(draft(c)))).bytesWritten===tail.length,'Uncertain');
          await handle.sync();
        }finally{await handle.close()}
      }
      const after=await readCard(root,c);
      const packet={status:'Applied',operationId:r.operationId,action,binding:identity(c),requestHash:hash(r),
        turn:before.turn,before:before.currentSHA,after:after.currentSHA};
      verifyDiskReport({packet,contract:c,snapshot:after,request:r});
      await fresh(entry(action,'result'),JSON.stringify(packet));
      return packet;
    }finally{busy=false}
  }
  return {tools:fixtureSchema(c),call};
}
