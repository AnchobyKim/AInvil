// A fixed, data-only bridge to Phase 5.4 strategy-search. Never import caller code.
// Public states are a declaration, not proof the game reveals these states.
import {workerData, parentPort} from 'node:worker_threads';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const graphSHA='e9a471687fbfcf5f185a57d890ffca39f75b43e0d310ad533a251e478335e1a3';
const sha=x=>createHash('sha256').update(x).digest('hex');
const obj=(x,keys)=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype&&
  Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const ok=(v,e='PublicGraphInvalid')=>{if(!v)throw new Error(e)};
const list=(x,n)=>Array.isArray(x)&&x.length>0&&x.length<=n;
const id=x=>typeof x==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(x)&&!Object.hasOwn(Object.prototype,x)&&x!=='prototype';
const int=(x,lo,hi)=>Number.isSafeInteger(x)&&lo<=x&&x<=hi&&!Object.is(x,-0);
function bind(g,mode){
  const options={adaptive:[],'fixed-sequence':['sequence'],'fixed-policy':['policy'],compare:['sequence'],enumerate:['length']};
  ok(Object.hasOwn(options,mode)&&obj(g,['information','start','states',...options[mode]])&&
    g.information==='fully-public'&&list(g.states,64)&&id(g.start));
  const table=new Map(),alphabet=new Set();
  let edges=0;
  for(const s of g.states){
    ok(id(s.id)&&!table.has(s.id));
    if(obj(s,['id','win','reward'])){
      ok(typeof s.win==='boolean'&&int(s.reward,-1000000,1000000));
      table.set(s.id,{terminal:{win:s.win,reward:s.reward}});continue;
    }
    ok(obj(s,['id','actions'])&&list(s.actions,8));
    const actions=new Map();
    for(const a of s.actions){
      ok(obj(a,['id','outcomes'])&&id(a.id)&&!actions.has(a.id)&&list(a.outcomes,16));
      alphabet.add(a.id);ok(alphabet.size<=8);
      const seen=new Set();
      actions.set(a.id,a.outcomes.map(o=>{
        ok(++edges<=256&&obj(o,['to','weight','cost','reward'])&&id(o.to)&&int(o.weight,1,1000000)&&
          int(o.cost,0,1000000)&&int(o.reward,-1000000,1000000));
        const k=JSON.stringify([o.to,o.cost,o.reward]);
        ok(!seen.has(k),'AggregateIdenticalOutcomes');seen.add(k);
        return {state:o.to,weight:o.weight,reward:o.reward,cost:o.cost};
      }));
    }
    table.set(s.id,{actions});
  }
  ok(table.get(g.start)?.actions,'StartDecisionRequired');
  for(const {actions} of table.values()) if(actions) for(const es of actions.values()) for(const o of es) ok(table.has(o.state));
  const game={initial:()=>g.start,observe:s=>s,terminal:s=>table.get(s).terminal??null,
    actions:s=>[...table.get(s).actions.keys()],step:(s,a)=>table.get(s).actions.get(a)};
  const opts={};
  if(g.policy!==undefined){
    ok(list(g.policy,64));
    const rules=new Map();
    for(const r of g.policy){
      ok(obj(r,['state','action'])&&id(r.state)&&id(r.action)&&table.get(r.state)?.actions?.has(r.action)&&!rules.has(r.state));
      rules.set(r.state,r.action);
    }
    for(const [s,v] of table) if(v.actions)ok(rules.has(s),'IncompletePolicy');
    opts.policy=({observation})=>rules.get(observation);
  }
  if(g.sequence!==undefined){
    ok(list(g.sequence,16)&&g.sequence.every(a=>id(a)&&alphabet.has(a)));
    opts.sequence=g.sequence;
  }
  if(mode==='enumerate'){
    ok(int(g.length,1,16));opts.length=g.length;opts.alphabet=[...alphabet];
  }
  return {game,opts};
}

async function run({mode,publicState:g,budget:b}){
  const pins=Object.fromEntries(['design-analysis','exact-balance','execution-contract','production-qa-shared','strategy-search']
    .map(k=>['core/'+k+'.mjs',sha(readFileSync(new URL('./'+k+'.mjs',import.meta.url)))]));
  ok(sha(JSON.stringify(pins))===graphSHA,'StrategyDependencyMismatch');
  const {game,opts}=bind(g,mode);
  const {analyze,comparePolicies,enumerateSequences}=await import('./strategy-search.mjs');
  let result;
  if(mode==='compare') result=comparePolicies(game,{...b,seeds:[0],strategies:[{id:'fixed',...opts},{id:'adaptive'}]});
  else if (mode==='enumerate') result=enumerateSequences(game,{...b,...opts});
  else result=analyze(game,{...b,...opts});
  ok(Buffer.byteLength(JSON.stringify(result))<=128*1024,'ResultTooLarge');
  return {result,graphSHA,scope:'Maximise win probability in this declared fully public graph only; no hidden state, gameplay proof or population claim. Sequence enumeration counts legal winning words with terminal suffixes, not distinct policies. Budgets for depth, states, edges and DP operations apply per trial.'};
}
if(parentPort){
  try{parentPort.postMessage({ok:true,data:await run(workerData)})}
  catch(e){parentPort.postMessage({ok:false,error:['AggregateIdenticalOutcomes','StartDecisionRequired','IncompletePolicy','StrategyDependencyMismatch','ResultTooLarge'].includes(e.message)?e.message:'PublicGraphInvalid'})}
}
