// Generated from core UI contracts by build-ui-creator-contracts.mjs. Do not edit.
(() => {
'use strict';
const hash=(() => {
// Dependency-free SHA-256 shared by Node and the file:// Creator bundle.
function uiSha256(text) {
  const bytes = new TextEncoder().encode(text), length = bytes.length;
  const data = new Uint8Array(Math.ceil((length + 9) / 64) * 64);
  data.set(bytes); data[length] = 128;
  const view = new DataView(data.buffer), bits = length * 8;
  view.setUint32(data.length - 8, Math.floor(bits / 4294967296)); view.setUint32(data.length - 4, bits >>> 0);
  const h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const k = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  const r = (x,n) => (x >>> n) | (x << (32-n));
  for (let offset=0; offset<data.length; offset+=64) {
    const w = new Int32Array(64);
    for(let i=0;i<16;i++) w[i]=view.getInt32(offset+i*4);
    for(let i=16;i<64;i++) { const a=w[i-15], b=w[i-2]; w[i]=(w[i-16]+(r(a,7)^r(a,18)^(a>>>3))+w[i-7]+(r(b,17)^r(b,19)^(b>>>10)))|0; }
    let [a,b,c,d,e,f,g,z]=h;
    for(let i=0;i<64;i++) { const t1=(z+(r(e,6)^r(e,11)^r(e,25))+((e&f)^(~e&g))+k[i]+w[i])|0, t2=((r(a,2)^r(a,13)^r(a,22))+((a&b)^(a&c)^(b&c)))|0; z=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0; }
    [a,b,c,d,e,f,g,z].forEach((v,i)=>{h[i]=(h[i]+v)|0;});
  }
  return h.map(v=>(v>>>0).toString(16).padStart(8,"0")).join("");
}

return {uiSha256};
})();
const design=(() => {
const {uiSha256}=hash;
// REQ-AINVIL2-TOKEN-001 / UI-001: pure sidecar resolution without Unity/filesystem claims.
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function keys(value, allowed, label) {
  if (!object(value) || Object.keys(value).some((key) => !allowed.includes(key))) throw new Error(`Invalid or unsupported ${label} fields`);
}
const fields = {
  "style.backgroundColor": { type: "color" }, "style.textColor": { type: "color" },
  "style.fontSize": { type: "dimension", min: 6, max: 240 },
  "style.opacity": { type: "number", min: 0, max: 1 },
  "style.borderRadius": { type: "dimension", min: 0, max: 256 },
  "style.spriteAssetPath": { type: "asset" },
  "rect.x": { type: "dimension" }, "rect.y": { type: "dimension" },
  "rect.width": { type: "dimension", min: 8 }, "rect.height": { type: "dimension", min: 8 }
};

function uiContentHash(value) {
  const sorted = (v) => Array.isArray(v) ? v.map(sorted) : object(v)
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
  return uiSha256(JSON.stringify(sorted(value)));
}

function resolveUiTokens(tokens) {
  if (!object(tokens)) throw new Error("tokens must be an object");
  const result = Object.create(null), active = new Set();
  const resolve = (id) => {
    if (own(result, id)) return result[id];
    if (!own(tokens, id)) throw new Error(`Missing UI token: ${id}`);
    if (active.has(id)) throw new Error(`Cyclic UI token reference: ${id}`);
    active.add(id);
    const token = tokens[id];
    keys(token, ["type", "value", "unit", "description"], "UI token");
    if (!object(token) || !["color", "dimension", "number", "string", "asset"].includes(token.type)) throw new Error(`Invalid UI token type: ${id}`);
    const alias = typeof token.value === "string" && /^\{([^{}]+)\}$/.exec(token.value);
    let resolved = { ...token };
    if (alias) {
      const target = resolve(alias[1]);
      if (target.type !== token.type || token.unit !== undefined && token.unit !== target.unit) throw new Error(`UI token alias type/unit mismatch: ${id}`);
      resolved = { ...target, ...token, value: target.value, unit: token.unit ?? target.unit };
    }
    if (resolved.type === "color" && (typeof resolved.value !== "string" || !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(resolved.value))) throw new Error(`Invalid UI color token: ${id}`);
    if (["dimension", "number"].includes(resolved.type) && !Number.isFinite(resolved.value)) throw new Error(`UI token must be finite: ${id}`);
    if (resolved.type === "dimension" && resolved.unit !== "ui") throw new Error(`UI dimension requires explicit reference-resolution unit 'ui': ${id}`);
    if (resolved.type !== "dimension" && resolved.unit !== undefined) throw new Error(`Unexpected UI token unit: ${id}`);
    if (["string", "asset"].includes(resolved.type) && (typeof resolved.value !== "string" || !resolved.value)) throw new Error(`Invalid UI text/asset token: ${id}`);
    active.delete(id); result[id] = resolved; return resolved;
  };
  for (const id of Object.keys(tokens)) resolve(id);
  return result;
}

function resolveUiDesignV1({ layout, designSystem, sidecar }) {
  if (!["1.0.0", "1.1.0"].includes(layout?.schemaVersion) || typeof layout.documentId !== "string" || !layout.documentId || !Array.isArray(layout.screens) || !layout.screens.length) throw new Error("A supported legacy UI layout is required");
  if (!Number.isInteger(layout.target?.width) || !Number.isInteger(layout.target?.height) || layout.target.width < 320 || layout.target.height < 240) throw new Error("Invalid UI reference resolution");
  if (designSystem?.schemaVersion !== "1.0.0" || typeof designSystem.designSystemId !== "string" || !designSystem.designSystemId || typeof designSystem.version !== "string" || !designSystem.version) throw new Error("A versioned UI design system is required");
  if (sidecar?.schemaVersion !== "1.0.0" || sidecar.documentId !== layout.documentId || sidecar.designSystemId !== designSystem.designSystemId || sidecar.designSystemVersion !== designSystem.version) throw new Error("UI sidecar identity/version mismatch");
  if (!object(sidecar.bindings) || sidecar.overrides !== undefined && !object(sidecar.overrides)) throw new Error("UI bindings/overrides must be objects");
  keys(designSystem, ["schemaVersion", "designSystemId", "version", "directionRef", "tokens", "assets"], "UI design system");
  keys(sidecar, ["schemaVersion", "documentId", "designSystemId", "designSystemVersion", "bindings", "overrides"], "UI sidecar");
  const resolvedTokens = resolveUiTokens(designSystem.tokens);
  const resolvedLayout = structuredClone(layout), elements = new Map(), screenIds = new Set();
  for (const screen of resolvedLayout.screens) {
    if (!screen?.id || screenIds.has(screen.id) || !Array.isArray(screen.elements)) throw new Error("UI screens require unique IDs and elements");
    screenIds.add(screen.id);
    for (const element of screen.elements) {
      if (typeof element?.id !== "string" || !element.id || elements.has(element.id)) throw new Error("UI elements require globally unique stable IDs");
      if (!element.rect || !["x", "y", "width", "height"].every((key) => Number.isFinite(element.rect[key])) || element.rect.width < 8 || element.rect.height < 8) throw new Error(`Invalid UI element rectangle: ${element.id}`);
      elements.set(element.id, element);
    }
  }
  const bindings = [], losses = [], assets = [];
  for (const id of new Set([...Object.keys(sidecar.bindings), ...Object.keys(sidecar.overrides || {})])) {
    const element = elements.get(id);
    if (!element) throw new Error(`UI binding target does not exist: ${id}`);
    const refs = sidecar.bindings[id] || {}, overrides = sidecar.overrides?.[id] || {};
    if (!object(refs) || !object(overrides)) throw new Error(`UI element bindings must be objects: ${id}`);
    for (const property of new Set([...Object.keys(refs), ...Object.keys(overrides)])) {
      if (!own(fields, property)) throw new Error(`Unsupported UI binding property: ${property}`);
      const expected = fields[property], tokenId = refs[property];
      if (tokenId !== undefined && (typeof tokenId !== "string" || !own(resolvedTokens, tokenId))) throw new Error(`Missing UI token: ${String(tokenId)}`);
      if (tokenId !== undefined && resolvedTokens[tokenId].type !== expected.type) throw new Error(`UI binding type mismatch: ${id}/${property}`);
      const overridden = own(overrides, property), token = overridden ? overrides[property] : resolvedTokens[tokenId];
      if (!object(token) || token.type !== expected.type) throw new Error(`UI property type mismatch: ${id}/${property}`);
      const checked = resolveUiTokens({ value: token }).value;
      let value = checked.value;
      if (typeof value === "number" && (value < (expected.min ?? -Infinity) || value > (expected.max ?? Infinity))) throw new Error(`UI property out of range: ${id}/${property}`);
      if (expected.type === "asset") {
        const asset = designSystem.assets?.[value];
        if (!asset || asset.kind !== "Sprite" || typeof asset.assetPath !== "string" || !/^Assets\/.+/.test(asset.assetPath)
          || asset.assetPath.includes("\\") || asset.assetPath.split("/").some((part) => ["..", ".", ""].includes(part))
          || !/^[a-f0-9]{32}$/i.test(asset.guid || "")) throw new Error(`UI Sprite requires a contained Assets path and declared GUID: ${value}`);
        assets.push({ assetId: value, guid: asset.guid, assetPath: asset.assetPath, support: "Declared", verification: "Unknown" });
        value = asset.assetPath;
      }
      const [group, field] = property.split("."); element[group] ||= {}; element[group][field] = value;
      bindings.push({ elementId: id, property, tokenId: tokenId ?? null, origin: overridden ? "ExplicitOverride" : "Token", resolvedValue: value });
    }
  }
  for (const [id, element] of elements) if (element.style?.borderRadius > 0) losses.push({ elementId: id, property: "style.borderRadius", support: "Unsupported", reason: "Requires an authored 9-slice sprite or a separately supported material/shader" });
  return { schemaVersion: "1.0.0", resolvedLayout,
    provenance: { documentId: layout.documentId, designSystemId: designSystem.designSystemId, designSystemVersion: designSystem.version,
      layoutHash: uiContentHash(layout), sidecarHash: uiContentHash(sidecar), designSystemHash: uiContentHash(designSystem),
      resolvedHash: uiContentHash(resolvedLayout), bindings },
    assets, losses, validationLevel: "Static Analysis",
    limitations: ["Resolves supported normal-state properties only; no Unity asset, font, navigation or rendering inspection.", "Dimensions use reference-resolution UI units. No implicit CSS pixel or color-space conversion."] };
}

const stateNames = ["normal", "hover", "pressed", "focused", "selected", "disabled"];
const assetFields = { "style.fontAssetPath": "Font", "style.materialAssetPath": "Material" };

// V1.1 keeps legacy layout geometry separate from richer Unity presentation metadata.
function resolveUiDesign(input) {
  const { layout, designSystem, sidecar } = input;
  if (designSystem?.schemaVersion === "1.0.0" && sidecar?.schemaVersion === "1.0.0") return resolveUiDesignV1(input);
  if (designSystem?.schemaVersion !== "1.1.0" || sidecar?.schemaVersion !== "1.1.0") throw new Error("UI design/sidecar versions must match");
  keys(designSystem, ["schemaVersion","designSystemId","version","directionRef","tokens","assets","components"], "UI design system");
  keys(sidecar, ["schemaVersion","documentId","designSystemId","designSystemVersion","bindings","overrides","components","states","navigation"], "UI sidecar");
  const tokens = resolveUiTokens(designSystem.tokens), declared = designSystem.assets || {};
  if (!object(declared) || !object(designSystem.components || {}) || !object(sidecar.states || {}) || !object(sidecar.components || {})) throw new Error("UI asset/component/state maps must be objects");
  for (const [id, asset] of Object.entries(declared)) {
    if (!object(asset) || !["Sprite","Font","Material"].includes(asset.kind) || !/^[a-f0-9]{32}$/i.test(asset.guid || "") || typeof asset.assetPath !== "string" || !asset.assetPath.startsWith("Assets/") || asset.assetPath.includes("\\") || asset.assetPath.split("/").some(p=>["..",".",""].includes(p))) throw new Error(`Invalid UI asset declaration: ${id}`);
    if (asset.kind === "Sprite") {
      if (asset.border !== undefined && (!Array.isArray(asset.border) || asset.border.length !== 4 || asset.border.some(v=>!Number.isFinite(v)||v<0))) throw new Error(`Invalid 9-slice border: ${id}`);
      if (asset.pixelsPerUnit !== undefined && (!Number.isFinite(asset.pixelsPerUnit)||asset.pixelsPerUnit<=0)) throw new Error(`Invalid Sprite PPU: ${id}`);
      if (asset.filterMode !== undefined && !["Point","Bilinear","Trilinear"].includes(asset.filterMode)) throw new Error(`Invalid Sprite filter: ${id}`);
    }
    if (asset.kind === "Font" && asset.fallbackAssetIds !== undefined && (!Array.isArray(asset.fallbackAssetIds) || asset.fallbackAssetIds.some(ref=>declared[ref]?.kind!=="Font"))) throw new Error(`Invalid font fallback: ${id}`);
  }
  const fontVisiting = new Set(), fontDone = new Set();
  const visitFont = (id) => { if(fontVisiting.has(id)) throw new Error(`Cyclic font fallback: ${id}`); if(fontDone.has(id))return; fontVisiting.add(id); for(const ref of declared[id].fallbackAssetIds||[])visitFont(ref); fontVisiting.delete(id);fontDone.add(id); };
  for(const [id,asset] of Object.entries(declared))if(asset.kind==="Font")visitFont(id);
  const allElements = new Map((layout?.screens||[]).flatMap(s=>(s.elements||[]).map(e=>[e.id,e])));
  for(const map of [sidecar.components, sidecar.states, sidecar.navigation]) for(const id of Object.keys(map||{})) if(!allElements.has(id))throw new Error(`UI presentation target does not exist: ${id}`);
  for(const component of Object.values(designSystem.components||{})) {
    keys(component,["states","description"],"UI component");
    for(const [name,state] of Object.entries(component.states||{})) {if(!stateNames.includes(name))throw new Error(`Unknown UI state: ${name}`);keys(state,["bindings","overrides"],"UI component state");}
  }
  const baseDesign = { ...designSystem, schemaVersion:"1.0.0" }; delete baseDesign.components;
  // Non-Sprite declarations remain outside the legacy resolver until separately typed below.
  const mergeState = (id, state) => {
    const componentId = sidecar.components?.[id], component = componentId ? designSystem.components?.[componentId] : null;
    if(componentId && !component)throw new Error(`Missing UI component: ${componentId}`);
    const entries = [component?.states?.normal, {bindings:sidecar.bindings?.[id],overrides:sidecar.overrides?.[id]}, sidecar.states?.[id]?.normal];
    if(state!=="normal")entries.push(component?.states?.[state],sidecar.states?.[id]?.[state]);
    const merged={bindings:{},overrides:{}};
    for(const entry of entries.filter(Boolean)) {
      keys(entry,["bindings","overrides"],"UI state");
      if(!object(entry.bindings||{})||!object(entry.overrides||{}))throw new Error("UI state bindings must be objects");
      for(const [property,ref] of Object.entries(entry.bindings||{})){merged.bindings[property]=ref;delete merged.overrides[property];}
      Object.assign(merged.overrides,entry.overrides||{});
    }
    return merged;
  };
  for(const states of Object.values(sidecar.states||{})) for(const name of Object.keys(states))if(!stateNames.includes(name))throw new Error(`Unknown UI state: ${name}`);
  const normalBindings={}, normalOverrides={}, presentationElements=[];
  const extended = (id, state, merged) => {
    const extras={};
    for(const property of new Set([...Object.keys(merged.bindings),...Object.keys(merged.overrides)])) {
      if(!own(assetFields,property))continue;
      const tokenId=merged.bindings[property], token=own(merged.overrides,property)?merged.overrides[property]:tokens[tokenId];
      if(!token || token.type!=="asset")throw new Error(`UI asset property type mismatch: ${id}/${property}`);
      const assetId=resolveUiTokens({value:token}).value.value,asset=declared[assetId];
      if(asset?.kind!==assetFields[property])throw new Error(`UI asset kind mismatch: ${id}/${property}`);
      extras[property.slice(6)]={assetId,...asset,verification:"Unknown"};
      delete merged.bindings[property];delete merged.overrides[property];
    }
    return extras;
  };
  for(const [id] of allElements) {
    const normal=mergeState(id,"normal"),normalAssets=extended(id,"normal",normal);
    normalBindings[id]=normal.bindings;normalOverrides[id]=normal.overrides;
    const states={};
    for(const state of stateNames) {
      const merged=mergeState(id,state), assetRefs=extended(id,state,merged);
      const specific = state === "normal" ? [] : [designSystem.components?.[sidecar.components?.[id]]?.states?.[state], sidecar.states?.[id]?.[state]].filter(Boolean);
      if(specific.some(s=>Object.keys({...s.bindings,...s.overrides}).some(p=>!p.startsWith("style."))))throw new Error("Interaction state geometry changes are unsupported");
      const stateResult=resolveUiDesignV1({layout,designSystem:baseDesign,sidecar:{schemaVersion:"1.0.0",documentId:sidecar.documentId,designSystemId:sidecar.designSystemId,designSystemVersion:sidecar.designSystemVersion,bindings:{[id]:merged.bindings},overrides:{[id]:merged.overrides}}});
      states[state]={style:stateResult.resolvedLayout.screens.flatMap(s=>s.elements).find(e=>e.id===id).style||{},assets:assetRefs};
    }
    const navigation=sidecar.navigation?.[id]||{mode:"Automatic"};
    if(!["Automatic","Explicit","None","Horizontal","Vertical"].includes(navigation.mode))throw new Error(`Invalid navigation mode: ${id}`);
    for(const direction of ["up","down","left","right"])if(navigation[direction]&&!allElements.has(navigation[direction]))throw new Error(`Missing navigation target: ${navigation[direction]}`);
    presentationElements.push({elementId:id,componentId:sidecar.components?.[id]||null,states,assets:normalAssets,navigation});
  }
  const result=resolveUiDesignV1({layout,designSystem:baseDesign,sidecar:{schemaVersion:"1.0.0",documentId:sidecar.documentId,designSystemId:sidecar.designSystemId,designSystemVersion:sidecar.designSystemVersion,bindings:normalBindings,overrides:normalOverrides}});
  result.provenance.designSystemHash=uiContentHash(designSystem);result.provenance.sidecarHash=uiContentHash(sidecar);
  result.presentation={schemaVersion:"1.0.0",documentId:layout.documentId,elements:presentationElements,assets:structuredClone(declared)};
  result.assets=Object.entries(declared).map(([assetId,asset])=>({assetId,...asset,support:"Declared",verification:"Unknown"}));
  const requested=input.previewState||"normal";
  if(!stateNames.includes(requested))throw new Error("Unknown preview state");
  result.previewLayout=structuredClone(result.resolvedLayout);
  for(const element of result.previewLayout.screens.flatMap(s=>s.elements))Object.assign(element.style||={},presentationElements.find(e=>e.elementId===element.id).states[requested].style);
  result.limitations=["Asset existence, glyph coverage, imported Sprite settings and rendering require Unity readback.","Component states and asset/navigation contracts are delivered separately from legacy layout geometry."];
  return result;
}

return {uiContentHash, resolveUiTokens, resolveUiDesign};
})();
const merge=(() => {
const {uiContentHash}=design;
// REQ-AINVIL2-UI-001: three-way planning and guarded document application; no disk/Unity writes or inferred bindings.
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const equal = (a, b) => uiContentHash(a ?? null) === uiContentHash(b ?? null);
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function flatten(value, prefix = "", output = Object.create(null)) {
  for (const [key, item] of Object.entries(value)) {
    if (key === "id" && !prefix) continue;
    const property = prefix ? `${prefix}.${key}` : key;
    if (object(item) && Object.keys(item).length) flatten(item, property, output);
    else output[property] = structuredClone(item);
  }
  return output;
}

function createUiMergeSnapshot({ layout, provenance = null, unityRefs = {} }) {
  if (!layout?.documentId || !Array.isArray(layout.screens)) throw new Error("UI layout required for merge snapshot");
  if (provenance && (provenance.documentId !== layout.documentId || provenance.resolvedHash !== uiContentHash(layout))) throw new Error("UI snapshot provenance does not match resolved layout");
  const elements = layout.screens.flatMap((screen) => screen.elements.map((element) => ({
    id: element.id, properties: { ...flatten(element), screenId: screen.id },
    bindings: Object.fromEntries((provenance?.bindings || []).filter((b) => b.elementId === element.id).map((b) => [b.property, { tokenId: b.tokenId, origin: b.origin }])),
    unityRef: unityRefs[element.id] ?? null
  })));
  const snapshot = { schemaVersion: "1.0.0", documentId: layout.documentId, elements,
    layoutHash: uiContentHash(layout), provenanceHash: provenance ? uiContentHash(provenance) : null,
    structure: { ...layout, screens: layout.screens.map(({ elements, ...screen }) => screen) },
    structureHash: uiContentHash({ ...layout, screens: layout.screens.map(({ elements, ...screen }) => screen) }) };
  snapshot.snapshotId = uiContentHash(snapshot); validate(snapshot); return snapshot;
}

// Guarded pure application: caller must persist the returned documents and synchronize separately.
function applyUiMergePlan({ layout, sidecar, baseSnapshot, authoringSnapshot, unitySnapshot, plan, resolutions = {}, expectedLayoutHash }) {
  const currentHash=uiContentHash(layout);
  if(!expectedLayoutHash || expectedLayoutHash!==currentHash || authoringSnapshot.layoutHash!==currentHash)throw new Error("UI merge source changed; regenerate the plan");
  const actual=planUiRoundTripMerge({baseSnapshot,authoringSnapshot,unitySnapshot});
  if(uiContentHash(plan)!==uiContentHash(actual))throw new Error("UI merge plan changed; regenerate the plan");
  if(sidecar.documentId!==layout.documentId)throw new Error("UI merge sidecar document mismatch");
  const output=structuredClone(layout),updatedSidecar=structuredClone(sidecar),applied=[];
  const records=[baseSnapshot,authoringSnapshot,unitySnapshot].map(s=>new Map(s.elements.map(e=>[e.id,e])));
  const choose=(key)=>{const choice=resolutions[key];if(!["Base","Authoring","Unity"].includes(choice))throw new Error(`Resolve UI merge conflict: ${key}`);return ["Base","Authoring","Unity"].indexOf(choice);};
  const find=(id)=>output.screens.flatMap(s=>s.elements).find(e=>e.id===id);
  const write=(element,path,value)=>{const parts=path.split(".");if(parts.some(p=>["__proto__","prototype","constructor"].includes(p))||parts.length>8)throw new Error("Unsafe UI property path");let dest=element;for(const part of parts.slice(0,-1)){if(!object(dest[part]))dest[part]={};dest=dest[part];}dest[parts.at(-1)]=structuredClone(value);};
  const override=(id,path,value)=>{
    if(!path.startsWith("style.")&&!path.startsWith("rect."))return;
    const field=path.split(".")[1],type=/Color$/.test(field)?"color":field==="opacity"?"number":field==="spriteAssetPath"?null:"dimension";
    if(!type){if(updatedSidecar.bindings?.[id])delete updatedSidecar.bindings[id][path];if(updatedSidecar.overrides?.[id])delete updatedSidecar.overrides[id][path];return;}updatedSidecar.overrides||={};updatedSidecar.overrides[id]||={};
    updatedSidecar.overrides[id][path]={type,value,...(type==="dimension"?{unit:"ui"}:{})};
  };
  const applyProperty=(id,path,value,origin)=>{const element=find(id);if(!element)throw new Error(`UI merge target missing: ${id}`);if(path==="screenId"){const from=output.screens.find(s=>s.elements.includes(element)),to=output.screens.find(s=>s.id===value);if(!to)throw new Error("Chosen UI screen is missing");from.elements=from.elements.filter(e=>e!==element);to.elements.push(element);}else write(element,path,value);if(origin!=="Authoring")override(id,path,value);applied.push({elementId:id,property:path,origin});};
  for(const change of actual.changes)applyProperty(change.elementId,change.property,change.value,change.kind==="UnityOverride"?"Unity":"Authoring");
  for(const conflict of actual.conflicts){
    const key=conflict.elementId?`${conflict.elementId}:${conflict.property||"$element"}`:"$document",selected=choose(key);
    if(!conflict.elementId){
      const source=[baseSnapshot,authoringSnapshot,unitySnapshot][selected].structure;if(!source)throw new Error("Snapshot lacks document metadata; recapture it");
      const old=new Map(output.screens.map(s=>[s.id,s.elements]));for(const k of Object.keys(output))if(k!=="screens")delete output[k];
      Object.assign(output,structuredClone(source));output.screens=source.screens.map(s=>({...structuredClone(s),elements:old.get(s.id)||[]}));continue;
    }
    if(conflict.property){const record=records[selected].get(conflict.elementId);if(!record||!own(record.properties,conflict.property))throw new Error(`Chosen property is unobserved: ${key}`);applyProperty(conflict.elementId,conflict.property,record.properties[conflict.property],selected===2?"Unity":selected===0?"Base":"Authoring");continue;}
    const record=records[selected].get(conflict.elementId);
    for(const screen of output.screens)screen.elements=screen.elements.filter(e=>e.id!==conflict.elementId);
    if(!record){delete updatedSidecar.bindings?.[conflict.elementId];delete updatedSidecar.overrides?.[conflict.elementId];delete updatedSidecar.components?.[conflict.elementId];delete updatedSidecar.states?.[conflict.elementId];delete updatedSidecar.navigation?.[conflict.elementId];continue;}
    const element={id:record.id};for(const [path,value]of Object.entries(record.properties))if(path!=="screenId")write(element,path,value);
    if(selected!==1)for(const [path,value]of Object.entries(record.properties))override(record.id,path,value);
    const screen=output.screens.find(s=>s.id===record.properties.screenId);if(!screen)throw new Error(`Chosen element screen is missing: ${record.properties.screenId}`);screen.elements.push(element);
    applied.push({elementId:record.id,origin:["Base","Authoring","Unity"][selected],kind:conflict.kind});
  }
  const ids=new Set(),screenIds=new Set(output.screens.map(s=>s.id));
  for(const screen of output.screens)for(const element of screen.elements){if(ids.has(element.id))throw new Error("Merged UI duplicate identity");ids.add(element.id);if(!element.rect||!["x","y","width","height"].every(k=>Number.isFinite(element.rect[k]))||element.rect.width<8||element.rect.height<8)throw new Error("Merged UI rectangle invalid");}
  for(const screen of output.screens)for(const element of screen.elements){const visited=new Set([element.id]);let parent=element.parentId;while(parent){const p=screen.elements.find(e=>e.id===parent);if(!p||visited.has(parent))throw new Error("Merged UI parent missing or cyclic");visited.add(parent);parent=p.parentId;}if(element.interaction?.action==="Navigate"&&!screenIds.has(element.interaction.targetScreenId))throw new Error("Merged UI navigation missing");}
  return {schemaVersion:"1.0.0",layout:output,sidecar:updatedSidecar,applied:true,persisted:false,changes:applied,sourceHash:currentHash,resultHash:uiContentHash(output),losses:actual.losses,limitations:["Pure document application; Unity and disk are unchanged. Capture a new synchronized base only after actual synchronization."]};
}

function validate(snapshot) {
  if (snapshot?.schemaVersion !== "1.0.0" || !snapshot.documentId || !Array.isArray(snapshot.elements)) throw new Error("Invalid UI merge snapshot");
  const { snapshotId, ...content } = snapshot;
  if (snapshotId !== uiContentHash(content)) throw new Error("UI merge snapshot integrity mismatch");
  const ids = new Set();
  for (const element of snapshot.elements) {
    if (typeof element.id !== "string" || !element.id || ids.has(element.id) || !object(element.properties) || !object(element.bindings)) throw new Error("UI snapshot requires unique element IDs, properties and explicit bindings");
    ids.add(element.id);
  }
}

function sameValue(property, a, b) {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 1e-6;
  if (/Color$/.test(property) && typeof a === "string" && typeof b === "string") {
    const color = (v) => /^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(v) ? v.toUpperCase() + (v.length === 7 ? "FF" : "") : v;
    return color(a) === color(b);
  }
  return equal(a, b);
}

function planUiRoundTripMerge({ baseSnapshot, authoringSnapshot, unitySnapshot }) {
  for (const snapshot of [baseSnapshot, authoringSnapshot, unitySnapshot]) validate(snapshot);
  if (![authoringSnapshot, unitySnapshot].every((s) => s.documentId === baseSnapshot.documentId)) throw new Error("Cannot merge different UI documents");
  const maps = [baseSnapshot, authoringSnapshot, unitySnapshot].map((s) => new Map(s.elements.map((e) => [e.id, e])));
  const [base, author, unity] = maps, changes = [], conflicts = [], losses = [];
  if (authoringSnapshot.structureHash !== baseSnapshot.structureHash || unitySnapshot.structureHash !== baseSnapshot.structureHash) conflicts.push({ kind: "DocumentStructureChanged", reason: "Screen/document metadata requires a separate structural merge" });
  for (const id of new Set(maps.flatMap((m) => [...m.keys()]))) {
    const b = base.get(id), a = author.get(id), u = unity.get(id);
    if (!b) { conflicts.push({ elementId: id, kind: a && u ? "AddedIdentityCollision" : "ElementAdded", reason: "Confirm stable identity and hierarchy before adding" }); continue; }
    if (!a || !u) { conflicts.push({ elementId: id, kind: "ElementMissing", missingFrom: !a && !u ? "Both" : !a ? "Authoring" : "Unity", reason: "Confirm deletion intent; preserve base" }); continue; }
    if (b.unityRef && (!equal(b.unityRef, u.unityRef) || a.unityRef && !equal(b.unityRef, a.unityRef))) { conflicts.push({ elementId: id, kind: "ObjectIdentityChanged" }); continue; }
    for (const property of new Set([...Object.keys(b.properties), ...Object.keys(a.properties), ...Object.keys(u.properties), ...Object.keys(b.bindings), ...Object.keys(a.bindings)])) {
      if (!own(u.properties, property)) { losses.push({ elementId: id, property, kind: "UnityPropertyUnobserved", reason: "Missing property is not deletion proof" }); continue; }
      if (!own(a.properties, property)) { conflicts.push({ elementId: id, property, kind: "AuthoringPropertyRemoved" }); continue; }
      const authorChanged = !sameValue(property, a.properties[property], b.properties[property]) || !equal(a.bindings[property], b.bindings[property]);
      const unityChanged = !sameValue(property, u.properties[property], b.properties[property]);
      if (!authorChanged && !unityChanged) continue;
      const structural = ["screenId", "parentId", "type"].includes(property);
      if (structural || authorChanged && unityChanged && !sameValue(property, a.properties[property], u.properties[property])) {
        conflicts.push({ elementId: id, property, kind: structural ? "HierarchyChanged" : "ConcurrentPropertyChange", base: b.properties[property] ?? null, authoring: a.properties[property], unity: u.properties[property] });
      } else if (unityChanged && !authorChanged) {
        changes.push({ elementId: id, property, kind: "UnityOverride", value: u.properties[property], previousBinding: a.bindings[property] ?? null, origin: "Unity", bindingInferred: false });
      } else {
        changes.push({ elementId: id, property, kind: unityChanged ? "Converged" : "AuthoringChange", value: a.properties[property], binding: a.bindings[property] ?? null, bindingInferred: false });
      }
    }
  }
  return { schemaVersion: "1.0.0", documentId: baseSnapshot.documentId, baseSnapshotId: baseSnapshot.snapshotId, authoringSnapshotId: authoringSnapshot.snapshotId, unitySnapshotId: unitySnapshot.snapshotId,
    status: conflicts.length ? "NeedsResolution" : "Proposed", changes, conflicts, losses, applied: false,
    limitations: ["Element-property proposal only; does not modify layout, tokens or Unity.", "Unity identity and property coverage depend on caller snapshots; no live readback performed."] };
}

return {createUiMergeSnapshot, planUiRoundTripMerge, applyUiMergePlan};
})();
const ux=(() => {
const {uiContentHash,resolveUiDesign}=design;
// REQ-UI-DATA-001/003/005/006: pure authoring, diagnostics and bounded changes. No model or image calls.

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
function uiAuthoringHash(bundle) {
  return uiContentHash(Object.fromEntries(["layout", "designSystem", "sidecar", "ux", "profile"].filter(k => bundle[k] !== undefined).map(k => [k, bundle[k]])));
}
function createUiUx(documentId) { return { schemaVersion: "1.0.0", documentId, elements: {} }; }

function validateUiAuthoring(bundle) {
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

function resolveUiAuthoring(bundle) { validateUiAuthoring(bundle); return bundle.designSystem ? resolveUiDesign(bundle).resolvedLayout : structuredClone(bundle.layout); }
const outside = (r, p, t = 0.5) => r.x < p.x - t || r.y < p.y - t || r.x + r.width > p.x + p.width + t || r.y + r.height > p.y + p.height + t;
const intersects = (a, b) => Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x) > 0.5 && Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y) > 0.5;

function diagnoseUi(bundle, observation = null) {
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
function applyUiPatch(bundle,patch){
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
function undoUiPatch(bundle,undo){if(undo?.expectedBaseHash!==uiAuthoringHash(bundle))throw new Error("Undo source changed");validateUiAuthoring(undo.bundle);return structuredClone(undo.bundle);}

function uiRepairContext(bundle,report,{maxChars=12000,maxFindings=12}={}){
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
function runUiRepairSequence(bundle,{patches,maxIterations=3}={}){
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

function createUiDiagnosticCache(maxEntries=16){
  if(!Number.isInteger(maxEntries)||maxEntries<1||maxEntries>64)throw new Error("Invalid diagnostic cache capacity");
  const cache=new Map();
  return {inspect(bundle,observation=null){validateUiAuthoring(bundle);if(observation)plain(observation);const key=uiContentHash({source:uiAuthoringHash(bundle),observation:observation?{...observation,observedAt:null}:null,ruleVersion:"1.0.0"});
    if(cache.has(key))return {...structuredClone(cache.get(key)),cacheHit:true};const result=diagnoseUi(bundle,observation);if(cache.size>=maxEntries)cache.delete(cache.keys().next().value);cache.set(key,structuredClone(result));return {...result,cacheHit:false};},clear(){cache.clear();}};
}

const uiPatterns=Object.freeze([
  {id:"inventory.detail",name:"Inventory and selected details",tags:["inventory","pointer","gamepad","slots","인벤토리","장비"],source:{game:"Minecraft",url:"https://www.minecraft.net/en-us/article/minecraft-controls"},reason:"Stable item slots and a separate frequent-use selection; the detail panel is an AInvil adaptation.",avoid:"Not a substitute for a spatial equipment puzzle.",roles:["itemSlot","detail","primaryAction"]},
  {id:"hud.quickbar",name:"Resource and quickbar",tags:["hud","action","keyboard","gamepad","퀵바","자원"],source:{game:"Minecraft",url:"https://www.minecraft.net/en-us/article/minecraft-controls"},reason:"Stable quick selection slots; resource meter styling must follow the project.",avoid:"Avoid permanently showing unused controls.",roles:["resource","itemSlot"]},
  {id:"settings.navigation",name:"Settings with contextual help",tags:["settings","navigation","gamepad","keyboard","설정","탐색"],source:{game:"God of War Ragnarök",url:"https://www.playstation.com/en-us/games/god-of-war-ragnarok/accessibility/"},reason:"Configurable controls and accessible help; this template is a composition proposal, not a replica.",avoid:"Do not hide consequential settings behind unlabeled icons.",roles:["navigation","help"]}
]);
function searchUiPatterns(query=""){const words=String(query).toLowerCase().split(/\s+/).filter(Boolean);return uiPatterns.map(p=>({...p,score:words.reduce((n,w)=>n+Number(`${p.id} ${p.name} ${p.tags.join(" ")}`.toLowerCase().includes(w)),0)})).filter(p=>!words.length||p.score).sort((a,b)=>b.score-a.score);}
function insertUiPattern(bundle,{patternId,screenId,prefix}){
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

return {uiAuthoringHash, createUiUx, validateUiAuthoring, resolveUiAuthoring, diagnoseUi, applyUiPatch, undoUiPatch, uiRepairContext, runUiRepairSequence, createUiDiagnosticCache, uiPatterns, searchUiPatterns, insertUiPattern};
})();
window.AInvilUiContracts={...design,...merge,...ux};
})();
