#!/usr/bin/env node
import { encoded, note } from "../core/phase1-observation.mjs";
// Each request uses its own process: static path resolvers never leak between projects.
import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { automationActions, maxAutomationRequestBytes } from "../core/automation.mjs";
const cli = fileURLToPath(new URL("../cli/ainvil-cli.mjs", import.meta.url));
const { version } = JSON.parse(readFileSync(new URL("../.codex-plugin/plugin.json", import.meta.url), "utf8"));
const selection = { projectRoot: { type: "string", description: "Absolute Unity project directory" }, workspaceRoot: { type: "string", description: "Absolute isolated AInvil workspace; defaults to project/.ainvil" } };
export const platformTools = [{ name: "ainvil_automation", description: "AInvil durable work/meaning queue, production pipeline, graph sync, setup/recovery, blind visual reviews, playtest knowledge and controlled experiments. Work requests are performed by the current Codex; no second model is called. Validation requires executeValidation:true.",
  inputSchema: { type: "object", properties: { ...selection, action: { type: "string", enum: automationActions.filter((s) => s !== "meaning-watch") }, parameters: { type: "object" } }, required: ["action"], additionalProperties: false } },
{ name: "ainvil_context", description: "Refresh the project's incremental index and semantic queue, then retrieve bounded source context with stale meanings excluded.",
  inputSchema: { type: "object", properties: { ...selection, query: { type: "string" }, maxChars: { type: "integer", minimum: 512, maximum: 50000 }, maxResults: { type: "integer", minimum: 1, maximum: 30 }, hops: { type: "integer", minimum: 0, maximum: 2 } }, required: ["query"], additionalProperties: false } }];


// Phase 5.6: public table adapter, no project path, no runtime authority.
// Re-review both source and dependency seal before explicitly changing this pin.
const workerURL=new URL('../core/public-graph-worker.mjs',import.meta.url);
const workerPin='8ba6b0e6fb70f995f4ab94f629304e4aaddfeb040e8afa441b520075f66052e2';
const strategyName='ainvil_strategy_search';
const limits={maxStates:512,maxEdges:4096,maxOperations:150000,maxDepth:16,maxTrials:256,wallMs:5000};
const modes=['adaptive','fixed-policy','fixed-sequence','compare','enumerate'];
const fields={
  adapterId:{type:'string',enum:['public-graph-v1']},adapterHash:{type:'string',enum:[workerPin]},
  mode:{type:'string',enum:modes},
  publicState:{type:'object',description:'Declared public info only. Ids: ASCII letter then up to 31 alphanumerics, _ or -. {information:"fully-public",start:id,states:[{id,actions:[{id,outcomes:[{to:id,weight:positiveInt,cost:nonnegativeInt,reward:int}]}]} or {id,win:boolean,reward:int}]}. Add sequence:[actionId,...] for compare or fixed-sequence, policy:[{state:id,action:id},...] for fixed-policy, or length:1..16 for enumerate. Up to 64 states, 8 distinct actions, 16 outcomes per action, 256 edges. No hidden state or private RNG.'},
  budget:{type:'object',additionalProperties:false,required:Object.keys(limits),properties:Object.fromEntries(Object.entries(limits).map(([k,max])=>[k,{type:'integer',minimum:1,maximum:max}]))}
};
platformTools.push({name:strategyName,description:'Exact finite public graph win strategy, fixed-sequence counterexample vs adaptive, or bounded universal sequence search. Pure data only. Use only when state is fully visible. maxTrials covers the batch; other search ceilings per trial. wallMs includes worker startup. No Unity execution.',
  inputSchema:{type:'object',required:Object.keys(fields),properties:fields,additionalProperties:false}});
