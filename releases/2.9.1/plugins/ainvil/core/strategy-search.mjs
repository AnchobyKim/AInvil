// Opt-in, offline analysis of trusted, deterministic, pure adapters only.
// No adapter loading from JSON, no server tools, no controller/GDD permissions.
import { compareStrategyOutcomes } from "./design-analysis.mjs";
import { exactBalanceWithChoices } from "./exact-balance.mjs";
import { integer, requireThat as check, object } from "./production-qa-shared.mjs";

class Limit extends Error {}
class IllegalAction extends Error {}
const range = (x, what) => integer(x, what, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
const amount = (x, what) => x === undefined ? 0 : range(x, what);
const rational = x => x.numerator + "/" + x.denominator;
function label(x) {
  check(typeof x === "string" && x.trim() && x.length <= 128, "Invalid action or event label");
  return x;
}
// No hash-only comparison, lossy JSON coercion, or implicit private fields.
// Adapters must include all transition-relevant data and cannot use object identity or key order.
function canonical(x, depth = 0) {
  check(depth < 48, "Nested state too deep");
  if (typeof x === "string" && x.length > 65536) throw new Limit("state size");
  if (x === null || typeof x === "boolean" || typeof x === "string") return JSON.stringify(x);
  if (typeof x === "number" && Number.isFinite(x) && !Object.is(x, -0) &&
      (!Number.isInteger(x) || Number.isSafeInteger(x))) return JSON.stringify(x);
  check(x && typeof x === "object", "State must be JSON data");
  const keys = Object.keys(x);
  const array = Array.isArray(x);
  check(Object.getPrototypeOf(x) === (array ? Array.prototype : Object.prototype) &&
    Reflect.ownKeys(x).length === keys.length + Number(array) &&
    keys.every(k => Object.hasOwn(Object.getOwnPropertyDescriptor(x, k), "value")), "Non-plain state");
  if (array) check(x.length === keys.length && keys.every((k,i) => String(i) === k), "Sparse state array");
  const text = array ? "[" + x.map(y => canonical(y, depth+1)).join(",") + "]" :
    "{" + keys.sort().map(k => JSON.stringify(k) + ":" + canonical(x[k], depth+1)).join(",") + "}";
  if (text.length > 65536) throw new Limit("state size");
  return text;
}
function inspect(game, opts, count, observations) {
  const { seed = 0, objective = "win", sequence, policy, maxDepth = 64,
    maxStates = 1024, maxEdges = 16000, maxOperations = 250000 } = opts;
  integer(maxDepth, "maxDepth", 0, 128);
  integer(maxStates, "maxStates", 1, 1024);
  integer(maxEdges, "maxEdges", 1, 16000);
  integer(maxOperations, "maxOperations", 1, 1000000);
  canonical(seed);
  check(objective === "win" || objective === "reward", "Unsupported objective");
  check(sequence === undefined || (Array.isArray(sequence) && policy === undefined &&
    [...sequence].every(label)), "Invalid sequence or more than one fixed mode");
  check(policy === undefined || typeof policy === "function", "Expected a pure policy");
  const mode = sequence ? "sequence" : policy ? "policy" : "adaptive";
  const nodes = [], states = [], memo = new Map(), identities = new Map();
  const {decisions, visible, identitiesByObservation} = observations;
  function visit(state, depth, net) {
    const sid = canonical(state);
    const publicState = game.observe(structuredClone(state));
    const obs = canonical(publicState);
    if (game.key !== undefined) {
      const key = canonical(game.key(structuredClone(state)));
      check(!identities.has(key) || identities.get(key) === sid, "State-key collision");
      identities.set(key, sid);
    }
    const id = depth + ":" + (objective === "reward" ? net : 0) + ":" + sid;
    if (memo.has(id)) { count.memoHits++; return memo.get(id); }
    if (states.length >= maxStates) throw new Limit("state budget");
    const node = { id:"s" + states.length, depth, observation:structuredClone(publicState) };
    const row = { id:node.id };
    nodes.push(node); states.push(row); memo.set(id,node); count.states++;
    const end = game.terminal(structuredClone(state));
    if (end !== null) {
      object(end,"terminal");
      check(typeof end.win === "boolean", "Missing win boolean");
      node.end = {win:end.win, reward:amount(end.reward,"terminal reward")};
      row.terminalScore = objective === "win" ? Number(end.win) : range(net + node.end.reward,"terminal net");
      return node;
    }
    if (depth === maxDepth) throw new Limit("depth budget before termination");
    const names = game.actions(structuredClone(state));
    check(Array.isArray(names) && names.length && [...names].every(label) && new Set(names).size === names.length,
      "Missing, duplicate or invalid legal actions");
    if (names.length > 32) throw new Limit("action budget");
    const info = depth + ":" + obs;
    const legal = canonical([...names].sort());
    check(!visible.has(info) || visible.get(info) === legal, "Hidden legal-action mismatch");
    visible.set(info, legal);
    if (mode === "adaptive") {
      // Full observable state only. Refusing is preferable to leaking private RNG into an optimum.
      check(!identitiesByObservation.has(info) || identitiesByObservation.get(info) === sid, "Hidden-state ambiguity: use a public policy or a belief-state adapter");
      identitiesByObservation.set(info, sid);
    }
    let chosen = names;
    if (mode !== "adaptive") {
      const pick = sequence ? sequence[depth] :
        policy({observation:structuredClone(publicState), depth, actions:[...names].sort()});
      if (!names.includes(pick)) throw new IllegalAction("Illegal or missing action at decision " + depth);
      check(!decisions.has(info) || decisions.get(info) === pick, "Policy not deterministic at same public information");
      decisions.set(info,pick);
      chosen = [pick];
    }
    node.actions = new Map();
    row.actions = chosen.map((a, i) => {
      const edges = game.step(structuredClone(state),a);
      check(Array.isArray(edges) && edges.length, "Missing outcomes");
      if (edges.length > 256) throw new Limit("branch budget");
      const seen = new Map(), events = new Set(), links = [];
      const action = "a" + i;
      node.actions.set(action, {a,links});
      const outcomes = [...edges].map(edge => {
        if (count.edges >= maxEdges) throw new Limit("edge budget");
        count.edges++;
        object(edge,"edge");
        const weight = integer(edge.weight,"event weight",1,1000000);
        const reward = amount(edge.reward,"reward"), cost = amount(edge.cost,"cost");
        const identity = canonical([edge.state,cost,reward]);
        if (edge.event !== undefined) {
          label(edge.event);
          check(!events.has(edge.event),"Duplicate event ID");
          events.add(edge.event);
        }
        check(!seen.has(identity) || (edge.event !== undefined && seen.get(identity)),
          "Duplicate outcome: aggregate the weights or supply distinct event IDs");
        seen.set(identity,edge.event !== undefined);
        const delta = range(reward-cost,"net edge reward");
        const dest = visit(edge.state,depth+1,objective === "reward" ? range(net+delta,"net") : 0);
        links.push({dest,weight,cost,reward,event:edge.event});
        return {to:dest.id,weight,rewards:{cost,net:range(delta+(dest.end?.reward ?? 0),"net payout"),
          win:Number(dest.end?.win ?? false),actions:1}};
      });
      return {id:action,outcomes};
    });
    return node;
  }
  const root = visit(game.initial(structuredClone(seed)),0,0);
  const table = exactBalanceWithChoices({states,scenarios:[{id:"run",start:root.id}],
    horizon:nodes.reduce((n,r)=>Math.max(n,r.depth),0),horizonScore:0,policyKind:"full-information-upper-bound",
    objective:"expected-terminal-score",rewardMetrics:["cost","net","win","actions"],maxOperations});
  const metrics = table.scenarios[0].expectedRewards;
  const choice = new Map(table.choices.map(c=>[c.id,c.action]));
  // A positive-mass winning branch if one exists. Never describe the witness as the distribution.
  const witnesses = new Map();
  function witness(n, preferWin = true) {
    if (witnesses.has(n)) return witnesses.get(n);
    if (n.end) return {win:n.end.win,trace:[],terminal:n.end,finalObservation:n.observation};
    const {a,links} = n.actions.get(choice.get(n.id));
    const total = links.reduce((s,l)=>s+l.weight,0);
    let result;
    for (const {dest,weight,cost,reward,event} of links) {
      const child = witness(dest, preferWin);
      const step = {observation:n.observation,action:a,cost,reward,...(event!==undefined&&{event}),weight,total,next:dest.observation};
      result = {...child,trace:[step,...child.trace]};
      if (child.win === preferWin) break;
    }
    witnesses.set(n,result);
    return result;
  }
  const {trace,terminal,finalObservation} = witness(root);
  const win = root.end ? Number(root.end.win)+"/1" : rational(metrics.win);
  witnesses.clear();
  const loss = win !== "1/1" && terminal.win ? witness(root,false) : null;
  const impossibleDecisions = mode === "adaptive" && objective === "win" ?
    table.choices.filter(x=>x.objective.numerator==="0").map(x=>{
      const n=nodes[Number(x.id.slice(1))];
      return {depth:n.depth,observation:n.observation};
    }):null;
  return { status:"EXACT", seed, mode, objective, ...count, operations:table.operations,
    impossibleDecisions, ...(loss && {exampleLoss:loss}),
    win, reward:root.end ? root.end.reward+"/1" : rational(metrics.net),
    cost:rational(metrics.cost), expectedActions:rational(metrics.actions),
    impossible:mode === "adaptive" && objective === "win" && win === "0/1" ? true : null,
    trace,terminal,finalObservation,scope:"Supplied adapter and seed only. One witness, not all chance branches. Ties use first action." };
}
const publicLedger = () => ({decisions:new Map(),visible:new Map(),identitiesByObservation:new Map()});
function run(game,opts,observations) {
  const count = {states:0,edges:0,memoHits:0};
  try { return inspect(game,opts,count,observations); }
  catch (e) {
    const limited = e instanceof Limit || /budget exceeded/i.test(e?.message);
    return {status:limited ? "INCONCLUSIVE" : "INVALID", reason:e?.message ?? "Adapter error", ...(e instanceof IllegalAction && {illegalAction:true}), ...count};
  }
}
export function analyze(game,options={}) { return run(game,options,publicLedger()); }

function order(a, b) {
  const [x,y] = a.split("/").map(BigInt), [u,v] = b.split("/").map(BigInt);
  const sign = x*v - u*y;
  return sign > 0n ? 1 : sign < 0n ? -1 : 0;
}
// Compare order ranks, not float approximations. A seed is a declared scenario, not a random draw.
export function comparePolicies(game, {seeds, strategies, objective="win", maxTrials=100, ...limits}={}) {
  const results=[];
  try {
    integer(maxTrials,"maxTrials",1,4000);
    check(Array.isArray(seeds) && new Set(seeds.map(s=>canonical(s))).size === seeds.length, "Duplicate or invalid seed");
    check(Array.isArray(strategies) && strategies.every(s=>s && !("seed" in s)), "Invalid policy");
    const scenarios=seeds.map((_,i)=>"case"+i);
    const rows=strategies.map(({id,sequence,policy})=>({id,role:sequence?"sequence":policy?"policy":"adaptive"}));
    const objectives=[{id:"rank",direction:"max"}];
    const contract={strategies:rows,scenarios,objectives};
    compareStrategyOutcomes({...contract,outcomes:[]});
    const history=strategies.map(publicLedger), outcomes=[];
    for (const [i,seed] of seeds.entries()) {
      const block=[];
      for (const [j,{id,sequence,policy}] of strategies.entries()) {
        if (results.length >= maxTrials) throw new Limit("trial budget");
        const r=run(game,{...limits,seed,sequence,policy,objective},history[j]);
        results.push({scenario:scenarios[i],strategy:id,result:r});
        if (r.status !== "EXACT") return {status:r.status,reason:r.reason,results};
        block.push({strategy:id,value:r[objective]});
      }
      for (const {strategy,value} of block)
        outcomes.push({strategy,scenario:scenarios[i],status:"Reached",
          metrics:{rank:block.filter(b=>order(b.value,value)<0).length}});
    }
    const comparison=compareStrategyOutcomes({...contract,outcomes});
    return {status:"EXACT", objective, results, comparison,
      scope:"Ordinal ranks of exact rational objectives, within declared seeds and strategies only. Not population win rates."};
  } catch (e) {
    return {status:e instanceof Limit?"INCONCLUSIVE":"INVALID",reason:e?.message ?? "Adapter error",results};
  }
}

// Optional open-loop search. A legal prefix may end early; suffixes after termination do not execute.
export function enumerateSequences(game,{alphabet,length,seeds=[0],maxTrials=1000,...limits}={}) {
  const info={trials:0,covered:0,universal:0,rejected:0,example:null};
  try {
    integer(maxTrials,"maxTrials",1,100000);
    integer(length,"length",0,128);
    check(Array.isArray(alphabet) && alphabet.length && alphabet.length<=32 &&
      [...alphabet].every(label) && new Set(alphabet).size===alphabet.length, "Invalid alphabet");
    check(Array.isArray(seeds) && seeds.length && seeds.length<=250 &&
      new Set(seeds.map(s=>canonical(s))).size===seeds.length, "Invalid seeds");
    const size=BigInt(alphabet.length)**BigInt(length);
    info.space=String(size);
    for (let i=0n;i<size;i++) {
      let k=i;
      const sequence=Array.from({length},()=>{
        const a=alphabet[Number(k%BigInt(alphabet.length))];
        k/=BigInt(alphabet.length);
        return a;
      }).reverse();
      let ok=true;
      const cases=[];
      for (const seed of seeds) {
        if (info.trials>=maxTrials) throw new Limit("sequence trial budget");
        info.trials++;
        const r=analyze(game,{...limits,seed,sequence});
        if (r.status==="INVALID" && r.illegalAction) {
          info.rejected++;ok=false;break;
        }
        if (r.status!=="EXACT") return {status:r.status,reason:r.reason,...info};
        if (r.win!=="1/1") {ok=false;break;}
        if (!info.example) cases.push(r);
      }
      if (ok) { info.universal++; info.example ??= {sequence,cases}; }
      info.covered++;
    }
    return {status:"EXACT",...info,scope:"All strings of the stated length and alphabet over declared seeds; early failures short-circuit, terminal suffixes counted separately."};
  } catch (e) {
    return {status:e instanceof Limit?"INCONCLUSIVE":"INVALID",reason:e?.message ?? "Adapter error",...info};
  }
}
