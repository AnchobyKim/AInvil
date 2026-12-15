// REQ-AINVIL2-TOKEN-001 / UI-001: pure sidecar resolution without Unity/filesystem claims.
import { uiSha256 } from "./ui-sha256.mjs";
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

export function uiContentHash(value) {
  const sorted = (v) => Array.isArray(v) ? v.map(sorted) : object(v)
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
  return uiSha256(JSON.stringify(sorted(value)));
}

export function resolveUiTokens(tokens) {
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
export function resolveUiDesign(input) {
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