const matches=(x,schema)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===Object.keys(schema).length&&Object.keys(schema).every(k=>Object.hasOwn(x,k));
let available=2;
async function search(args,signal){
  const started=performance.now();
  if(!matches(args,fields)||args.adapterId!=='public-graph-v1'||args.adapterHash!==workerPin||!modes.includes(args.mode)||
     !matches(args.budget,limits)||Object.entries(limits).some(([k,max])=>!Number.isSafeInteger(args.budget[k])||args.budget[k]<1||args.budget[k]>max)||
     Buffer.byteLength(JSON.stringify(args))>32768) throw new Error('InvalidStrategyEnvelope');
  if(signal?.aborted)throw new Error('SearchCancelled');
  if(!available)throw new Error('StrategyBusy');
  if(createHash('sha256').update(readFileSync(workerURL)).digest('hex')!==workerPin)throw new Error('StrategyAdapterMismatch');
  const b={...args.budget};
  const resourceLimits={maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:8,stackSizeMb:4};
  const worker=new Worker(workerURL,{workerData:args,execArgv:[],env:{},resourceLimits});
  available--;
  let timer,abort,answer;
  const elapsed=()=>performance.now()-started;
  try{
    answer=await new Promise((resolve,reject)=>{
      abort=()=>reject(new Error('SearchCancelled'));
      signal?.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>reject(new Error('SearchDeadline')),Math.max(1,b.wallMs-elapsed()));
      worker.once('error',()=>reject(new Error('SearchWorkerHeld')));
      worker.once('exit',()=>reject(new Error('SearchEnded')));
      worker.once('message',m=>m?.ok?resolve(m.data):reject(new Error(m?.error||'SearchHeld')));
    });
  }finally{
    clearTimeout(timer);signal?.removeEventListener('abort',abort);
    await worker.terminate();available++;
  }
  if(signal?.aborted)throw new Error('SearchCancelled');
  if(elapsed()>=b.wallMs)throw new Error('SearchDeadline');
  return {...answer,adapterId:args.adapterId,adapterHash:workerPin,mode:args.mode,budget:b,resourceLimits,
    memoryScope:'Worker V8 resource limits; not a process RSS quota',elapsedMs:elapsed(),runtimeVerified:false,release:false};
}

