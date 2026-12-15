// REQ-AINVIL2-UI-001: three-way planning and guarded document application; no disk/Unity writes or inferred bindings.
import { uiContentHash } from "./ui-design-system.mjs";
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

export function createUiMergeSnapshot({ layout, provenance = null, unityRefs = {} }) {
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
export function applyUiMergePlan({ layout, sidecar, baseSnapshot, authoringSnapshot, unitySnapshot, plan, resolutions = {}, expectedLayoutHash }) {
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

export function planUiRoundTripMerge({ baseSnapshot, authoringSnapshot, unitySnapshot }) {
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
