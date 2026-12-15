import { note, tick } from "./phase1-observation.mjs";
import { resolveUnityPackageVersion } from "./unity-environment.mjs";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { executionFingerprint } from "./execution-contract.mjs";

const guidance = [
  ["unity-code", /unity c#|scriptableobject|assembly definition|asmdef|monobehaviour|프로젝트 구조/i, "Unity", "implementation", "Separate authored definitions, runtime state and persistence; keep references at the correct assembly boundary. Inspect asmdef and serialized references; require compile and authoring readback."],
  ["unity-physics", /physics|rigidbody|collid(?:er|e)|collision|물리|충돌/i, "Unity", "implementation", "Choose physics ownership and timestep; separate force, displacement and collision detection. Exercise contact, tunneling and low/high frame-rate cases in Play Mode."],
  ["unity-input", /input|inputaction|rebind|입력|키 바인딩/i, "Unity", "implementation", "Inspect active input backend, actions, maps and bindings before editing. Trace delivery, actual consumption and gameplay effect independently, including held-key cleanup."],
  ["game-design", /core loop|game design|design brief|핵심 루프|게임 기획/i, null, "design", "Link intended experience to player verbs and recurring decisions. Map each choice to resources, feedback, reward, progression and the next decision. Ground each edge in a requirement and an observable acceptance case."],
  ["balance", /\bbalance\b|resource economy|dominant strateg|밸런스|지배 전략|자원 경제/i, null, "design", "List supplies, sinks, opportunity costs, and bottlenecks. Fix seeds and compare strategies and loadouts against explicit objectives, with unsuccessful paths retained."],
  ["roguelike", /rogue(?:like|lite)|로그라이[크트]/i, null, "design", "Define run and meta progression scopes separately. Specify seed, reward tradeoffs, loss/restart and replay variation. Check multiple fixed seeds for viable routes, then observe whether players discover meaningful alternatives."],
  ["rpg", /\brpg\b|role.playing|역할수행/i, null, "design", "Tie build choices to distinct encounters, resource tradeoffs and feedback. Define progression curves, late-entry recovery and save compatibility; compare viable builds and avoid mandatory degenerate loops."],
  ["game-feel", /game feel|hit.?stop|impact feedback|게임 필|타격감|히트스톱/i, null, "validation", "Select feedback based on intent. Trace input, consumption, effect and recovery in frames or milliseconds. Compare camera, audio, VFX, animation and UI cues with readable and reduced-motion alternatives. Compile and functional success alone do not grade feel."],
  ["level-design", /level design|level blockout|encounter design|레벨 디자인|동선/i, null, "design", "Build a teach/practice/test sequence with readable landmarks, recovery routes and intentional alternate paths. Use a blockout and log navigation errors before adding decoration."],
  ["ui-ux", /\bui\b|\bux\b|hud|accessibility|접근성|가독성/i, null, "design", "Translate player decisions into visible information and states. Check focus, input modalities, contrast, resolution, safe area and one complete interaction in the player."],
  ["camera", /camera|cinemachine|카메라/i, null, "implementation", "Choose framing and lead for the decisions the player needs to see. Separate follow, limits and effects. Check occlusion, reversals, target loss and motion comfort in representative encounters."],
  ["procedural", /procedural|generation seed|절차적|시드 생성/i, null, "implementation", "Bind seed and generator version. Define invariants, deterministic budgets and fallback; use design-sweep or level-analyze and replay recorded seeds in-engine."],
  ["art-assets", /sprite|art direction|palette|asset production|스프라이트|팔레트|아트 디렉션|에셋 제작/i, null, "content", "Use an approved reference and art direction for palette, silhouette, scale, detail, outline and light. Compare source and derived assets using content-plan and Editor inspection; review cohesion and foreground readability in sealed gameplay frames."],
  ["animation", /animation|animator|sprite sheet|애니메이션/i, null, "content", "Specify timing, anticipation, recovery, events, transitions and sprite frame anchors. Verify slicing and bindings in Unity and compare movement and effect timing against gameplay."],
  ["vfx", /\bvfx\b|visual feedback|시각 효과|시각적 피드백/i, null, "content", "Tie effects to a witnessed event and preserve state readability after the effect expires. Measure onset and duration with selected before, impact and recovery frames. Check overlapping effects and reduced-motion readability."],
  ["audio", /audio design|game audio|adaptive music|sound design|오디오|사운드 디자인/i, null, "content", "Bind cues to state transitions, prioritize critical feedback, budget concurrent voices and verify audibility against representative music and ambience levels."],
  ["shaders", /shader|render pipeline|셰이더|쉐이더/i, null, "implementation", "Identify render pipeline and target feature level before using a shader API. Check material variants, fallback, mobile constraints and rendered screenshots on target."],
  ["performance", /performance|profil(?:e|ing)|frame time|gc alloc|성능|최적화/i, null, "validation", "Measure a representative baseline on target hardware. Separate CPU, GPU, allocations and load time; compare repeated traces under the same scene, settings and sampling window."]
];


// Each method solves an observed or testable production problem. Content is authored for AInvil.
const methods = {
  "unity-input": "Use when delivery, consumption, and effect are separately observable. Begin with a harmless action in an explicitly allowed state. Compare device/event, callback, controlling state and resulting motion or UI. A passing render with counters still at zero calls for a route or focus investigation before a gameplay edit. For the verified Unity 6 Input System 1.20.1 combination, check the virtual device, action-map enablement, and the configured update before interpreting the counter.",
  platformer: "Use when jump eligibility changes across a contact boundary. Define which physics tick owns contact loss, queued intent and eligibility. Record the press, one-time consumption, and upward world displacement. Test either side of the grace window, button release and reacquisition of contact. Preserve a plain grounded jump as the control.",
  "level-design": "Map each intended route to a mandatory need, an optional cost and a readable landmark. Record a blocked or misleading intersection as well as a successful route. For generated geometry, verify reachability from spawn to all progression requirements on the same seeds before comparing path length or pacing.",
  roguelike: "State the role of each viable strategy before collecting results. Freeze the seed, loadout and reset rules, then record return-turn, remaining resources, hazard exposures and failure separately. Keep seed/loadout pairs where a route is unavailable. A shortest winning path does not measure how often a player would find it.",
  procedural: "Record the generator version and replay the same seed in two fresh sessions. Compare chart and hazard identity before any action. Use a connectivity check for static obstacles and a bounded state search for turn-dependent hazards. Record disconnected seeds and budget-exhausted searches separately.",
  balance: "Define where each strategy should have an advantage. Compare cost and outcome on the same seed, loadout and starting resources. Report conditional advantages and test strict dominance only across matched alternatives and declared cost/risk metrics. Prepare a targeted candidate and a control path that must retain its result.",
  "ui-ux": "Bind each HUD element to a choice that can still be changed. Capture the state before the decision, verify safe margins at the target resolution, and inspect the change after the action. Retain the same game state and route in the comparison so a rule change cannot masquerade as better communication.",
  "art-assets": "Describe the role and the decision the player must take. Measure recognition at the actual on-screen size and review against nearby safe elements. Save import measurements separately from state-matched screenshots. Verify that a visual substitution preserves collision and trigger ownership.",
  audio: "Map one audible cue to an actionable gameplay state and define when the cue should be suppressed. Compare representative overlapping events on the target device and check that equivalent visual information is available. Record separate timing and audibility observations.",
  performance: "Record repeatable scene load, build target, capture cost and gameplay operation before proposing a change. Compare representative warmed runs and a cold startup separately. Attribute process, frame, and allocation effects to distinct probes.",
  "system-transitions": "Represent each transition with a trigger, guard, resource deltas, invariants and an observable witness. For conflicting actions keep a pair of alternatives plus a seeded boundary case that would tell their outcomes apart.",
  "feedback-observation": "Record when the player acts, when the system responds, and when the confirmation becomes visible. Compare the shortest meaningful feedback with an unchanged route and make unreadable, delayed, and missing feedback separate outcomes.",
  "diagnostic-probe": "Write at least two competing explanations for the failed expectation. Select a low-risk action with different predicted results under each explanation, record a canary for the input route, and keep a third outcome for insufficient observation."
};
const specialistMethod = {
  "game-systems": "system-transitions", "game-feel": "feedback-observation", "qa-root-cause": "diagnostic-probe"
};
const guidanceVersion = "ainvil-authored-v1";

const strategies = [
  { id: "rule-edge-witness", problem: "input-effect", stage: "validation", group: "input-control",
    requires: ["normal-input", "effect-observation", "observable-rule-guard"], excludes: ["screen-only"], cost: 2,
    symptoms: ["Control intermittently has no visible effect"],
    strategy: "Bracket the rule guard with one otherwise equivalent legal action and one denied action. Record both input receipt and state deltas.",
    alternative: "When the guard is inaccessible, verify a visible legal canary and retain the cause as unresolved.",
    sideEffect: "Patching input before checking the guard can remove legitimate denial.",
    verification: "A legal action changes the effect and resource; a consumed but blocked action preserves both.",
    reliability: "Conditional", basis: "Owned state transitions and observed input effects." },
  { id: "visible-control-witness", problem: "input-effect", stage: "validation", group: "input-control",
    requires: ["normal-input"], excludes: [], cost: 1,
    symptoms: ["No effect is visible after input"],
    strategy: "Use a visible legal action at low risk and compare selected frames before and after it.",
    alternative: "When input and rule witnesses are available, test the guard boundary.",
    sideEffect: "Identical frames can conceal accepted input, timing, or small movement.",
    verification: "Identify an attributable change on-screen and preserve ambiguity if it is absent.",
    reliability: "Conditional", basis: "A bounded observation cannot establish hidden state." },
  { id: "same-seed-strategy-sweep", problem: "strategy-balance", stage: "design", group: "balance-analysis",
    requires: ["seeded-rules", "rule-adapter"], excludes: ["unknown-seed"], cost: 2,
    symptoms: ["One playstyle appears consistently better"],
    strategy: "Run the live rules on matched seeds. Compare completion, time, damage and resource costs. Retain capped and failed trials.",
    alternative: "If real transitions are unavailable, gather a paired runtime trace before tuning.",
    sideEffect: "Scripted policies can hide viable human routes or overstate a dominant build.",
    verification: "Check a shared input prefix against runtime, then compare held-out seeds.",
    reliability: "Conditional", basis: "Paired model comparison under explicit objectives." },
  { id: "decision-window-signal", problem: "visual-feedback", stage: "content", group: "feedback",
    requires: ["frame-capture", "state-witness"], excludes: [], cost: 2,
    symptoms: ["The player is unsure why an attempted action failed"],
    strategy: "Bind the cue to a witnessed outcome at the locus of attention. Keep the persistent HUD and the short in-field cue consistent.",
    alternative: "Test a persistent local cue if the decision window is too short for a transient effect.",
    sideEffect: "A new cue may occlude an enemy telegraph at small resolutions.",
    verification: "Capture the same gameplay state at equal resolution and compare cue timing, footprint and underlying rules.",
    reliability: "Conditional", basis: "A visual cue is only useful while the player can act on the information." },
  { id: "transition-ownership", problem: "state-transition", stage: "implementation", group: "rules",
    requires: ["rule-adapter"], excludes: [], cost: 2,
    symptoms: ["Two transitions compete for the same resource or may run twice"],
    strategy: "Give one transition ownership of guard checks and resource deltas. Define the order for simultaneous triggers before adding a listener.",
    alternative: "For independent effects use a bounded event queue with an explicit order and idempotent consumers.",
    sideEffect: "Moving a deferred effect into the rules step can change its ordering relative to interruption.",
    verification: "Replay both trigger orders, duplicate events and restart during the transition.",
    reliability: "Conditional", basis: "Single-owner state mutations and reproducible boundary inputs." },
  { id: "encounter-response-window", problem: "combat-ai", stage: "design", group: "encounter",
    requires: ["state-witness", "frame-capture"], excludes: [], cost: 3,
    symptoms: ["A telegraphed enemy hit is unpredictable or seems unavoidable"],
    strategy: "Capture the first visible warning, the last moment a normal dodge can succeed, and the hit check. Account for overlapping threats.",
    alternative: "Compare lowering enemy overlap with widening a single tell before changing damage or health.",
    sideEffect: "A very long tell can make a dangerous enemy harmless when alone.",
    verification: "Test an early dodge, the last viable dodge, and a late dodge under isolated and overlapping attacks.",
    reliability: "Conditional", basis: "Timing margins must come from the target rules and rendered warning." },
  { id: "budget-progress-branches", problem: "resource-economy", stage: "design", group: "economy",
    requires: ["rule-adapter"], excludes: [], cost: 3,
    symptoms: ["One reward path is always cheaper or a player can get stuck without a needed resource"],
    strategy: "Track supply and spend by phase, and retain a failed path as well as a best path. Test near-empty, overflow and recovery starts.",
    alternative: "Introduce a weaker fallback route with a time or opportunity cost before increasing all rewards.",
    sideEffect: "Unlimited fallback income can undo the intended opportunity cost.",
    verification: "Find reachable sink states, compare high/low reward routes and check whether the resource can be farmed indefinitely.",
    reliability: "Conditional", basis: "State-dependent supply and expenditure bound meaningful choice." },
  { id: "generation-progression-check", problem: "procedural-progression", stage: "design", group: "generation",
    requires: ["seeded-rules", "rule-adapter"], excludes: ["unknown-seed"], cost: 3,
    symptoms: ["Some seeds conceal or block required progression"],
    strategy: "Review static connectivity, then test reachability with keys, spend and time as state. Separate failures from search limits.",
    alternative: "Use a deliberate rescue pattern only for seeds that fail an invariant after generation.",
    sideEffect: "Rejecting seeds on a loose proxy can collapse variation without guaranteeing reachability.",
    verification: "Replay held-out seeds, verify the rescue case, and inspect one representative route on screen.",
    reliability: "Conditional", basis: "Geometry alone cannot prove state-dependent reachability." },
  { id: "visual-hierarchy-frame", problem: "visual-hierarchy", stage: "content", group: "readability",
    requires: ["frame-capture"], excludes: [], cost: 2,
    symptoms: ["A hazard, pickup, or animation is confused with the background"],
    strategy: "Change one cue first. Compare silhouette, motion onset or local contrast at the target viewport against nearby competing elements.",
    alternative: "Reduce competition from the background rather than adding brightness to each foreground cue.",
    sideEffect: "A brighter signal can mask a more urgent callout when effects overlap.",
    verification: "Review idle, crowded, denial and transition frames. Check small-window clipping and preserved gameplay geometry.",
    reliability: "Conditional", basis: "Meaning is conveyed by the scene context and action timing." },
  { id: "cue-shape-controls", problem: "visual-hierarchy", stage: "content", group: "readability",
    requires: ["frame-capture", "matched-outcomes"], excludes: [], cost: 3,
    symptoms: ["A similarly coloured decoration is being mistaken for a gameplay cue"],
    strategy: "Compare the cue in idle, motion and crowded frames with its palette unchanged; include a frame with a same-colour distractor and no cue.",
    alternative: "Change shape or occupied space before raising brightness if the distractor still stands out.",
    sideEffect: "A wider silhouette can be clipped or cover the next important cue.",
    verification: "Use content-role-measure shapeComparison to locate differences; review the actual frames and verify unchanged game rules.",
    reliability: "Conditional", basis: "A palette mask alone cannot identify a game object." },
  { id: "terminal-factor-pairs", problem: "mechanism-bottleneck", stage: "design", group: "mechanism-diagnosis",
    requires: ["matched-outcomes"], excludes: ["screen-only"], cost: 2, preference: 1,
    symptoms: ["The player meets an intermediate objective yet cannot complete the run"],
    strategy: "Hold seed, route access and terminal acceptance fixed. Change one condition at a time within each stratum, retaining failures and capped cases.",
    alternative: "When effects depend on another rule, test the corresponding prerequisites or resource exchange before proposing global reward tuning.",
    sideEffect: "Increasing time or capacity everywhere can remove pressure from routes that already work.",
    verification: "Compare matched rescues and regressions with design-mechanism-review factorEvidence; verify the same tests on held-out scenarios.",
    reliability: "Conditional", basis: "Paired terminal outcomes identify local contrasts. Verify the assumed interventions and scenario identity." },
  { id: "mechanic-witness-first", problem: "mechanism-bottleneck", stage: "design", group: "mechanism-diagnosis",
    requires: ["rule-adapter"], excludes: ["screen-only"], cost: 1,
    symptoms: ["A suspected blocker has no controlled comparison"],
    strategy: "Read the transition of one failed route. Log the first rejected condition, resource left, safe exit eligibility and the final terminal outcome.",
    alternative: "If transitions are ambiguous, create a minimal rule model that records each cause independently.",
    sideEffect: "A single shortest successful path can conceal other constraints.",
    verification: "Freeze a matched failure and success before sweeping candidates.",
    reliability: "Conditional", basis: "The control establishes what needs to vary in subsequent paired comparisons." },
  { id: "feedback-cue-lanes", problem: "feedback-timing", stage: "validation", group: "feedback",
    requires: ["timing-samples"], excludes: ["screen-only"], cost: 2, preference: 1,
    symptoms: ["Input works but audiovisual confirmation or recovery feels displaced"],
    strategy: "Bind input, consumption, application and recovery to one attempt clock. Anchor animation, VFX, audio, camera and UI to the transition where each cue belongs.",
    alternative: "If confirmation competes with a more urgent signal, remove or delay the less important cue before shortening the action.",
    sideEffect: "Earlier cues can imply acceptance while an action is queued or rejected.",
    verification: "Compare paired timelines via content-role-compare feedbackTiming; test normal, queued, rejected and interrupted actions, then review with players.",
    reliability: "Conditional", basis: "Clocked event order measures synchrony. Human perception needs separate observation." },
  { id: "feedback-visual-window", problem: "feedback-timing", stage: "validation", group: "feedback",
    requires: ["frame-capture"], excludes: [], cost: 1,
    symptoms: ["The visual result is easy to miss"],
    strategy: "Capture the decision, the first visible confirmation and the next moment when the player can act. Keep missing intermediates unknown.",
    alternative: "Give persistent state feedback a stable place if a transient cue expires before it can inform action.",
    sideEffect: "Persistent cues can compete with scanning and target selection.",
    verification: "Compare both a normal-resolution frame and a crowded or small-viewport frame. Keep audio and internal timing unmeasured.",
    reliability: "Conditional", basis: "Frame sampling has limited timing resolution and does not establish an internal transition." },
  { id: "frame-cost-discrimination", problem: "frame-performance", stage: "validation", group: "performance",
    requires: ["repeatable-scene", "timing-samples"], excludes: [], cost: 3,
    symptoms: ["A recurring update or encounter causes inconsistent frame times"],
    strategy: "Compare warmed uncapped samples with a matching scene and separate simulation, rendering and allocations. Repeat with capture disabled.",
    alternative: "Begin with a lower-cost duration witness when a profiler itself changes the frame budget.",
    sideEffect: "An average can hide a repeating stutter or regress cold-load performance.",
    verification: "Inspect percentile and worst periodic intervals, then rerun the same scene after the targeted change.",
    reliability: "Conditional", basis: "Attribution requires matched workload and sampling conditions." }
];

function matchStrategies(task) {
  if (!task.problemType) return { selected: [], omitted: [] };
  const capabilities = Array.isArray(task.observedCapabilities) ? task.observedCapabilities : [];
  const excluded = task.observationMode === "ScreenOnly" ? ["screen-only"] : [];
  const seen = new Set();
  const selected = [], omitted = [];
  const comparison = task.strategyComparison === true;
  const pool = strategies.filter(rule => rule.problem === task.problemType)
    .sort((a, b) => (b.preference ?? 0) - (a.preference ?? 0) || b.requires.length - a.requires.length || a.cost - b.cost);
  for (const rule of pool) {
    const ref = "guidance:" + rule.id;
    const missing = rule.requires.filter(tag => !capabilities.includes(tag));
    let reason;
    if (rule.excludes.some(tag => excluded.includes(tag) || capabilities.includes(tag))) reason = "Excluded by the declared observation boundary.";
    else if (missing.length) reason = "Confirm applicability: " + missing.join(", ");
    else if (Number.isFinite(task.maxVerificationCost) && rule.cost > task.maxVerificationCost) reason = "Verification cost exceeds the task budget.";
    else if (seen.has(rule.group) && !comparison) reason = "An applicable strategy in the same group uses more specific evidence.";
    if (reason) omitted.push({ ref, reason });
    else {
      const alternative = seen.has(rule.group);
      seen.add(rule.group);
      selected.push(guidanceEntry(rule.id, JSON.stringify(rule), alternative
        ? "Comparable alternative with different cost and witness requirements."
        : "Current problem and required witnesses match the method.", rule.stage, alternative ? 29 : 34, rule.basis));
    }
  }
  if (!pool.length) omitted.push({ ref: "guidance:structured", reason: "No authored strategy for this problem. Confirm the observed behavior and available witnesses." });
  return { selected, omitted };
}

function guidanceEntry(id, content, reason, stage, score, method) {
  const body = [content, method].filter(Boolean).join("\n\n");
  return { ref: "guidance:" + id, content: body, sourceHash: executionFingerprint(body),
    ...(method ? { sourceVersion: guidanceVersion, sourceKind: "AInvilAuthored" } : {}),
    kind: "ProductionGuidance", reason, stage, score };
}

async function confirmedInputSystem(projectRoot, engine) {
  if (engine.engine !== "Unity" || !engine.version?.startsWith("6000.")) return false;
  try {
    const lock = JSON.parse(await readFile(path.join(projectRoot, "Packages/packages-lock.json"), "utf8"));
    return await resolveUnityPackageVersion(projectRoot, "com.unity.inputsystem", lock.dependencies?.["com.unity.inputsystem"]) === "1.20.1";
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes(error.code) || error instanceof SyntaxError) return false;
    throw error;
  }
}