export async function callPlatformTool(name, args = {}, {signal}={}) {
  note("mcp-call");
  if(name===strategyName)return search(args,signal);
  if (!platformTools.some((t) => t.name === name)) throw new Error("Unknown tool");
  const projectRoot = args.projectRoot || process.env.AINVIL_PROJECT_PATH;
  if (!projectRoot || !path.isAbsolute(projectRoot)) throw new Error("Supply an absolute projectRoot or configure AINVIL_PROJECT_PATH");
  const workspaceRoot = args.workspaceRoot || process.env.AINVIL_WORKSPACE || path.join(projectRoot, ".ainvil");
  if (!path.isAbsolute(workspaceRoot)) throw new Error("workspaceRoot must be absolute");
  const request = name === "ainvil_context" ? { action: "context", parameters: { query: args.query, maxChars: args.maxChars, maxResults: args.maxResults, hops: args.hops } }
    : { action: args.action, parameters: args.parameters || {} };
  if (!automationActions.includes(request.action) || request.action === "meaning-watch") throw new Error("Unsupported bounded tool action");
  const payload = Buffer.from(JSON.stringify(request));
  if (payload.length > maxAutomationRequestBytes) throw new Error("Automation request exceeds 4 MiB.");
  // The path resolver authorizes this special action during module initialization.
  const adoption = request.action === "workspace-adopt";
  if (adoption && payload.length > 8192) throw new Error("Workspace adoption request exceeds 8 KiB.");
  return new Promise((resolve, reject) => {
    const input = adoption ? ["--request", payload.toString("utf8")] : ["--stdin"];
    const child = spawn(process.execPath, [cli, "automation", "--project", projectRoot, "--workspace", workspaceRoot, ...input],
      { windowsHide: true, stdio: [adoption ? "ignore" : "pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "", overflow = false;
    const timer = setTimeout(() => { child.kill(); reject(new Error("AInvil operation timed out; inspect saved state before retrying")); }, 170000);
    child.stdout.on("data", (chunk) => { stdout += chunk; if (stdout.length > 4 * 1024 * 1024) { overflow = true; child.kill(); } });
    child.stderr.on("data", (chunk) => { if (stderr.length < 32768) stderr += chunk; });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("close", (code) => { clearTimeout(timer); if (overflow) reject(new Error("Result exceeded output limit")); else if (code !== 0) reject(new Error(stderr || stdout || `CLI exited ${code}`)); else { try { resolve(JSON.parse(stdout)); } catch { reject(new Error(`Invalid CLI output: ${stdout.slice(0, 1000)}`)); } } });
    if (child.stdin) {
      child.stdin.on("error", error => { if (error.code !== "EPIPE") reject(error); });
      child.stdin.end(payload);
    }
  });
}

export function servePlatform(input = process.stdin, output = process.stdout, privateProfile = null) {
  const tools = privateProfile===null ? platformTools : privateProfile.tools;
  const dispatch = privateProfile===null ? callPlatformTool : privateProfile.call;
  const inFlight=new Map();
  input.once('close',()=>{for(const controller of inFlight.values())controller.abort()});
  let buffer = Buffer.alloc(0);
  async function respond(message, framed) {
    if(message.id===undefined){
      if(message.method==='notifications/cancelled')inFlight.get(message.params?.requestId)?.abort();
      return;
    }
    let lease;
    if(inFlight.has(message.id))return; // live strategy request owns this identifier
    let result, error;
    try {
      if (message.method === "initialize") result = { protocolVersion: message.params?.protocolVersion || "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "ainvil-platform", version } };
      else if (message.method === "ping") result = {};
      else if (message.method === "tools/list") result = { tools };
      else if (message.method === "tools/call") {
        try {
          if(privateProfile===null&&message.params.name===strategyName){
            if(typeof message.id!=='string'&&!Number.isSafeInteger(message.id))throw new Error('InvalidId');
            lease=new AbortController();inFlight.set(message.id,lease);
          }
          const value = lease?await dispatch(message.params.name,message.params.arguments,{signal:lease.signal}):
            await dispatch(message.params.name, message.params.arguments);
          if (message.params.name === "ainvil_automation" && message.params.arguments?.action === "visual-frame") {
            const { pngBase64, ...metadata } = value;
            result = { content: [{ type: "image", mimeType: "image/png", data: pngBase64 }, { type: "text", text: JSON.stringify(metadata) }] };
          } else if (message.params.name === "ainvil_automation" && (value.frameDelivery || value.next?.frameDelivery)) {
            const { pngBase64, ...metadata } = value.frameDelivery || value.next.frameDelivery;
            const payload = value.frameDelivery ? { ...value, frameDelivery: metadata } : { ...value, next: { ...value.next, frameDelivery: metadata } };
            result = { content: [{ type: "image", mimeType: "image/png", data: pngBase64 },
              { type: "text", text: JSON.stringify(payload) }] };
          } else result = { content: [{ type: "text", text: JSON.stringify(value) }] };
        }
        catch (e) { result = { isError: true, content: [{ type: "text", text: e.message }] }; }
      } else error = { code: -32601, message: "Method not found" };
    } catch (e) { error = { code: -32603, message: e.message }; }
    if(lease){inFlight.delete(message.id);if(lease.signal.aborted)return;}
    const json = JSON.stringify({ jsonrpc: "2.0", id: message.id, ...(error ? { error } : { result }) });
    output.write(encoded("mcp-frame", framed ? `Content-Length: ${Buffer.byteLength(json)}\r\n\r\n${json}` : `${json}\n`));
  }
  input.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    if (buffer.length > 8 * 1024 * 1024) { input.destroy(new Error("MCP request exceeds limit")); return; }
    for (;;) {
      let data, framed = false;
      if (/^Content-Length:/i.test(buffer.toString("utf8", 0, Math.min(15, buffer.length)))) {
        const end = buffer.indexOf("\r\n\r\n"); if (end < 0) break;
        const length = Number(/Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, end).toString())?.[1]);
        if (!Number.isInteger(length) || length > 8 * 1024 * 1024) { input.destroy(new Error("Invalid MCP frame")); return; }
        if (buffer.length < end + 4 + length) break;
        data = buffer.subarray(end + 4, end + 4 + length).toString(); buffer = buffer.subarray(end + 4 + length); framed = true;
      } else {
        const end = buffer.indexOf(10); if (end < 0) break;
        data = buffer.subarray(0, end).toString().trim(); buffer = buffer.subarray(end + 1); if (!data) continue;
      }
      try { void respond(JSON.parse(data), framed); } catch { output.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`); }
    }
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--model-led-design")) {
    if (process.argv.length !== 3 || process.argv[2] !== "--model-led-design") throw new Error("Single design profile required");
    const {createDesignProfile} = await import("../core/product-design.mjs");
    servePlatform(process.stdin,process.stdout,createDesignProfile());
  } else servePlatform();
}
