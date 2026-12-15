// M05-A offline experiment. This API is not a CLI, MCP parameter, task flag or
// ambient environment switch. Each call creates fresh scope; requests never share entries.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { open, realpath } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import path from "node:path";
import { executionFingerprint } from "./execution-contract.mjs";
import { localRead } from "./phase1-observation.mjs";

const experiments = new AsyncLocalStorage();
const sum = value => createHash("sha256").update(value).digest("hex");
const fault = code => { throw Object.assign(new Error(code), { code }); };
const requireState = ok => { if (!ok) fault("InvalidContextStorage"); };
const own = (o, k) => !!o && Object.hasOwn(o, k);
const version = "M05-A/context-store/1";
const pointer = "$sameContext";

export function createContextExperiment(mode) {
  if (!["A0","A1","A2","A3"].includes(mode)) fault("UnknownContextVariant");
  const stats = { mode, documentReads:0, documentBytes:0, validationReads:0, validationBytes:0,
    hits:0, handleOpens:0, handleStats:0, validationRealpaths:0, compactWrites:0, slotsSaved:0 };
  return Object.freeze({
    async run(fn) {
      const frame = { mode, stats, requests:new WeakMap(), closed:false };
      try { return await experiments.run(frame, fn); }
      finally { frame.closed = true; frame.requests = new WeakMap(); }
    },
    stats: () => Object.freeze({ ...stats })
  });
}

// Alias only the exact sibling; never use a document path or index provided by
// persisted data to find a target. SKILL guidance and per-role rankings stay distinct.
function projectRequest(q, decoding) {
  let slots = 0;
  const plan = (ctx, p, label) => {
    requireState(ctx && ["required","results","neighbors"].every(k => Array.isArray(ctx[k])) &&
      !own(ctx, pointer) && p && own(p, "context"));
    slots++;
    if (decoding) {
      requireState(p.context?.[pointer] === label && Object.keys(p.context).length === 1);
      // JSON.parse used to create independent copies, not shared mutable state.
      return { ...p, context: structuredClone(ctx) };
    }
    requireState(p.context === ctx || JSON.stringify(p.context) === JSON.stringify(ctx));
    return { ...p, context:{ [pointer]:label } };
  };
  requireState(q && Array.isArray(q.specialistWork) && typeof q.requestId === "string");
  const contextPlan = plan(q.context, q.contextPlan, "request");
  const specialistWork = q.specialistWork.map(w => {
    if (!w.packet) {
      requireState(w.status !== "Ready" && !own(w.contextPlan?.context, pointer));
      return w;
    }
    const { packetHash, ...content } = w.packet;
    requireState(w.profileId === w.packet.profileId && executionFingerprint(content) === packetHash);
    return { ...w, contextPlan: plan(w.packet.context, w.contextPlan, "packet") };
  });
  return { request:{ ...q, contextPlan, specialistWork }, slots };
}

export function encodeContextState(state) {
  const x = experiments.getStore();
  if (!x || x.closed || !["A1","A3"].includes(x.mode) || !state.agentRequest?.contextPlan) return state;
  requireState(state.schemaVersion === "1.0.0" && !own(state, "contextStore"));
  const { request, slots } = projectRequest(state.agentRequest, false);
  const data = { ...state, agentRequest:request };
  requireState(request.expectedRevision === state.revision);
  const digest = sum(JSON.stringify(data));
  x.stats.compactWrites++; x.stats.slotsSaved += slots;
  // Older readers require top-level projectRoot and runId. Never let them
  // consume a half-expanded packet. No unit of evidence is newly attested here.
  return { ...data, projectRoot:null, contextStore:{version,slots,digest,projectRoot:data.projectRoot} };
}

export function decodeContextState(record) {
  if (!own(record,"contextStore")) {
    const q = record?.agentRequest;
    requireState(record?.projectRoot !== null && !own(q?.contextPlan?.context, pointer) &&
      !q?.specialistWork?.some?.(w => own(w.contextPlan?.context,pointer)));
    return record;
  }
  const { contextStore, ...data } = record;
  requireState(contextStore?.version === version && Object.keys(contextStore).length === 4 &&
    data.projectRoot === null && typeof contextStore.projectRoot === "string" && !!contextStore.projectRoot);
  data.projectRoot = contextStore.projectRoot;
  const { slots, digest } = contextStore;
  requireState(data.schemaVersion === "1.0.0" &&
    data.agentRequest?.expectedRevision === data.revision && sum(JSON.stringify(data)) === digest);
  const decoded = projectRequest(data.agentRequest, true);
  requireState(slots === decoded.slots);
  return { ...data, agentRequest:decoded.request };
}

const rights = p => [p.contractVersion, p.permissions];
const contextContract = "1.0.0";
const changed = () => fault("RequiredContextChanged");
const scopeHash = (s, options) => {
  const { c, run, stage, task, sourceVersion, requiredContext, profiles, selected } = s;
  const o = options ?? { ...c, task, sourceVersion, requiredContext };
  const profile = o.specialistProfileId;
  if (profile !== undefined && (!selected.includes(profile) ||
      JSON.stringify(rights(profiles[profile])) !== s.rights)) changed();
  return executionFingerprint({
    projectRoot:o.projectRoot, workspaceRoot:o.workspaceRoot, storePath:o.storePath,
    projectId:o.projectId, workspaceInstanceId:o.workspaceInstanceId, requestId:stage.requestId,
    workId:run.workId, runId:run.runId, stageId:stage.id, revision:run.revision,
    sourceVersion:o.sourceVersion, task:o.task, policy:o.policy ?? run.policy, resolved:run.resolvedPolicy,
    permissions:o.permissions ?? null, operation:"ReadRequiredLocalText", contract:contextContract,
    profiles:selected.map(id => [id,rights(profiles[id])]),
    requiredContext:o.requiredContext, refs:o.requiredRefs ?? o.task.requiredRefs ?? []
  });
};

