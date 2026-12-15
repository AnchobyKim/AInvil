// Phase 1 opt-in observation. Never imported from user/workspace data.
// No ambient env switch, file writes, model dispatch, policy or publication rights.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";

const active = new AsyncLocalStorage();
const NA = "NotMeasured";
const stages = new Set([
  "context", "search", "guidance", "routing", "specialist", "shared",
  "host-prepared", "automation", "dispatch", "review-request", "review-result",
  "pause", "resume", "cancel", "retry", "host-interrupted", "error",
  "skill-read", "reference-read", "required-json", "budget-json", "final-json",
  "review-json", "state-json", "cli-call", "cli-json", "mcp-call", "mcp-frame"
]);
const statuses = new Set([
  "Ready", "MissingCriticalContext", "NeedsContextSplit", "NeedsTaskSplit",
  "AwaitingReview", "ReviewSubmitted", "FindingsSubmitted",
  "Findings", "NoFindings", "Inconclusive", "Reported", "Failed"
]);
const counts = new Set([
  "bytes", "units", "characters", "required", "selected", "omitted", "missing",
  "candidates", "loadedBytes", "profiles", "ready", "duplicatedSlots",
  "duplicateFragments", "duplicateFragmentBytes", "duplicateBundles", "reviewRequired"
]);
const knownRoles = new Set(["game-systems", "game-feel", "qa-root-cause"]);
const role = (id) => knownRoles.has(id) ? id : "Other";
const bounded = (n) => Number.isSafeInteger(n) && n >= 0 ? n : NA;
const clock = (s) => {
  try {
    const t = s.clock();
    if (t instanceof Promise) { t.catch(() => {}); return null; }
    return Number.isFinite(t) && t >= 0 ? t : null;
  } catch { return null; }
};

// The public sink never executes inside a policy path. A bounded private journal
// contains only immutable schema fields. No extra serialization of caller objects.
function append(s, kind, metrics, start) {
  if (!stages.has(kind)) return;
  if (s.events.length >= s.limit) { s.dropped++; return; }
  const row = Object.create(null);
  row.kind = kind;
  if (start !== undefined) {
    const end = clock(s);
    row.ms = Number.isFinite(start) && end !== null && end >= start ? end - start : NA;
  }
  for (const [k, value] of Object.entries(metrics)) {
    if (counts.has(k)) row[k] = bounded(value);
    else if (k === "role") row.role = role(value);
    else if (k === "status") row.status = statuses.has(value) ? value : "Unknown";
  }
  s.events.push(Object.freeze(row));
}

// The supplied collector is optional; only explicit run() enables observation.
// Each trace should cover one run. Close after awaiting the work, then flush a
// copy out-of-band. No timeouts, retry, stream interception, or global hooks.
export function createTrace({ limit = 4096, clock: timer = () => performance.now() } = {}) {
  const s = { events: [], dropped: 0, failed: 0, closed: false, clock: timer,
    limit: Number.isSafeInteger(limit) && limit >= 0 && limit <= 10000 ? limit : 4096,
    fragments: new Set(), bundles: new Set() };
  return Object.freeze({
    run(work) { return active.run(s, work); },
    close() {
      s.closed = true;
      s.fragments.clear();
      s.bundles.clear();
      return Object.freeze({ schema: "M03.1", events: Object.freeze([...s.events]),
        dropped: s.dropped, observerErrors: s.failed,
        hostSkillReads: NA, hostWireBytes: NA, modelInputTokens: NA, modelOutputTokens: NA });
    },
    async flush(write) {
      if (!s.closed || typeof write !== "function") return false;
      try { await write(this.close()); return true; } catch { return false; }
    }
  });
}

export function tick() {
  try {
    const s = active.getStore();
    return s && !s.closed ? clock(s) : null;
  } catch { return null; }
}

export function note(kind, metrics = {}, start) {
  const s = active.getStore();
  if (!s || s.closed) return;
  try {
    if (s.events.length >= s.limit) { s.dropped++; return; }
    append(s, kind, typeof metrics === "function" ? metrics() : metrics, start);
  } catch { s.failed++; }
}

// Count code points, JS UTF-16 units and UTF-8 bytes of successful local
// required-file reads. No host-internal skill load is inferred from routing.
export function localRead(relative, text) {
  const s = active.getStore();
  if (!s || s.closed) return;
  try {
    let characters = 0;
    for (const _ of text) characters++;
    append(s, /(?:^|[\\/])SKILL\.md$/i.test(relative) ? "skill-read" : "reference-read",
      { characters, units: text.length, bytes: Buffer.byteLength(text, "utf8") });
  } catch { s.failed++; }
}

function seen(set, text) {
  const key = createHash("sha256").update(text, "utf16le").digest("hex");
  if (set.has(key)) return true;
  if (set.size >= 10000) return null;
  set.add(key);
  return false;
}

function finalContext(s, serialized, metrics) {
  // Read only the string the planner ALREADY made. Never touch live getters,
  // ref IDs, source hashes, or toJSON methods again. Digests stay in memory.
  const bundle = seen(s.bundles, serialized);
  metrics.duplicateBundles = bundle === null ? NA : Number(bundle);
  const data = JSON.parse(serialized);
  let count = 0, bytes = 0;
  for (const { content } of [...data.required, ...data.results]) {
    if (typeof content !== "string") continue;
    const repeat = seen(s.fragments, content);
    if (repeat === null) { count = bytes = NA; break; }
    if (repeat) { count++; bytes += Buffer.byteLength(content, "utf8"); }
  }
  metrics.duplicateFragments = count;
  metrics.duplicateFragmentBytes = bytes;
}

// Pass through exactly the same value, including byte order and newlines.
// 'mcp-frame' and 'cli-json' are assembled output, NOT a host receipt.
export function encoded(kind, serialized) {
  const s = active.getStore();
  if (!s || s.closed) return serialized;
  try {
    if (s.events.length >= s.limit) { s.dropped++; return serialized; }
    if (!stages.has(kind) || typeof serialized !== "string") return serialized;
    const metrics = { bytes: Buffer.byteLength(serialized, "utf8"), units: serialized.length };
    if (kind === "final-json") finalContext(s, serialized, metrics);
    append(s, kind, metrics);
  } catch { s.failed++; }
  return serialized;
}
