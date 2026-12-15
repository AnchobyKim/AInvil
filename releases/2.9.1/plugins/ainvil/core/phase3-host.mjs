// M07-C/1: local transport boundary, not an authority issuer, agent runner or tool dispatcher.
import { createHash, randomUUID } from 'node:crypto';
import { executionFingerprint } from './execution-contract.mjs';

export const hostProtocol = 'M07-C/1';
const digest = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const text = v => typeof v === 'string' && !!v.trim() && v.length <= 512;
const isSha = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const record = v => v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v)===Object.prototype;
const check = (valid, code) => { if(!valid) throw Object.assign(new Error(code),{code}); };
const exact = (o, fields) => record(o) && Object.keys(o).every(k=>fields.includes(k));
const copy = data => {
  const raw = JSON.stringify(data);
  check(raw && Buffer.byteLength(raw,'utf8')<=256*1024, 'M07C_SIZE');
  return JSON.parse(raw);
};
const keys = ['projectId','instanceId','revision','implementationFingerprint'];
const matching = (a,b) => keys.every(k => a?.[k] === b[k]);
const publicContract = c => Object.fromEntries([
  'requestId','goal','projectId','instanceId','revision','implementationFingerprint',
  'requirements','confirmed','constraints','modifiable','protected','acceptance','owners','knowledge',
  'checks','permissions','tools','budget','policy','recovery','risks','suggestions',
  'kind','risk','knowledgeByStage','prerequisites','acceptanceByRequirement','ownerByFile',
  'toolOwners','criteria','obligations','version','contractHash'
].filter(k=>Object.hasOwn(c,k)).map(k=>[k,c[k]]));
const safeTools = ['inspect','draft','evaluate','fixture-write'];
const noAuthority = {authorized:false,verified:false,completed:false,tokenUsage:'NotMeasured',delivery:'Unknown'};
function packetView(p) {
  check(text(p?.id) && text(p.stage) && Array.isArray(p.ids) && p.ids.every(text) &&
        typeof p.text==='string' && p.text.length>0 && p.text.length<=12000 &&
        isSha(p.sha256) && p.sha256===digest(p.text),'M07C_PACKET');
  return {id:p.id,stage:p.stage,ids:p.ids,text:p.text,sha256:p.sha256};
}
export function createHostAdapter({identity,transport,prepare,authorize,execute,verify,tools=['inspect'],maxPlans=3}={}) {
  check(exact(identity,keys) && keys.every(k=>text(identity[k])) && isSha(identity.implementationFingerprint),'M07C_IDENTITY');
  check(Number.isSafeInteger(maxPlans) && maxPlans>0 && maxPlans<=3,'M07C_LIMIT');
  check(Array.isArray(tools) && tools.every(n=>safeTools.includes(n)), 'M07C_TOOLS');
  const allowed=new Set(tools);
  const pinned=Object.freeze(copy(identity)), events=[], receipts=new Map();
  const active=new Set();
  let issued=0;
  const event=(kind,receiptId,details={})=>{const v=Object.freeze({kind,receiptId,...noAuthority,...details});events.push(v);return v};
  const observe=(kind,o)=>{
    check(exact(o,['receiptId','identity','stepId','artifactDigest','tool']) &&
      matching(o.identity,pinned) && receipts.has(o.receiptId) && text(o.stepId) &&
      isSha(o.artifactDigest),'M07C_OBSERVATION');
    const r=receipts.get(o.receiptId);
    check(r.some(s=>s.id===o.stepId && (kind!=='ToolRequested' || (o.tool===s.tool && allowed.has(o.tool)))),'M07C_UNBOUND_STEP');
    check(kind==='ToolRequested'||o.tool===undefined,'M07C_OBSERVATION');
    const key=executionFingerprint([kind,o.receiptId,o.stepId,o.artifactDigest]);
    check(!active.has(key),'M07C_DUPLICATE');
    active.add(key);
    return event(kind,o.receiptId,{artifactDigest:o.artifactDigest,stepDigest:digest(o.stepId)});
  };
  const checkTask = c => check(matching(c,pinned) && text(c.requestId), 'M07C_STALE');
  const host = {
    protocol:hostProtocol,
    async propose({contract,issues=[],completed=[],attempt=1,packets=[]}) {
      checkTask(contract);
      check(issued<maxPlans,'M07C_LIMIT');
      check(typeof transport?.plan==='function','M07C_UNSUPPORTED');
      check(Array.isArray(packets) && packets.length<=1,'M07C_SPLIT_REQUIRED');
      check(Array.isArray(contract.tools) && contract.tools.every(t=>allowed.has(t)),'M07C_TOOLS');
      check(Array.isArray(issues)&&Array.isArray(completed)&&Number.isSafeInteger(attempt)&&attempt>=0,'M07C_REQUEST');
      // Explicit application-selected DTOs only. No model-visible function/permission tokens.
      const input=copy({protocol:hostProtocol,identity:pinned,contract:publicContract(contract),
        attempt,issues,completed,packets:packets.map(packetView)});
      const receiptId=executionFingerprint([randomUUID(),input]);
      issued++;
      event('PlanRequested',receiptId,{requestDigest:executionFingerprint(input),packets:input.packets.length});
      let raw;
      try { raw=await transport.plan({...input,receiptId}); }
      catch { event('NoResponse',receiptId); check(false,'M07C_UNCONFIRMED'); }
      check(exact(raw,['receiptId','plan']) && raw.receiptId===receiptId,'M07C_BAD_RECEIPT');
      const plan=copy(raw.plan??null);
      check(exact(plan,['steps','suggestions']) && Array.isArray(plan.steps) && plan.steps.length>0 &&
        plan.steps.length<=128 && plan.steps.every(s=>record(s)&&text(s.id)&&typeof s.tool==='string'&&
        allowed.has(s.tool)&&contract.tools.includes(s.tool)),'M07C_PLAN');
      // Receipt correlates a response, NOT trusted model provenance, review or Core acceptance.
      receipts.set(receiptId,plan.steps.map(s=>({id:s.id,tool:s.tool})));
      event('PlanProposed',receiptId,{planDigest:executionFingerprint(plan)});
      return plan;
    },
    submitResult:o=>observe('UnverifiedResult',o),
    requestTool:o=>observe('ToolRequested',o),
    collectEvidence:o=>observe('EvidenceReference',o),
    observations:()=>copy(events)
  };
  // Core alone decides whether to call these separately supplied trusted callbacks.
  // No automatic tool execution follows a proposal, result or evidence reference.
  for(const [key,cb] of Object.entries({prepare,authorize,execute,verify})) {
    if(cb===undefined) continue;
    check(typeof cb==='function','M07C_CALLBACK');
    host[key]=async input=>{checkTask(input.contract);
      if(input.step) check(allowed.has(input.step.tool) && input.contract.tools.includes(input.step.tool),'M07C_TOOLS');
      return cb(input);};
  }
  return Object.freeze(host);
}