export function beginRequiredReads(c, run, stage, task, sourceVersion, requiredContext, routing, profiles) {
  const x = experiments.getStore();
  if (!x || x.closed || !["A2","A3"].includes(x.mode) || !c.projectId || !c.workspaceInstanceId ||
      !run.runId || !run.workId || !stage.requestId || !sourceVersion || !routing.selected.length) return;
  const selected = routing.selected.map(r => r.profileId);
  const first = profiles[selected[0]];
  if (!first?.permissions.includes("Read") ||
      !selected.every(id => profiles[id] && JSON.stringify(rights(profiles[id])) === JSON.stringify(rights(first)))) return;
  const s = { c, run, stage, task, sourceVersion, requiredContext, selected, profiles, rights:JSON.stringify(rights(first)),
    entries:new Map(), bytes:0, closed:false, deadline:Infinity, stats:x.stats };
  s.key = scopeHash(s);
  x.requests.set(task, s);
  return async () => {
    x.requests.delete(task); s.closed = true;
    try {
      if (scopeHash(s) !== s.key) changed();
      for (const e of s.entries.values()) if (e.reused) await verify(e,s);
      if (scopeHash(s) !== s.key) changed();
    } finally { s.entries.clear(); }
  };
}

async function opened(file, s) {
  const h = await open(file, "r"); // permission check on every use, including joins
  s.stats.handleOpens++;
  return h;
}
async function identity(h, s) {
  const st = await h.stat({ bigint:true }); s.stats.handleStats++;
  if (!st.isFile() || st.size > 1048576n) changed();
  return [st.dev,st.ino,st.size,st.mode,st.uid,st.gid,st.ctimeNs,st.mtimeNs].join(":");
}
async function body(h, s, e, verify) {
  const bytes = await h.readFile();
  s.stats[verify?"validationReads":"documentReads"]++;
  s.stats[verify?"validationBytes":"documentBytes"] += bytes.length;
  const text = bytes.toString("utf8");
  localRead(e.relative,text);
  if (bytes.length > 1048576 || await identity(h,s) !== e.stamp) changed();
  return Object.freeze({ text, rawHash:sum(bytes), textHash:sum(text) });
}

// The check reads bytes, not just metadata. It is included in body-read totals.
// This does NOT claim a filesystem transaction across independent files.
async function verify(e, s) {
  const remaining = s.deadline-performance.now();
  if (remaining <= 0) fault("RequiredContextRecheckTimeout");
  let timer;
  const reread = async () => {
    const root = await realpath(e.base), file = await realpath(path.resolve(root, e.relative));
    s.stats.validationRealpaths += 2;
    if (root !== e.root || file !== e.file) changed();
    const h = await opened(file,s);
    try {
      const check = await body(h,s,e,true), original = await e.pending;
      if (check.rawHash !== original.rawHash || check.textHash !== original.textHash || check.text !== original.text) changed();
    } finally { await h.close(); }
  };
  try {
    await Promise.race([reread(),new Promise((_,reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error("RequiredContextRecheckTimeout"),
        { code:"RequiredContextRecheckTimeout" })), Math.ceil(remaining));
    })]);
    if (performance.now()>s.deadline) fault("RequiredContextRecheckTimeout");
  } finally { clearTimeout(timer); }
}

export async function readRequiredText(options, entry, base, root, file, relative, sourceSize, deadline, directRead) {
  const x = experiments.getStore(), s = x && !x.closed && x.requests.get(options.task);
  const direct = async () => {
    const text = await directRead();
    if (x && !x.closed) { x.stats.documentReads++; x.stats.documentBytes += sourceSize; }
    localRead(relative,text);
    return text;
  };
  if (!s || s.closed) return direct();
  if (scopeHash(s,options) !== s.key) changed();
  const key = JSON.stringify([entry.ref,entry.sourceVersion ?? null, entry.sourceHash ?? null]);
  const known = s.entries.get(key);
  if (!known && (s.entries.size >= 32 || sourceSize+s.bytes > 4194304)) return direct();
  const h = await opened(file,s);
  try {
    const stamp = await identity(h,s);
    if (s.closed) changed();
    let e = s.entries.get(key);
    if (!e) {
      if (s.entries.size >= 32 || sourceSize+s.bytes > 4194304) return await direct();
      e = { base, root, file, stamp, relative, deadline, reused:false };
      s.bytes += sourceSize;
      s.entries.set(key,e);
      e.pending = body(h,s,e,false);
    } else {
      if (e.file !== file || e.root !== root || e.stamp !== stamp || e.base !== base) changed();
      s.stats.hits++; e.reused = true;
      s.deadline = Math.min(s.deadline, e.deadline, deadline);
    }
    const r = await e.pending;
    if (scopeHash(s,options) !== s.key || sum(r.text) !== r.textHash) changed();
    return r.text;
  } finally { await h.close(); }
}
