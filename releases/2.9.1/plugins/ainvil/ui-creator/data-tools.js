/* Data-first authoring. Works offline; Unity operations require the same-origin local host. */
(() => {
  "use strict";
  const core=window.AInvilUiContracts,editor=window.AInvilUiEditor;
  const button=document.createElement("button");button.textContent="UI diagnostics";button.id="open-ui-data";
  document.querySelector(".toolbar").append(button);
  const dialog=document.createElement("dialog");dialog.id="ui-data-dialog";
  dialog.innerHTML=`<div class="design-dialog-head"><div><h2>UI diagnostics & Unity data</h2><p>Inspect layout data, edit intent and sync measured values. No screenshots or model calls.</p></div><button id="close-ui-data">Close</button></div>
    <div class="design-actions"><button id="run-ui-diagnostics">Run checks</button><button id="export-ui-context">Export repair context</button><button id="export-ui-bundle">Export bundle</button><button id="undo-ui-patch" disabled>Undo patch</button></div>
    <output id="ui-data-status" class="design-report" aria-live="polite">Not checked.</output>
    <div class="design-editors"><section><h3>Selected element intent</h3><p id="ui-intent-target">Select an element on the artboard.</p>
    <label>Role<select id="ui-intent-role">${["none","primaryAction","secondaryAction","resource","itemSlot","detail","navigation","help"].map(v=>`<option>${v}</option>`).join("")}</select></label>
    <label>Content role<select id="ui-intent-content">${["none","actionLabel","value","explanation","consequence","optionalHelp"].map(v=>`<option>${v}</option>`).join("")}</select></label>
    <label>Decision group<input id="ui-intent-group"></label><label>Action reference<input id="ui-intent-action"></label><label>Expected feedback<input id="ui-intent-feedback"></label>
    <label>Required states (comma separated)<input id="ui-intent-states" placeholder="normal,focused,disabled"></label><button id="save-ui-intent">Save selected intent</button>
    <h3>Project profile</h3><p>Direction metadata records a declaration. Document contents still need review.</p><textarea id="ui-profile-json" aria-label="Project design profile"></textarea><button id="save-ui-profile">Save profile</button>
    <h3>Project document</h3><label>Project-relative path<input id="ui-bundle-path" value="ui-authoring.ui-bundle.json"></label><label class="check"><input id="create-ui-document" type="checkbox">Create new document</label><div class="design-actions"><button id="load-ui-document">Load document</button><button id="save-ui-document">Save document</button></div><p id="ui-document-status">Local host required. Existing documents must be loaded before saving.</p>
    <h3>Game patterns</h3><label>Search<input id="ui-pattern-query" placeholder="inventory / hud / gamepad"></label><select id="ui-pattern-select" aria-label="Pattern"></select><p id="ui-pattern-reason"></p><button id="insert-ui-pattern">Insert in active screen</button></section>
    <section><h3>Findings</h3><div id="ui-findings"></div><h3>Typed patch</h3><p>Preview first, then apply. Text changes preserve meaning only after your review.</p>
    <textarea id="ui-patch-json" aria-label="Typed UI patch"></textarea><div class="design-actions"><button id="preview-ui-patch">Preview changes</button><button id="apply-ui-patch" disabled>Apply patch</button></div><pre id="ui-patch-preview"></pre>
    <h3>Unity connection</h3><label>Generated root<input id="ui-root-path" value="/Canvas/AInvilUI"></label><div class="design-actions"><button id="connect-ui-unity">Connect</button><button id="observe-ui-unity">Read Unity</button><button id="sync-ui-unity">Apply & read back</button></div>
    <label class="check"><input id="create-ui-root" type="checkbox">Create a new generated root</label><label class="check"><input id="rebuild-ui-root" type="checkbox">Allow structural rebuild of this generated root</label>
    <p id="ui-unity-status">Offline mode. Start serve-ui-creator.mjs to connect; file import/export remains available.</p><p>Unity data is measured separately from authoring values. Actual gameplay input, visual quality and player understanding remain unverified.</p></section></div>`;
  document.body.append(dialog);
  const $=id=>dialog.querySelector(`#${id}`);
  let report=null,observation=null,unityReadback=null,token=null,previewPatch=null,undo=null,busy=false,loadedDocument=null;
  const diagnosticCache=core.createUiDiagnosticCache();
  const status=(message,error=false)=>{$("ui-data-status").textContent=message;editor.setStatus(message,error);};
  const guard=fn=>async()=>{try{await fn();}catch(e){status(e.message,true);}};
  const download=(name,value)=>{const a=document.createElement("a"),url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  const bundle=()=>editor.getBundle();
  function findings(){
    const host=$("ui-findings");host.replaceChildren();if(!report)return;
    for(const f of report.findings){const row=document.createElement("button");row.className="ui-finding";row.textContent=`${f.severity} · ${f.ruleId}: ${f.message} ${f.elementIds.join(", ")}`;row.addEventListener("click",()=>{if(f.elementIds[0])editor.select(f.elementIds[0]);});host.append(row);}
  }
  function inspect(){
    const b=bundle(),matching=observation?.authoringHash===core.uiAuthoringHash(b)?observation:null;
    report=diagnosticCache.inspect(b,matching);findings();
    status(`${report.summary.Error} errors · ${report.summary.Warning} warnings · ${report.summary.Review} suggestions · ${report.summary.Unknown} unmeasured. ${matching?"Unity measurement included.":"Authoring checks only; Unity observation absent or stale."} Model calls: 0 · images: 0.`);
    return report;
  }
  function intent(){const id=editor.selected(),b=bundle(),meta=b.ux?.elements?.[id]||{};$("ui-intent-target").textContent=id||"Select an element on the artboard.";
    for(const [input,key] of [["role","role"],["content","contentRole"],["group","group"],["action","actionRef"],["feedback","expectedFeedback"]])$("ui-intent-"+input).value=meta[key]||(["role","content"].includes(input)?"none":"");
    $("ui-intent-states").value=(meta.requiredStates||[]).join(",");
  }
  function patterns(){const list=core.searchUiPatterns($("ui-pattern-query").value),select=$("ui-pattern-select");select.replaceChildren();for(const p of list){const o=document.createElement("option");o.value=p.id;o.textContent=p.name;select.append(o);}patternReason();}
  function patternReason(){const p=core.uiPatterns.find(p=>p.id===$("ui-pattern-select").value),host=$("ui-pattern-reason");host.replaceChildren();if(!p)return;host.append(document.createTextNode(p.reason+" "+p.avoid+" "));const link=document.createElement("a");link.href=p.source.url;link.textContent=p.source.game;link.target="_blank";link.rel="noreferrer";host.append(link);}
  async function api(action,data={}){
    if(!token)throw new Error("Connect to the local Creator host first");
    if(busy)throw new Error("Wait for the active Unity operation");busy=true;
    try{const response=await fetch(`/api/${action}`,{method:"POST",headers:{"content-type":"application/json","x-ainvil-token":token},body:JSON.stringify(data),signal:AbortSignal.timeout(35000)});const result=await response.json();if(!response.ok)throw new Error(result.error||"Unity request failed");return result;}finally{busy=false;}
  }
  button.addEventListener("click",guard(()=>{intent();$("ui-profile-json").value=JSON.stringify(bundle().profile||{schemaVersion:"1.0.0",input:["pointer","keyboard"]},null,2);patterns();inspect();dialog.showModal();}));
  $("close-ui-data").onclick=()=>dialog.close();
  $("run-ui-diagnostics").onclick=guard(inspect);
  $("save-ui-intent").onclick=guard(()=>{const b=bundle(),id=editor.selected();if(!id)throw new Error("Select an element first");b.ux||=core.createUiUx(b.layout.documentId);b.ux.elements[id]={...(b.ux.elements[id]||{}),role:$("ui-intent-role").value,contentRole:$("ui-intent-content").value,group:$("ui-intent-group").value,actionRef:$("ui-intent-action").value,expectedFeedback:$("ui-intent-feedback").value,requiredStates:$("ui-intent-states").value.split(",").map(s=>s.trim()).filter(Boolean)};editor.setBundle(b);inspect();});
  $("save-ui-profile").onclick=guard(()=>{const b=bundle();b.profile=JSON.parse($("ui-profile-json").value);editor.setBundle(b);inspect();});
  $("load-ui-document").onclick=guard(async()=>{const result=await api("load",{relativePath:$("ui-bundle-path").value});editor.setBundle(result.bundle);loadedDocument={relativePath:result.relativePath,fileHash:result.fileHash};observation=null;unityReadback=null;undo=null;$("create-ui-document").checked=false;$("ui-document-status").textContent=`Loaded ${result.relativePath}. Unity must be read separately.`;$("ui-profile-json").value=JSON.stringify(bundle().profile||{schemaVersion:"1.0.0"},null,2);inspect();});
  $("save-ui-document").onclick=guard(async()=>{const relativePath=$("ui-bundle-path").value,create=$("create-ui-document").checked,b=bundle();if(!create&&loadedDocument?.relativePath!==relativePath)throw new Error("Load this document before overwriting it");const result=await api("save",{relativePath,bundle:b,create,expectedFileHash:create?undefined:loadedDocument.fileHash});loadedDocument={relativePath,fileHash:result.fileHash};$("create-ui-document").checked=false;$("ui-document-status").textContent=`Saved ${relativePath}. ${result.sourceHash===core.uiAuthoringHash(bundle())?"Current authoring persisted.":"Authoring changed during save; save again."}`;});
  $("export-ui-context").onclick=guard(async()=>{const result=core.uiRepairContext(bundle(),inspect());if(result.status!=="Ready")throw new Error(`Context exceeds budget (${result.requiredChars} chars); narrow the findings.`);if(token){result.direction=await api("direction",{profile:bundle().profile,maxChars:4000});if(JSON.stringify(result).length>12000)throw new Error("Direction plus repair context exceeds 12000 characters; split the request.");}download("ui-repair-context.json",result);});
  $("export-ui-bundle").onclick=guard(()=>download("ui-authoring-bundle.json",bundle()));
  $("ui-pattern-query").oninput=patterns;$("ui-pattern-select").onchange=patternReason;
  $("insert-ui-pattern").onclick=guard(()=>{const result=core.insertUiPattern(bundle(),{patternId:$("ui-pattern-select").value,screenId:editor.screen(),prefix:`PATTERN-${Date.now().toString(36)}`});editor.setBundle(result.bundle);inspect();status(result.remaining.join(" "));});
  $("preview-ui-patch").onclick=guard(()=>{const patch=JSON.parse($("ui-patch-json").value),result=core.applyUiPatch(bundle(),patch);previewPatch=patch;$("ui-patch-preview").textContent=JSON.stringify({changes:result.changes,resultSummary:result.diagnostics.summary},null,2);$("apply-ui-patch").disabled=false;});
  $("apply-ui-patch").onclick=guard(()=>{if(!previewPatch)throw new Error("Preview a patch first");const result=core.applyUiPatch(bundle(),previewPatch);undo=result.undo;editor.setBundle(result.bundle);$("undo-ui-patch").disabled=false;$("apply-ui-patch").disabled=true;previewPatch=null;inspect();});
  $("undo-ui-patch").onclick=guard(()=>{editor.setBundle(core.undoUiPatch(bundle(),undo));undo=null;$("undo-ui-patch").disabled=true;inspect();});
  $("connect-ui-unity").onclick=guard(async()=>{if(location.protocol==="file:")throw new Error("Open the URL printed by: node plugins/ainvil/scripts/serve-ui-creator.mjs --project <Unity project>");token=null;unityReadback=null;observation=null;const response=await fetch("/api/session");if(!response.ok)throw new Error("Open this editor through serve-ui-creator.mjs");const session=await response.json();token=session.token;const connected=await api("status");$("ui-unity-status").textContent=`Connected: ${connected.projectRoot}. Read Unity before updating an existing root.`;});
  $("observe-ui-unity").onclick=guard(async()=>{const result=await api("observe",{rootPath:$("ui-root-path").value});unityReadback=result;observation=result.observation;
    const b=bundle();if(b.designSystem){const textarea=document.querySelector("#unity-export-json");textarea.value=JSON.stringify(result,null,2);}
    $("ui-unity-status").textContent=`Read ${observation.elements.length} elements · ${observation.mode}. Source match: ${observation.authoringHash===core.uiAuthoringHash(b)}. Existing merge controls can compare this export.`;inspect();});
  $("sync-ui-unity").onclick=guard(async()=>{
    const b=bundle(),sourceHash=core.uiAuthoringHash(b),create=$("create-ui-root").checked;
    if(!create&&!unityReadback)throw new Error("Read Unity first and review any concurrent edits");
    // Existing Base/Authoring/Unity comparison protects against overwriting Unity-only edits.
    if(!create&&b.baseSnapshot){const author=core.createUiMergeSnapshot({layout:core.resolveUiAuthoring(b),unityRefs:unityReadback.unityRefs});const current=core.createUiMergeSnapshot({layout:unityReadback.layout,unityRefs:unityReadback.unityRefs});const plan=core.planUiRoundTripMerge({baseSnapshot:b.baseSnapshot,authoringSnapshot:author,unitySnapshot:current});if(plan.conflicts.length||plan.changes.some(c=>c.kind==="UnityOverride"))throw new Error("Unity has concurrent/independent edits. Use Design system → Compare Unity export and resolve them first.");}
    else if(!create)throw new Error("Import a verified synchronization base or explicitly create a new root; an existing root cannot be overwritten without a base.");
    const result=await api("synchronize",{bundle:b,rootPath:$("ui-root-path").value,create,replaceStructure:$("rebuild-ui-root").checked,expectedRevision:create?undefined:unityReadback.observation.revision,expectedSessionId:create?undefined:unityReadback.observation.sessionId});
    unityReadback=result;observation=result.observation;
    if(core.uiAuthoringHash(bundle())!==sourceHash)throw new Error("Authoring changed during synchronization. Readback retained; no new local base was captured.");
    if(!result.synchronized)throw new Error(`Applied but postconditions differ; base unchanged: ${result.postconditionErrors.join("; ")}`);
    const updated=bundle();updated.baseSnapshot=result.baseSnapshot;editor.setBundle(updated);$("create-ui-root").checked=false;$("rebuild-ui-root").checked=false;
    $("ui-unity-status").textContent=`${result.application} · readback verified · base captured. Runtime input and visual quality are not verified.`;inspect();
  });
  window.addEventListener("ainvil-ui-change",()=>{if(dialog.open){intent();if(report&&report.sourceHash!==core.uiAuthoringHash(bundle()))$("ui-data-status").textContent="Authoring changed. Run checks again; previous measurements and patches may be stale.";}});
})();
