// REQ-UI-DATA-002: selected-project, optimistic synchronization through the existing Unity RPC backend.
import path from "node:path";
import { realpath } from "node:fs/promises";
import { uiContentHash, resolveUiDesign } from "./ui-design-system.mjs";
import { createUiMergeSnapshot } from "./ui-roundtrip.mjs";
import { validateUiAuthoring, uiAuthoringHash, diagnoseUi, resolveUiAuthoring } from "./ui-ux.mjs";
import { loadUiDesignContext } from "./ui-design-context.mjs";
import { loadUiAuthoring, saveUiAuthoring } from "./ui-authoring-store.mjs";

const normalized = p => path.resolve(p).replaceAll("\\", "/").replace(/\/$/, "").toLowerCase();
export function createUiRpc(unityUrl = process.env.UNITY_BRIDGE_URL || "http://127.0.0.1:17777/rpc") {
  const url = new URL(unityUrl);
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.username || url.password) throw new Error("UI host requires the existing loopback Unity RPC backend");
  return async (method, params) => {
    const response = await fetch(url, { method:"POST", headers:{"content-type":"application/json"},body:JSON.stringify({method,params}),signal:AbortSignal.timeout(30000) });
    const body = await response.json();
    if (!response.ok || body.error) throw new Error(body.error?.message || JSON.stringify(body.error) || `Unity HTTP ${response.status}`);
    return body.result ?? body;
  };
}

export function verifyUiPresentationReadback(presentation,observation){
  const errors=[];if(!presentation)return errors;
  const rgba=(v,opacity=1)=>{if(typeof v!=="string"||!/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(v))return null;const h=v.slice(1)+(v.length===7?"FF":"");return [0,2,4,6].map((i,n)=>Math.round(parseInt(h.slice(i,i+2),16)*(n===3?opacity:1)));};
  const matches=(a,b)=>a&&b&&a.every((n,i)=>Math.abs(n-b[i])<=1);
  for(const e of presentation.elements||[]){
    const measured=observation?.elements?.find(m=>m.id===e.elementId);
    if(!measured?.states){errors.push(`Unmeasured presentation ${e.elementId}`);continue;}
    for(const [name,state] of Object.entries(e.states||{})){
      const actual=measured.states.find(s=>s.name===name),style=state.style||{};
      if(!actual){errors.push(`Missing state ${e.elementId}/${name}`);continue;}
      for(const k of ["backgroundColor","textColor"])if(style[k]!==undefined&&!matches(rgba(actual[k]),rgba(style[k])))errors.push(`State color mismatch ${e.elementId}/${name}/${k}`);
      for(const k of ["fontSize","opacity"])if(style[k]!==undefined&&(!Number.isFinite(actual[k])||Math.abs(actual[k]-style[k])>0.001))errors.push(`State value mismatch ${e.elementId}/${name}/${k}`);
      if(style.spriteAssetPath!==undefined&&actual.spritePath!==style.spriteAssetPath)errors.push(`State sprite mismatch ${e.elementId}/${name}`);
    }
    const displayed=e.states?.[measured.displayedState]?.style;
    if(displayed?.backgroundColor && measured.backgroundColor && !matches(rgba(measured.backgroundColor),rgba(displayed.backgroundColor,displayed.opacity??1)))errors.push(`Displayed state mismatch ${e.elementId}`);
  }
  return errors;
}

export function verifyUiReadback(expected, readback, presentation=null) {
  const errors=[], actual = readback.layout;
  if(actual?.documentId!==expected.documentId)return ["Unity document mismatch"];
  const actualElements = new Map(actual.screens.flatMap(s=>s.elements.map(e=>[e.id,{...e,screenId:s.id}])));
  for(const screen of expected.screens)for(const e of screen.elements){
    const a=actualElements.get(e.id);if(!a){errors.push(`Missing element ${e.id}`);continue;}
    if(a.screenId!==screen.id||a.parentId!==e.parentId && (a.parentId||e.parentId)||a.type!==e.type)errors.push(`Hierarchy/type mismatch ${e.id}`);
    for(const k of ["x","y","width","height"])if(Math.abs(a.rect[k]-e.rect[k])>0.1)errors.push(`Geometry mismatch ${e.id}/${k}`);
    for(const k of ["visible","interactable"])if(e[k]!==undefined&&a[k]!==e[k])errors.push(`State mismatch ${e.id}/${k}`);
    for(const k of ["fontSize","backgroundColor","textColor"]){
      if(e.style?.[k]===undefined)continue;
      const v=a.style?.[k],expectedValue=e.style[k];
      const color=(x,opacity=1)=>{if(typeof x!=="string"||!/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(x))return null;const h=x.slice(1)+(x.length===7?"FF":"");return [0,2,4,6].map((i,index)=>Math.round(parseInt(h.slice(i,i+2),16)*(index===3?opacity:1)));};
      const ac=color(v),ec=color(expectedValue);
      if(k==="fontSize"?!Number.isFinite(v)||Math.abs(v-expectedValue)>0.6:!ac||!ec||ac.some((n,i)=>Math.abs(n-ec[i])>1))errors.push(`Style mismatch ${e.id}/${k}`);
    }
    if(e.content?.text!==undefined&&a.content?.text!==e.content.text)errors.push(`Text mismatch ${e.id}`);
    const valueFields=e.type==="Toggle"?["checked"]:e.type==="Slider"?["value","min","max"]:e.type==="Dropdown"?["value"]:[];
    for(const k of valueFields)if(e.content?.[k]!==undefined){const av=a.content?.[k],ev=e.content[k];if(typeof ev==="number"?!Number.isFinite(av)||Math.abs(av-ev)>0.00001:av!==ev)errors.push(`Value mismatch ${e.id}/${k}`);}
  }
  if(actualElements.size!==expected.screens.reduce((n,s)=>n+s.elements.length,0))errors.push("Unexpected Unity elements");
  return [...errors,...verifyUiPresentationReadback(presentation,readback.observation)];
}

