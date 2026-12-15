// REQ-UI-DATA-001/003/005/006: pure authoring, diagnostics and bounded changes. No model or image calls.
import { uiContentHash, resolveUiDesign } from "./ui-design-system.mjs";

const object = v => v !== null && typeof v === "object" && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const states = ["normal", "hover", "pressed", "focused", "selected", "disabled"];
const roles = ["none", "primaryAction", "secondaryAction", "resource", "itemSlot", "detail", "navigation", "help"];
const contentRoles = ["none", "actionLabel", "value", "explanation", "consequence", "optionalHelp"];
const controlTypes=["Panel","Image","Text","Button","Toggle","Slider","InputField","Dropdown","ScrollView"];
const forbidden = new Set(["__proto__", "prototype", "constructor"]);
function plain(v) {
  if (!v || typeof v !== "object") return;
  for (const [k, x] of Object.entries(v)) { if (forbidden.has(k)) throw new Error("Unsafe UI field"); plain(x); }
}
function keys(v, allowed, label) {
  if (!object(v) || Object.keys(v).some(k => !allowed.includes(k))) throw new Error(`Unsupported ${label} fields`);
}
const items = layout => layout.screens.flatMap(s => s.elements.map(e => ({ ...e, screenId: s.id })));
export function uiAuthoringHash(bundle) {
  return uiContentHash(Object.fromEntries(["layout", "designSystem", "sidecar", "ux", "profile"].filter(k => bundle[k] !== undefined).map(k => [k, bundle[k]])));
}
export function createUiUx(documentId) { return { schemaVersion: "1.0.0", documentId, elements: {} }; }