export async function detectProductionEngine(projectRoot) {
  if (!projectRoot) return { engine: "Unknown", version: null };
  const read = async (name) => {
    try { return await readFile(path.join(projectRoot, name), "utf8"); }
    catch (error) { if (!["ENOENT", "ENOTDIR", "EISDIR"].includes(error.code)) throw error; return null; }
  };
  const [unity, godot, entries] = await Promise.all([
    read("ProjectSettings/ProjectVersion.txt"), read("project.godot"), readdir(projectRoot, { withFileTypes: true })
      .catch((error) => { if (!["ENOENT", "ENOTDIR"].includes(error.code)) throw error; return []; })
  ]);
  const unreal = entries.filter((entry) => entry.isFile() && entry.name.endsWith(".uproject"));
  if (Number(unity !== null) + Number(godot !== null) + Number(unreal.length > 0) > 1 || unreal.length > 1)
    return { engine: "Ambiguous", version: null };
  if (unity !== null) return { engine: "Unity", version: /^m_EditorVersion:\s*([^\s]+)/m.exec(unity)?.[1] || null, ref: "ProjectSettings/ProjectVersion.txt" };
  if (godot !== null) return { engine: "Godot", version: /^config\/features\s*=\s*PackedStringArray\(\s*"([\d.]+)"/m.exec(godot)?.[1] || null, ref: "project.godot" };
  if (unreal.length) {
    const descriptor = await read(unreal[0].name);
    return { engine: "Unreal", version: /"EngineAssociation"\s*:\s*"(\d+(?:\.\d+)+)"/.exec(descriptor)?.[1] || null, ref: unreal[0].name };
  }
  return { engine: "Unknown", version: null };
}

export async function selectProductionGuidance({ projectRoot, task = {}, query = "", specialistProfileId = null } = {}) {
  const observation = tick();
  const engine = await detectProductionEngine(projectRoot);
  const terms = [query, task.objective, task.genre, task.discipline, task.system].filter((value) => typeof value === "string").join(" ");
  const selected = [], omitted = [];
  const useMethods = task.productionGuidanceVariant !== "baseline";
  for (const [id, matcher, requiredEngine, stage, content] of guidance) {
    const match = matcher.exec(terms);
    if (!match) continue;
    const ref = `guidance:${id}`;
    const major = /^(\d+)\./.exec(engine.version || "")?.[1];
    if (requiredEngine && (engine.engine !== requiredEngine ||
      !(major === "6000" || (Number(major) >= 2021 && Number(major) <= 2023)))) {
      omitted.push({ ref, reason: `Requires Unity 2021–2023 or 6; found ${engine.engine} ${engine.version || "unverified version"}` });
    } else {
      const reason = "Matched " + JSON.stringify(match[0]) + " for " + stage;
      const score = task.productionStage === stage ? 24 : 18;
      const compatible = id !== "unity-input" || await confirmedInputSystem(projectRoot, engine);
      const method = useMethods && compatible ? methods[id] : undefined;
      selected.push(guidanceEntry(id, content, reason, stage, score, method));
      if (id === "unity-input" && useMethods && !compatible)
        omitted.push({ ref: "guidance:unity-input:device-method", reason: "Confirm Unity 6 and Input System 1.20.1 before using device-specific checks." });
    }
  }

  if (useMethods && /\bplatformer\b|플랫포머/i.test(terms)) {
    const stage = task.productionStage === "design" ? "design" : "implementation";
    selected.push(guidanceEntry("platformer", "", "Contact and input timing need a boundary witness", stage, 26, methods.platformer));
  }
  const roleMethod = Object.hasOwn(specialistMethod, specialistProfileId) ? specialistMethod[specialistProfileId] : null;
  if (useMethods && roleMethod)
    selected.push(guidanceEntry(roleMethod, "", "Evidence required by the selected AInvil specialist", task.productionStage || "design", 30, methods[roleMethod]));
  if (useMethods) {
    const inferred = task.strategyComparison === true && !task.problemType ? [
      ["mechanism-bottleneck", /(?:terminal condition|safe return|failed to complete|안전 귀환|종료 조건)/i],
      ["feedback-timing", /(?:feedback timing|cue timing|out of sync|피드백 타이밍|연출 타이밍)/i],
      ["visual-hierarchy", /(?:visual hierarchy|similar colour|similar color|시각적 위계|비슷한 색)/i]
    ].filter(([, pattern]) => pattern.test(terms)).map(([problem]) => problem) : [];
    const problemType = task.problemType || (inferred.length === 1 ? inferred[0] : null);
    const structured = matchStrategies({ ...task, problemType });
    selected.push(...structured.selected);
    omitted.push(...structured.omitted);
    if (inferred.length > 1) omitted.push({ ref: "guidance:problem-type", reason: "Several production problems match. Declare the problem to avoid mixing evidence tracks." });
  }

  note("guidance", () => ({ selected: selected.length, omitted: omitted.length,
    loadedBytes: selected.reduce((sum, entry) => sum + Buffer.byteLength(entry.content), 0) }), observation);
  return { engine, selected, omitted, authority: "Advisory. Confirmed design and current engine/source contracts take precedence.",
    scopeFingerprint: executionFingerprint({ engine, terms, specialistProfileId, stage: task.productionStage || null, useMethods,
      guidance: selected.map(({ ref, sourceHash }) => ({ ref, sourceHash })) }) };
}