export async function createUiSyncSession({projectRoot,rpc=createUiRpc()}){
  if(!path.isAbsolute(projectRoot||""))throw new Error("Select an absolute Unity project");
  const selected=await realpath(projectRoot);
  let sessionId=null,bridgeProjectPath=selected;
  async function identity(){
    const status=await rpc("unity_get_status",{});
    const reported=status.projectPath && (path.basename(status.projectPath).toLowerCase()==="assets"?path.dirname(status.projectPath):status.projectPath);
    if(!reported||normalized(await realpath(reported))!==normalized(selected))throw new Error("Unity belongs to another or unidentified project");
    bridgeProjectPath=reported; // Preserve Unity's Windows short-path spelling after physical identity verification.
    if(status.isCompiling||status.isUpdating)throw new Error("Unity is compiling/updating; retry after it settles");
    return status;
  }
  async function checkObservation(result,rootPath){
    const o=result.observation;
    if(!o||!o.projectPath||normalized(await realpath(o.projectPath))!==normalized(selected)||result.rootPath!==rootPath||!o.sessionId||!o.revision)throw new Error("Unidentified Unity readback");
    if(sessionId && sessionId!==o.sessionId)throw new Error("Unity session changed; reconnect and read again");
    sessionId=o.sessionId;return result;
  }
  const root = v => {if(typeof v!=="string"||!/^\/[A-Za-z0-9 _-]+(?:\/[A-Za-z0-9 _-]+)+$/.test(v)||v.length>512)throw new Error("Use a concrete generated root path, e.g. /Canvas/AInvilUI");return v;};
  return {
    async status(){const status=await identity();return {projectRoot:selected,connected:true,editor:status};},
    async direction({profile,maxChars}){return loadUiDesignContext({projectRoot:selected,profile,maxChars});},
    async load({relativePath}){return loadUiAuthoring({projectRoot:selected,relativePath});},
    async save({relativePath,bundle,expectedFileHash,create}){return saveUiAuthoring({projectRoot:selected,relativePath,bundle,expectedFileHash,create});},
    async observe({rootPath}){await identity();return checkObservation(await rpc("unity_observe_ui_layout",{rootPath:root(rootPath),expectedProjectPath:bridgeProjectPath}),rootPath);},
    async synchronize({bundle,rootPath,expectedRevision,expectedSessionId,create=false,replaceStructure=false}){
      validateUiAuthoring(bundle);root(rootPath);await identity();
      if(typeof create!=="boolean"||typeof replaceStructure!=="boolean")throw new Error("Synchronization flags must be boolean");
      if(!create&&(!expectedRevision||!expectedSessionId))throw new Error("Read current Unity data before synchronization");
      if(create&&(expectedRevision||expectedSessionId))throw new Error("Creation cannot replace a measured root");
      if(!create){
        const current=await checkObservation(await rpc("unity_observe_ui_layout",{rootPath,expectedProjectPath:bridgeProjectPath}),rootPath);
        if(current.observation.revision!==expectedRevision||current.observation.sessionId!==expectedSessionId)throw new Error("UiRevisionConflict: read Unity again");
        const stateChanges=verifyUiPresentationReadback(current.sourceDesign?.presentation,current.observation);
        if(stateChanges.length&&!replaceStructure)throw new Error(`Unity presentation changed or is unmeasured; review state data before explicit rebuild: ${stateChanges.join("; ")}`);
      }
      const designContext=await loadUiDesignContext({projectRoot:selected,profile:bundle.profile});
      if(designContext.status==="StaleDirection")throw new Error("Design direction document changed; review and update the recorded revision");
      const authoringHash=uiAuthoringHash(bundle), resolved=resolveUiAuthoring(bundle), design=bundle.designSystem?resolveUiDesign(bundle):{};
      const params={layout:resolved,rootPath,rootName:rootPath.split("/").at(-1),parentPath:rootPath.slice(0,rootPath.lastIndexOf("/")),expectedProjectPath:bridgeProjectPath,expectedRevision,expectedSessionId,create,replaceStructure,
        designSystem:bundle.designSystem,sidecar:bundle.sidecar,presentation:design.presentation,provenance:design.provenance,ux:bundle.ux,profile:bundle.profile,authoringHash};
      const result=await checkObservation(await rpc("unity_sync_ui_layout",params),rootPath);
      if(result.observation.authoringHash!==authoringHash)throw new Error("Unity source metadata mismatch after application; inspect saved state");
      const errors=verifyUiReadback(resolved,result,design.presentation);
      return {...result,synchronized:errors.length===0,postconditionErrors:errors,authoringHash,designContext,
        baseSnapshot:errors.length?null:createUiMergeSnapshot({layout:result.layout,unityRefs:result.unityRefs}),
        diagnostics:diagnoseUi(bundle,result.observation),
        receipt:{projectRoot:selected,sessionId:result.observation.sessionId,revision:result.observation.revision,authoringHash,readbackHash:uiContentHash(result.layout),verified:errors.length===0},usage:{modelCalls:0,imageInputs:0}};
    }
  };
}