export function validateUiAuthoring(bundle) {
  plain(bundle);
  const { layout, ux, profile } = bundle;
  if (!["1.0.0", "1.1.0"].includes(layout?.schemaVersion) || typeof layout.documentId !== "string" || !layout.documentId || !Array.isArray(layout.screens) || !layout.screens.length) throw new Error("Supported UI layout required");
  if (!Number.isInteger(layout.target?.width) || !Number.isInteger(layout.target?.height) || layout.target.width < 320 || layout.target.height < 240 || layout.target.width>8192 || layout.target.height>8192) throw new Error("Invalid UI target");
  const ids = new Set(), screenIds = new Set();
  for (const screen of layout.screens) {
    if (!screen.id || screenIds.has(screen.id) || !Array.isArray(screen.elements)) throw new Error("Unique UI screens required"); screenIds.add(screen.id);
    const local = new Map(screen.elements.map(e => [e.id, e]));
    for (const e of screen.elements) {
      if (typeof e.id !== "string" || !e.id || ids.has(e.id) || !e.rect || !["x", "y", "width", "height"].every(k => Number.isFinite(e.rect[k])) || e.rect.width < 8 || e.rect.height < 8) throw new Error("Invalid UI element identity/rectangle");
      if(!controlTypes.includes(e.type)||["visible","interactable"].some(k=>e[k]!==undefined&&typeof e[k]!=="boolean"))throw new Error("Invalid UI control or state");
      if(e.style?.fontSize!==undefined&&(!Number.isFinite(e.style.fontSize)||e.style.fontSize<6||e.style.fontSize>240)||e.style?.opacity!==undefined&&(!Number.isFinite(e.style.opacity)||e.style.opacity<0||e.style.opacity>1))throw new Error("Invalid UI style range");
      for(const k of ["backgroundColor","textColor"])if(e.style?.[k]!==undefined&&!/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(e.style[k]))throw new Error("Invalid UI style color");
      ids.add(e.id);
      const seen = new Set([e.id]); let parent = e.parentId;
      while (parent) { if (!local.has(parent) || seen.has(parent)) throw new Error("Missing or cyclic UI parent"); seen.add(parent); parent = local.get(parent).parentId; }
    }
  }
  for(const e of items(layout))if(e.interaction){
    const action=e.interaction.action||"None";
    if(!["None","Navigate","ToggleVisibility","SetVisible","SetHidden","SetText","SetValue","SetInteractable"].includes(action))throw new Error("Unsupported UI action");
    if(action==="Navigate"&&!screenIds.has(e.interaction.targetScreenId))throw new Error("Missing navigation screen");
    if(!["None","Navigate"].includes(action)&&!ids.has(e.interaction.targetElementId))throw new Error("Missing UI action target");
  }
  if (Boolean(bundle.designSystem) !== Boolean(bundle.sidecar)) throw new Error("Design system and sidecar must be supplied together");
  if (bundle.designSystem) resolveUiDesign(bundle);
  if (ux !== undefined) {
    keys(ux, ["schemaVersion", "documentId", "elements"], "UX sidecar");
    if (ux.schemaVersion !== "1.0.0" || ux.documentId !== layout.documentId || !object(ux.elements)) throw new Error("UX document/version mismatch");
    for (const [id, e] of Object.entries(ux.elements)) {
      if (!ids.has(id)) throw new Error(`Missing UX target: ${id}`);
      keys(e, ["role", "group", "actionRef", "patternRef", "contentRole", "requiredStates", "expectedFeedback", "allowedOverlap", "optionalHelpRef", "exceptionReason"], "UX element");
      if (e.role !== undefined && !roles.includes(e.role) || e.contentRole !== undefined && !contentRoles.includes(e.contentRole)) throw new Error("Invalid UX role");
      for (const field of ["group", "actionRef", "patternRef", "expectedFeedback", "optionalHelpRef", "exceptionReason"]) if (e[field] !== undefined && typeof e[field] !== "string") throw new Error(`Invalid UX ${field}`);
      if (e.requiredStates !== undefined && (!Array.isArray(e.requiredStates) || e.requiredStates.some(s => !states.includes(s)) || new Set(e.requiredStates).size !== e.requiredStates.length)) throw new Error("Invalid required UI states");
      if (e.allowedOverlap !== undefined && (!Array.isArray(e.allowedOverlap) || e.allowedOverlap.some(x => !ids.has(x)))) throw new Error("Invalid allowed overlap target");
    }
  }
  if (profile !== undefined) {
    keys(profile, ["schemaVersion", "direction", "genre", "input", "minFontSize", "maxExplanationLength", "spacingStep", "references"], "design profile");
    if (profile.schemaVersion !== "1.0.0") throw new Error("Invalid profile version");
    if (profile.direction) { keys(profile.direction, ["ref", "revision", "status"], "direction"); if (!["Confirmed", "Proposed"].includes(profile.direction.status) || !profile.direction.ref || !profile.direction.revision) throw new Error("Direction needs ref, revision and status"); }
    for (const k of ["minFontSize", "maxExplanationLength", "spacingStep"]) if (profile[k] !== undefined && (!Number.isFinite(profile[k]) || profile[k] <= 0)) throw new Error(`Invalid profile ${k}`);
    if (profile.input !== undefined && (!Array.isArray(profile.input) || profile.input.some(i => !["pointer", "keyboard", "gamepad", "touch"].includes(i)))) throw new Error("Invalid input profile");
    if(profile.genre!==undefined&&typeof profile.genre!=="string")throw new Error("Invalid profile genre");
    if (profile.references !== undefined && (!Array.isArray(profile.references) || profile.references.some(r => !object(r) || typeof r.game !== "string" || !r.game || typeof r.reason !== "string" || !r.reason || !/^https?:\/\//.test(r.url || "")))) throw new Error("References need game, URL and adaptation reason");
  }
  return true;
}

export function resolveUiAuthoring(bundle) { validateUiAuthoring(bundle); return bundle.designSystem ? resolveUiDesign(bundle).resolvedLayout : structuredClone(bundle.layout); }
const outside = (r, p, t = 0.5) => r.x < p.x - t || r.y < p.y - t || r.x + r.width > p.x + p.width + t || r.y + r.height > p.y + p.height + t;
const intersects = (a, b) => Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x) > 0.5 && Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y) > 0.5;

export function diagnoseUi(bundle, observation = null) {
  const layout = resolveUiAuthoring(bundle), sourceHash = uiAuthoringHash(bundle), entries = items(layout), map = new Map(entries.map(e => [e.id, e])), findings = [];
  const add = (ruleId, severity, elementIds, message, evidenceKind = "StaticAnalysis", details = {}) => findings.push({ id: uiContentHash({ruleId,elementIds,sourceHash}).slice(0,24), ruleId, ruleVersion:"1.0.0", severity, elementIds, message, evidenceKind, ...details });
  const known = bundle.ux?.elements || {};
  if (!bundle.profile?.direction || bundle.profile.direction.status !== "Confirmed") add("direction-unconfirmed", "Review", [], "Select and record the project's confirmed visual direction.");
  if (!bundle.profile?.references?.length) add("references-missing", "Review", [], "Record comparable games and adaptation reasons.");
  if (!bundle.ux) add("ux-unclassified", "Review", [], "Classify action, content and feedback roles before assessing clarity.");
  const position = (e, seen = new Set()) => {
    if (seen.has(e.id)) return null; seen.add(e.id);
    if (e.responsive?.anchorPreset && e.responsive.anchorPreset !== "TopLeft" || e.rect.anchorMin && (e.rect.anchorMin.x !== 0 || e.rect.anchorMin.y !== 1) || e.rect.anchorMax && (e.rect.anchorMax.x !== 0 || e.rect.anchorMax.y !== 1)) return null;
    const parent = e.parentId ? position(map.get(e.parentId), seen) : {x:0,y:0};
    if (!parent) return null;
    const safe = !e.parentId && e.responsive?.constrainToSafeArea ? layout.target.safeAreaInsets || {} : {};
    return {...e.rect,x:parent.x+e.rect.x+(safe.left||0),y:parent.y+e.rect.y+(safe.top||0)};
  };
  const hidden = e => e.visible === false || (e.parentId && hidden(map.get(e.parentId)));
  const groups = new Map();
  for (const e of entries) {
    const meta = known[e.id] || {}, rect = position(e);
    if (!hidden(e) && rect) {
      const inScroll = (() => {let p=e.parentId; while(p){const parent=map.get(p);if(parent.type==="ScrollView")return true;p=parent.parentId;}return false;})();
      const safe=layout.target.safeAreaInsets||{}, boundary=e.responsive?.constrainToSafeArea?{x:safe.left||0,y:safe.top||0,width:layout.target.width-(safe.left||0)-(safe.right||0),height:layout.target.height-(safe.top||0)-(safe.bottom||0)}:{x:0,y:0,width:layout.target.width,height:layout.target.height};
      if (!inScroll && outside(rect,boundary)) add("outside-reference", "Error", [e.id], "Element leaves its reference viewport/safe area.", "StaticAnalysis", {observed:rect,expected:boundary});
    } else if (!hidden(e) && !rect) add("geometry-unmeasured", "Unknown", [e.id], "Responsive or non-top-left geometry requires Unity observation.");
    const text = e.content?.text || "";
    if (text && bundle.profile?.minFontSize && e.style?.fontSize < bundle.profile.minFontSize) add("font-below-profile", "Warning", [e.id], "Font size is below the project profile.", "StaticAnalysis", {observed:e.style.fontSize,expected:bundle.profile.minFontSize});
    if(bundle.profile?.spacingStep && !meta.exceptionReason && ["x","y","width","height"].some(k=>Math.abs(e.rect[k]/bundle.profile.spacingStep-Math.round(e.rect[k]/bundle.profile.spacingStep))>0.01))add("spacing-profile","Review",[e.id],"Geometry differs from the project's spacing step; record an intentional exception.","Heuristic");
    if (meta.contentRole === "explanation" && bundle.profile?.maxExplanationLength && text.length > bundle.profile.maxExplanationLength && !meta.exceptionReason) add("explanation-length", "Review", [e.id], "Consider contextual guidance; preserve essential meaning.", "Heuristic", {observed:text.length,expected:bundle.profile.maxExplanationLength});
    if (meta.role === "primaryAction" && !hidden(e)) {const key=`${e.screenId}/${meta.group||"default"}`;groups.set(key,[...(groups.get(key)||[]),e.id]);}
    if (meta.role === "primaryAction" && (!meta.actionRef || !meta.expectedFeedback)) add("action-feedback-missing", "Review", [e.id], "Describe the action and observable result feedback.", "Heuristic");
    if(meta.actionRef && (!e.interaction?.action||e.interaction.action==="None"))add("gameplay-handler-unverified","Review",[e.id],"Verify the external gameplay handler; a declared action reference does not wire it.","Heuristic");
    if (meta.optionalHelpRef && !map.has(meta.optionalHelpRef)) add("help-target-missing", "Error", [e.id], "Optional help points to a missing element.");
    const component = bundle.designSystem?.components?.[bundle.sidecar?.components?.[e.id]];
    for (const state of meta.requiredStates || []) if (state !== "normal" && !component?.states?.[state] && !bundle.sidecar?.states?.[e.id]?.[state]) add(`state-missing-${state}`, "Error", [e.id], `Required ${state} state is not authored.`);
    const nav=bundle.sidecar?.navigation?.[e.id];
    if(nav?.mode==="Explicit" && !["up","down","left","right"].some(k=>nav[k] && nav[k]!==e.id)) add("navigation-isolated", "Warning", [e.id], "Explicit navigation has no route to another control; verify intended modal/default focus.");
    if(meta.patternRef && !uiPatterns.some(p=>p.id===meta.patternRef)) add("pattern-unknown", "Unknown", [e.id], "Pattern is not in the built-in catalog; supply its project contract.");
  }
  for(const ids of groups.values()) if(ids.length>1)add("competing-primary-actions","Review",ids,"Several primary actions share one decision group.","Heuristic");
  const controls=entries.filter(e=>["Button","Toggle","Slider","InputField","Dropdown"].includes(e.type)&&e.interactable!==false&&!hidden(e));
  for(let i=0;i<controls.length;i++)for(let j=i+1;j<controls.length;j++){
    const a=controls[i],b=controls[j]; if(a.screenId!==b.screenId||a.parentId!==b.parentId||known[a.id]?.allowedOverlap?.includes(b.id)||known[b.id]?.allowedOverlap?.includes(a.id)||known[a.id]?.exceptionReason||known[b.id]?.exceptionReason)continue;
    const ar=position(a),br=position(b);if(ar&&br&&intersects(ar,br))add("controls-overlap","Warning",[a.id,b.id],"Interactive siblings overlap; inspect intentional composition.");
  }
  let unityMeasured=false;
  if(observation){
    plain(observation);
    if(observation.schemaVersion!=="1.0.0" || observation.documentId!==layout.documentId || observation.authoringHash!==sourceHash || !Array.isArray(observation.elements) || !["projectPath","sessionId","revision"].every(k=>typeof observation[k]==="string"&&observation[k]) || !["width","height"].every(k=>Number.isFinite(observation.viewport?.[k])&&observation.viewport[k]>0))throw new Error("Foreign, stale or invalid Unity observation");
    const measuredIds=new Set();
    for(const measured of observation.elements){
      if(!map.has(measured.id)||measuredIds.has(measured.id))throw new Error("Unknown or duplicate Unity measurement");measuredIds.add(measured.id);
      if(typeof measured.activeInHierarchy!=="boolean")throw new Error("Measurement needs visibility scope");
      if(measured.activeInHierarchy===false){add("inactive-unmeasured","Unknown",[measured.id],"Inactive element: layout/text observation is not a visible-state check.","UnityMeasured");continue;}
      const bounds=measured.bounds;
      if(bounds && (!["x","y","width","height"].every(k=>Number.isFinite(bounds[k]))||bounds.width<0||bounds.height<0))throw new Error("Invalid measured bounds");
      const boundary=map.get(measured.id).responsive?.constrainToSafeArea&&observation.safeArea?observation.safeArea:{x:0,y:0,...observation.viewport};
      if(bounds && observation.viewport && outside(bounds,boundary))add("outside-unity-viewport","Error",[measured.id],"Measured bounds leave Unity's viewport/safe area.","UnityMeasured",{observed:bounds,expected:boundary});
      if(measured.text?.glyphCoverage === "Unknown")add("glyph-coverage-unknown","Unknown",[measured.id],"Font fallback/glyph coverage is not established by this observation.","UnityMeasured");
      if(measured.displayedState && measured.displayedState!=="normal")add("state-edit-boundary","Unknown",[measured.id],"Non-normal appearance is observed separately; edit the explicit state definition rather than importing it into normal style.","UnityMeasured");
      if(measured.text?.overflow===true)add("text-overflow","Error",[measured.id],"Unity reports text overflow.","UnityMeasured",{observed:measured.text});
      if(measured.text?.overflow===null)add("text-overflow-unknown","Unknown",[measured.id],"Text overflow is unavailable for this component.","UnityMeasured");
      if(measured.clipBounds && bounds && outside(bounds,measured.clipBounds))add("clip-intersection","Warning",[measured.id],"Element intersects an active mask; scroll clipping may be intentional.","UnityMeasured",{observed:bounds,expected:measured.clipBounds});
    }
    for(const e of entries)if(!measuredIds.has(e.id))add("unity-element-missing","Error",[e.id],"Element has no Unity readback.","UnityMeasured");
    unityMeasured=true;
  } else add("unity-not-measured","Unknown",[],"Unity final layout, glyphs, masking and input have not been measured.");
  add("visual-comprehension-unassessed","Unknown",[],"Aesthetic quality, background readability and player comprehension require separate observation.");
  return {schemaVersion:"1.0.0",sourceHash,documentId:layout.documentId,findings,summary:Object.fromEntries(["Error","Warning","Review","Unknown"].map(s=>[s,findings.filter(f=>f.severity===s).length])),validation:{contractValidated:true,unityMeasured,inputVerified:false,visualReviewed:false,playerComprehensionObserved:false},usage:{modelCalls:0,imageInputs:0},limitations:["Semantic roles are declarations, not observed behavior.","Geometry does not establish aesthetic quality, occlusion or first-use comprehension."]};
}

const patchFields={"rect.x":"number","rect.y":"number","rect.width":"dimension","rect.height":"dimension","style.fontSize":"font","style.backgroundColor":"color","style.textColor":"color","style.opacity":"opacity","content.text":"string"};
export function applyUiPatch(bundle,patch){
  validateUiAuthoring(bundle);plain(patch);
  if(patch?.schemaVersion!=="1.0.0"||patch.expectedBaseHash!==uiAuthoringHash(bundle)||!Array.isArray(patch.changes)||!patch.changes.length||patch.changes.length>128)throw new Error("Invalid or stale UI patch");
  const output=structuredClone(bundle),entries=new Map(items(output.layout).map(e=>[e.id,e])),inverse=[],seen=new Set();
  for(const c of patch.changes){
    keys(c,["elementId","property","value"],"patch change");const type=patchFields[c.property],e=entries.get(c.elementId),key=`${c.elementId}/${c.property}`;
    if(!type||!e||seen.has(key))throw new Error("Unsupported, duplicate or missing patch target");seen.add(key);
    const v=c.value;
    if(type==="string"?typeof v!=="string"||v.length>10000:type==="color"?!/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(v):!Number.isFinite(v)||type==="dimension"&&v<8||type==="font"&&(v<6||v>240)||type==="opacity"&&(v<0||v>1))throw new Error("Invalid patch value");
    const actual=output.layout.screens.flatMap(s=>s.elements).find(x=>x.id===c.elementId),[group,field]=c.property.split(".");
    // Undo restores the whole authoring bundle, including whether a value/binding existed.
    inverse.push({elementId:c.elementId,property:c.property,previousValue:structuredClone(actual[group]?.[field])});
    actual[group]||={};actual[group][field]=structuredClone(v);
    if(output.sidecar && group!=="content") { output.sidecar.overrides||={};output.sidecar.overrides[c.elementId]||={};output.sidecar.overrides[c.elementId][c.property]={type:type==="color"?"color":c.property==="style.opacity"?"number":"dimension",value:v,...(type!=="color"&&c.property!=="style.opacity"?{unit:"ui"}:{})}; }
  }
  validateUiAuthoring(output);
  return {bundle:output,sourceHash:uiAuthoringHash(bundle),resultHash:uiAuthoringHash(output),undo:{expectedBaseHash:uiAuthoringHash(output),bundle:structuredClone(bundle)},changes:patch.changes,diagnostics:diagnoseUi(output),appliedToUnity:false};
}
export function undoUiPatch(bundle,undo){if(undo?.expectedBaseHash!==uiAuthoringHash(bundle))throw new Error("Undo source changed");validateUiAuthoring(undo.bundle);return structuredClone(undo.bundle);}

export function uiRepairContext(bundle,report,{maxChars=12000,maxFindings=12}={}){
  validateUiAuthoring(bundle);
  if(report.sourceHash!==uiAuthoringHash(bundle))throw new Error("Stale diagnostic context");
  if(!Number.isInteger(maxChars)||maxChars<512||!Number.isInteger(maxFindings)||maxFindings<1)throw new Error("Invalid context budget");
  const rank={Error:0,Warning:1,Review:2};const selected=report.findings.filter(f=>f.elementIds.length&&f.severity!=="Unknown").sort((a,b)=>rank[a.severity]-rank[b.severity]).slice(0,maxFindings),ids=new Set(selected.flatMap(f=>f.elementIds));
  const all=items(resolveUiAuthoring(bundle));for(const e of all)if(ids.has(e.id)&&e.parentId)ids.add(e.parentId);
  const related=all.filter(e=>ids.has(e.id)||e.parentId&&ids.has(e.parentId));
  const packet={sourceHash:report.sourceHash,findings:selected,elements:related,ux:Object.fromEntries(Object.entries(bundle.ux?.elements||{}).filter(([id])=>related.some(e=>e.id===id))),bindings:Object.fromEntries(Object.entries(bundle.sidecar?.bindings||{}).filter(([id])=>related.some(e=>e.id===id))),profile:bundle.profile||null,allowedProperties:Object.keys(patchFields),instructions:"Propose a typed patch using expectedBaseHash. Values are resolved; shared token edits are outside this patch contract. Preserve meaning and action labels. No Unity or quality certification."};
  const chars=JSON.stringify(packet).length;
  return chars>maxChars?{status:"NeedsContextSplit",sourceHash:report.sourceHash,requiredChars:chars,maxChars,packet:null}:{status:"Ready",packet,chars,maxChars,omittedFindings:report.findings.length-selected.length,usage:{modelCalls:0,imageInputs:0}};
}

// Execute caller-supplied patches, not an autonomous model. Report only measured rule closures.
export function runUiRepairSequence(bundle,{patches,maxIterations=3}={}){
  if(!Array.isArray(patches)||!Number.isSafeInteger(maxIterations)||maxIterations<1||maxIterations>16)throw new Error("Invalid repair sequence budget");
  let current=structuredClone(bundle),report=diagnoseUi(current),status="Completed";const events=[],seen=new Set([report.sourceHash]);
  const key=f=>`${f.ruleId}/${f.elementIds.join(",")}`;
  for(const patch of patches){
    if(events.length>=maxIterations){status="BudgetExhausted";break;}
    const result=applyUiPatch(current,patch),after=result.diagnostics;
    if(seen.has(after.sourceHash)){status="CycleDetected";break;}
    const remaining=new Set(after.findings.map(key)),resolved=report.findings.filter(f=>f.severity!=="Unknown"&&!remaining.has(key(f)));
    events.push({beforeHash:report.sourceHash,afterHash:after.sourceHash,patchHash:uiContentHash(patch),resolved:resolved.map(f=>({ruleId:f.ruleId,elementIds:f.elementIds,status:"ResolvedByData",evidenceKind:"StaticAnalysis"})),remaining:after.summary});
    current=result.bundle;report=after;seen.add(report.sourceHash);
    if(!resolved.length){status="NoMeasuredProgress";break;}
  }
  return {schemaVersion:"1.0.0",status,bundle:current,diagnostics:report,events,usage:{modelCalls:0,imageInputs:0},appliedToUnity:false,qualityVerdict:"NotAssessed",playerComprehension:"NotObserved"};
}

export function createUiDiagnosticCache(maxEntries=16){
  if(!Number.isInteger(maxEntries)||maxEntries<1||maxEntries>64)throw new Error("Invalid diagnostic cache capacity");
  const cache=new Map();
  return {inspect(bundle,observation=null){validateUiAuthoring(bundle);if(observation)plain(observation);const key=uiContentHash({source:uiAuthoringHash(bundle),observation:observation?{...observation,observedAt:null}:null,ruleVersion:"1.0.0"});
    if(cache.has(key))return {...structuredClone(cache.get(key)),cacheHit:true};const result=diagnoseUi(bundle,observation);if(cache.size>=maxEntries)cache.delete(cache.keys().next().value);cache.set(key,structuredClone(result));return {...result,cacheHit:false};},clear(){cache.clear();}};
}

export const uiPatterns=Object.freeze([
  {id:"inventory.detail",name:"Inventory and selected details",tags:["inventory","pointer","gamepad","slots","인벤토리","장비"],source:{game:"Minecraft",url:"https://www.minecraft.net/en-us/article/minecraft-controls"},reason:"Stable item slots and a separate frequent-use selection; the detail panel is an AInvil adaptation.",avoid:"Not a substitute for a spatial equipment puzzle.",roles:["itemSlot","detail","primaryAction"]},
  {id:"hud.quickbar",name:"Resource and quickbar",tags:["hud","action","keyboard","gamepad","퀵바","자원"],source:{game:"Minecraft",url:"https://www.minecraft.net/en-us/article/minecraft-controls"},reason:"Stable quick selection slots; resource meter styling must follow the project.",avoid:"Avoid permanently showing unused controls.",roles:["resource","itemSlot"]},
  {id:"settings.navigation",name:"Settings with contextual help",tags:["settings","navigation","gamepad","keyboard","설정","탐색"],source:{game:"God of War Ragnarök",url:"https://www.playstation.com/en-us/games/god-of-war-ragnarok/accessibility/"},reason:"Configurable controls and accessible help; this template is a composition proposal, not a replica.",avoid:"Do not hide consequential settings behind unlabeled icons.",roles:["navigation","help"]}
]);
export function searchUiPatterns(query=""){const words=String(query).toLowerCase().split(/\s+/).filter(Boolean);return uiPatterns.map(p=>({...p,score:words.reduce((n,w)=>n+Number(`${p.id} ${p.name} ${p.tags.join(" ")}`.toLowerCase().includes(w)),0)})).filter(p=>!words.length||p.score).sort((a,b)=>b.score-a.score);}
export function insertUiPattern(bundle,{patternId,screenId,prefix}){
  validateUiAuthoring(bundle);const pattern=uiPatterns.find(p=>p.id===patternId);if(!pattern||!/^[A-Za-z0-9_-]{1,40}$/.test(prefix||""))throw new Error("Pattern and unique safe prefix required");
  const output=structuredClone(bundle),screen=output.layout.screens.find(s=>s.id===screenId);if(!screen)throw new Error("Missing pattern screen");
  output.ux||=createUiUx(output.layout.documentId);const width=output.layout.target.width,height=output.layout.target.height,unit=Math.min(width/960,height/540);
  const add=(suffix,type,role,x,y,w,h,text="")=>{const id=`${prefix}-${suffix}`;if(items(output.layout).some(e=>e.id===id))throw new Error("Pattern ID collision");screen.elements.push({id,name:suffix,type,parentId:null,zIndex:screen.elements.length,visible:true,interactable:true,rect:{x:x*unit,y:y*unit,width:w*unit,height:h*unit},style:{backgroundColor:"#202428",textColor:"#FFFFFF",fontSize:Math.max(12,20*unit)},content:{text}});output.ux.elements[id]={role,patternRef:pattern.id,contentRole:text?"actionLabel":"none"};return id;};
  if(patternId==="inventory.detail"){
    for(let i=0;i<6;i++)add(`slot-${i+1}`,"Button","itemSlot",40+(i%3)*88,80+Math.floor(i/3)*88,72,72,String(i+1));
    const detail=add("details","Panel","detail",360,80,320,220),action=add("equip","Button","primaryAction",360,320,160,48,"장착");
    output.ux.elements[action]={...output.ux.elements[action],actionRef:"equipItem",expectedFeedback:`Selected slot and ${detail} reflect equipment; wire gameplay action before release.`,requiredStates:["normal","focused","disabled"]};
  }else if(patternId==="hud.quickbar"){
    add("resource","Slider","resource",40,32,240,32);for(let i=0;i<4;i++)add(`quick-${i+1}`,"Button","itemSlot",40+i*76,440,64,64,String(i+1));
  }else{add("tab","Button","navigation",40,60,160,48,"설정");add("help","Text","help",240,60,420,100,"선택한 설정의 도움말");}
  // Patterns intentionally have no invented gameplay handler or production art.
  return {bundle:output,pattern,remaining:["Wire gameplay actions and data.","Bind project tokens/assets and required states.","Validate focus, localization and first-use comprehension."]};
}
