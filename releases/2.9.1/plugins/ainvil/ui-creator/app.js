(() => {
  "use strict";

  const STORAGE_KEY = "ainvil.dynamic-ui-creator.v1";
  const MIN_SIZE = 8;
  const HANDLE_DIRECTIONS = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  const TYPE_DEFAULTS = {
    Panel: { width: 520, height: 300, text: "", backgroundColor: "#24314f", textColor: "#ffffff", fontSize: 28 },
    Image: { width: 220, height: 180, text: "", backgroundColor: "#3b4a68", textColor: "#ffffff", fontSize: 24 },
    Text: { width: 360, height: 70, text: "Text", backgroundColor: "#00000000", textColor: "#ffffff", fontSize: 36 },
    Button: { width: 260, height: 76, text: "Button", backgroundColor: "#3264d6", textColor: "#ffffff", fontSize: 28 },
    Toggle: { width: 260, height: 64, text: "Toggle", backgroundColor: "#26344f", textColor: "#ffffff", fontSize: 26 },
    Slider: { width: 360, height: 54, text: "", backgroundColor: "#26344f", textColor: "#ffffff", fontSize: 22 },
    InputField: { width: 360, height: 64, text: "Enter text", backgroundColor: "#18233b", textColor: "#ffffff", fontSize: 24 },
    Dropdown: { width: 360, height: 64, text: "Option A", backgroundColor: "#18233b", textColor: "#ffffff", fontSize: 24 },
    ScrollView: { width: 520, height: 320, text: "Scroll content", backgroundColor: "#18233b", textColor: "#ffffff", fontSize: 24 }
  };

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const deepClone = (value) => JSON.parse(JSON.stringify(value));
  const makeId = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const defaultLayout = () => ({
    schemaVersion: "1.1.0",
    documentId: "UI-LAYOUT-SAMPLE",
    name: "AInvil UI Sample",
    featureIds: ["FEAT-AINVIL-UI-001"],
    requirementIds: ["REQ-AINVIL-UI-002"],
    taskIds: ["TASK-AINVIL-UI-002"],
    acceptanceIds: ["AC-AINVIL-UI-001", "AC-AINVIL-UI-002"],
    target: { width: 1920, height: 1080, scaleMode: "ScaleWithScreenSize", matchWidthOrHeight: 0.5, uiFramework: "uGUI-TMP", safeAreaInsets: { left: 64, right: 64, top: 40, bottom: 40 } },
    initialScreenId: "UI-SCREEN-MAIN",
    screens: [
      {
        id: "UI-SCREEN-MAIN",
        name: "Main Menu",
        kind: "Screen",
        unityScene: "MainMenu",
        backgroundColor: "#10182c",
        elements: [
          element("UI-ELEMENT-TITLE", "Title", "Text", 120, 90, 720, 100, { text: "AInvil Adventure", fontSize: 52, backgroundColor: "#00000000" }),
          element("UI-ELEMENT-START", "Start Button", "Button", 120, 260, 360, 92, { text: "Start", interaction: { trigger: "Click", action: "Navigate", targetScreenId: "UI-SCREEN-HUD", targetElementId: "", value: "" } }),
          element("UI-ELEMENT-OPTIONS", "Options Button", "Button", 120, 380, 360, 92, { text: "Toggle Help", backgroundColor: "#3b4b73", interaction: { trigger: "Click", action: "ToggleVisibility", targetScreenId: "", targetElementId: "UI-ELEMENT-HELP", value: "" } }),
          element("UI-ELEMENT-HELP", "Help Panel", "Panel", 1040, 180, 650, 430, { backgroundColor: "#24314fe6", zIndex: 4 }),
          element("UI-ELEMENT-HELP-TEXT", "Help Text", "Text", 48, 46, 550, 160, { parentId: "UI-ELEMENT-HELP", text: "Select an element to inspect it.\nDrag to move and use handles to resize.", fontSize: 28, backgroundColor: "#00000000", zIndex: 5 })
        ]
      },
      {
        id: "UI-SCREEN-HUD",
        name: "Gameplay HUD",
        kind: "Screen",
        unityScene: "Gameplay",
        backgroundColor: "#17233b",
        elements: [
          element("UI-ELEMENT-HUD-TITLE", "HUD Title", "Text", 54, 40, 480, 68, { text: "Recovery Job", fontSize: 38, backgroundColor: "#00000000" }),
          element("UI-ELEMENT-PROGRESS", "Progress", "Text", 54, 118, 480, 58, { text: "Recovered: 0 / 3", fontSize: 28, backgroundColor: "#00000080" }),
          element("UI-ELEMENT-BACK", "Back Button", "Button", 1600, 48, 230, 68, { text: "Main Menu", fontSize: 24, interaction: { trigger: "Click", action: "Navigate", targetScreenId: "UI-SCREEN-MAIN", targetElementId: "", value: "" } })
        ]
      }
    ]
  });

  function element(id, name, type, x, y, width, height, options = {}) {
    const defaults = TYPE_DEFAULTS[type];
    return {
      id, name, type,
      parentId: options.parentId ?? null,
      zIndex: options.zIndex ?? 0,
      visible: options.visible ?? true,
      interactable: options.interactable ?? true,
      rect: { x, y, width, height, anchorMin: { x: 0, y: 1 }, anchorMax: { x: 0, y: 1 }, pivot: { x: 0, y: 1 } },
      style: {
        backgroundColor: options.backgroundColor ?? defaults.backgroundColor,
        textColor: options.textColor ?? defaults.textColor,
        fontSize: options.fontSize ?? defaults.fontSize,
        opacity: options.opacity ?? 1,
        borderRadius: options.borderRadius ?? (type === "Button" ? 12 : 4),
        spriteAssetPath: options.spriteAssetPath ?? ""
      },
      responsive: { anchorPreset: options.anchorPreset ?? "TopLeft", constrainToSafeArea: options.constrainToSafeArea ?? false },
      content: { text: options.text ?? defaults.text, checked: options.checked ?? false, value: options.value ?? 0.5, min: options.min ?? 0, max: options.max ?? 1, options: options.options ?? ["Option A", "Option B", "Option C"] },
      interaction: options.interaction ?? { trigger: "None", action: "None", targetScreenId: "", targetElementId: "", value: "" },
      requirementIds: [],
      acceptanceIds: []
    };
  }

  let layout = loadStoredLayout() || defaultLayout();
  let activeScreenId = layout.initialScreenId || layout.screens[0].id;
  let selectedElementId = null;
  let zoom = 0.5;
  let previewSize = null;
  let preview = false;
  let pointerOperation = null;
  let previewState = new Map();
  let designBundle = null;
  try { designBundle = JSON.parse(localStorage.getItem(`${STORAGE_KEY}.design`) || "null"); } catch {}
  if (designBundle?.sidecar?.documentId !== layout.documentId) designBundle = null;
  let resolvedDesign = null;
  let mergeContext = null;
  let authoringExtras = {};
  try { authoringExtras = JSON.parse(localStorage.getItem(`${STORAGE_KEY}.ux`) || "{}"); } catch {}
  if((authoringExtras.documentId || authoringExtras.ux?.documentId) !== layout.documentId) authoringExtras = {};

  const artboard = $("#artboard");
  const screenList = $("#screen-list");
  const layerList = $("#layer-list");
  const inspectorForm = $("#inspector-form");
  const elementFields = $("#element-fields");
  const fileInput = $("#file-input");

  function loadStoredLayout() {
    try {
      const value = localStorage.getItem(STORAGE_KEY);
      return value ? normalizeLayout(JSON.parse(value)) : null;
    } catch { return null; }
  }

  function normalizeLayout(value) {
    if (!value || !Array.isArray(value.screens) || !value.target) throw new Error("Invalid UI Layout document.");
    value.schemaVersion = "1.1.0";
    value.target.safeAreaInsets ||= { left: 0, right: 0, top: 0, bottom: 0 };
    value.initialScreenId ||= value.screens[0]?.id;
    value.screens.forEach((screen) => {
      screen.kind ||= "Screen";
      screen.backgroundColor ||= "#10182c";
      screen.elements ||= [];
      screen.elements.forEach((item) => {
        item.parentId ??= null;
        item.zIndex ??= 0;
        item.visible ??= true;
        item.interactable ??= true;
        item.rect.anchorMin ||= { x: 0, y: 1 };
        item.rect.anchorMax ||= { x: 0, y: 1 };
        item.rect.pivot ||= { x: 0, y: 1 };
        item.responsive ||= { anchorPreset: inferAnchorPreset(item.rect), constrainToSafeArea: false };
        item.responsive.anchorPreset ||= "TopLeft";
        item.responsive.constrainToSafeArea ??= false;
        item.style ||= {};
        item.style.backgroundColor ||= TYPE_DEFAULTS[item.type]?.backgroundColor || "#24314f";
        item.style.textColor ||= "#ffffff";
        item.style.fontSize ??= TYPE_DEFAULTS[item.type]?.fontSize || 24;
        item.style.opacity ??= 1;
        item.style.borderRadius ??= 4;
        item.style.spriteAssetPath ||= "";
        item.content ||= { text: "", checked: false };
        item.content.checked ??= false;
        item.content.value ??= 0.5;
        item.content.min ??= 0;
        item.content.max ??= 1;
        item.content.options ||= ["Option A", "Option B", "Option C"];
        item.interaction ||= { trigger: "None", action: "None", targetScreenId: "", targetElementId: "", value: "" };
        item.requirementIds ||= [];
        item.acceptanceIds ||= [];
      });
    });
    return value;
  }

  function activeScreen() { return layout.screens.find((screen) => screen.id === activeScreenId) || layout.screens[0]; }
  function selectedElement() { return activeScreen()?.elements.find((item) => item.id === selectedElementId) || null; }
  function findElement(id) {
    for (const screen of layout.screens) {
      const found = screen.elements.find((item) => item.id === id);
      if (found) return { screen, element: found };
    }
    return null;
  }

  function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
    localStorage.setItem(`${STORAGE_KEY}.design`, JSON.stringify(designBundle));
    authoringExtras.documentId = layout.documentId;
    localStorage.setItem(`${STORAGE_KEY}.ux`, JSON.stringify(authoringExtras));
    $("#document-name").textContent = layout.name;
  }

  function setStatus(message, isError = false) {
    const status = $("#status");
    status.textContent = message;
    status.style.color = isError ? "#ef8892" : "";
  }

  function renderAll() {
    if (!activeScreen()) activeScreenId = layout.screens[0]?.id;
    if (!selectedElement()) selectedElementId = null;
    try {
      resolvedDesign = designBundle ? window.AInvilUiContracts.resolveUiDesign({layout, ...designBundle, previewState: $("#design-preview-state").value}) : null;
      if (resolvedDesign) $("#design-report").textContent = `${designBundle.designSystem.designSystemId} · ${resolvedDesign.provenance.bindings.length} normal bindings · ${resolvedDesign.assets.length} declared assets · ${resolvedDesign.losses.length} conversion warnings. Unity rendering and input are not verified.`;
    } catch (error) { resolvedDesign = null; $("#design-report").textContent = error.message; }
    renderScreens();
    renderArtboard();
    renderLayers();
    renderInspector();
    save();
    window.dispatchEvent(new Event("ainvil-ui-change"));
  }

  function renderScreens() {
    screenList.replaceChildren();
    layout.screens.forEach((screen) => {
      const button = document.createElement("button");
      button.className = `stack-item${screen.id === activeScreenId ? " active" : ""}`;
      button.innerHTML = `<span>${escapeHtml(screen.name)}</span><small>${screen.kind}</small>`;
      button.addEventListener("click", () => switchScreen(screen.id));
      screenList.append(button);
    });
  }

  function renderArtboard() {
    const screen = activeScreen();
    if (!screen) return;
    artboard.replaceChildren();
    const viewport = currentViewport();
    artboard.style.width = `${viewport.width * zoom}px`;
    artboard.style.height = `${viewport.height * zoom}px`;
    artboard.style.background = screen.backgroundColor;
    if ($("#show-safe-area").checked) {
      const safe = safeAreaForViewport(viewport);
      const guide = document.createElement("div");
      guide.className = "safe-area-guide";
      Object.assign(guide.style, { left: `${safe.left * zoom}px`, top: `${safe.top * zoom}px`, width: `${safe.width * zoom}px`, height: `${safe.height * zoom}px` });
      artboard.append(guide);
    }
    const rootElements = screen.elements.filter((item) => !item.parentId || !screen.elements.some((parent) => parent.id === item.parentId));
    rootElements.sort(byLayer).forEach((item) => artboard.append(renderElement(item, screen)));
    updateSelectionSummary();
  }

  function renderElement(item, screen) {
    const node = document.createElement("div");
    node.className = `ui-element type-${item.type.toLowerCase()}${item.id === selectedElementId && !preview ? " selected" : ""}${preview && item.interactable ? " preview-interactive" : ""}`;
    node.dataset.elementId = item.id;
    applyElementStyle(node, item);

    const content = document.createElement("div");
    content.className = "element-content";
    content.textContent = previewValue(item.id, "text", item.content.text || item.name);
    node.append(content);
    if (preview) renderPreviewControl(item, content, node);

    screen.elements.filter((child) => child.parentId === item.id).sort(byLayer).forEach((child) => node.append(renderElement(child, screen)));

    if (item.id === selectedElementId && !preview) {
      const tag = document.createElement("span");
      tag.className = "selection-tag";
      tag.textContent = `${item.name} · ${round(item.rect.width)} × ${round(item.rect.height)} · (${round(item.rect.x)}, ${round(item.rect.y)})`;
      node.append(tag);
      HANDLE_DIRECTIONS.forEach((direction) => {
        const handle = document.createElement("span");
        handle.className = "resize-handle";
        handle.dataset.dir = direction;
        handle.addEventListener("pointerdown", (event) => startPointerOperation(event, item, "resize", direction));
        node.append(handle);
      });
    }

    node.addEventListener("pointerdown", (event) => {
      if (preview) return;
      event.stopPropagation();
      selectedElementId = item.id;
      renderAll();
      const refreshed = artboard.querySelector(`[data-element-id="${cssEscape(item.id)}"]`);
      if (refreshed) startPointerOperation(event, item, "move", null, refreshed);
    });
    node.addEventListener("click", (event) => {
      if (!preview) return;
      if (["Toggle", "Slider", "InputField", "Dropdown"].includes(item.type)) return;
      event.stopPropagation();
      runInteraction(item);
    });
    return node;
  }

  function applyElementStyle(node, item) {
    const styled = resolvedDesign?.previewLayout?.screens.flatMap(screen => screen.elements).find(element => element.id === item.id)
      || resolvedDesign?.resolvedLayout?.screens.flatMap(screen => screen.elements).find(element => element.id === item.id);
    if (styled) item = styled;
    const value = previewState.get(item.id) || {};
    const isVisible = value.visible ?? item.visible;
    node.style.display = isVisible ? "flex" : "none";
    const resolved = resolveResponsiveRect(item);
    node.style.left = `${resolved.x * zoom}px`;
    node.style.top = `${resolved.y * zoom}px`;
    node.style.width = `${resolved.width * zoom}px`;
    node.style.height = `${resolved.height * zoom}px`;
    node.style.zIndex = item.zIndex;
    node.style.background = item.style.backgroundColor;
    node.style.color = item.style.textColor;
    node.style.fontSize = `${item.style.fontSize * zoom}px`;
    node.style.opacity = item.style.opacity;
    node.style.pointerEvents = (value.interactable ?? item.interactable) ? "" : "none";
    node.style.borderRadius = `${item.style.borderRadius * zoom}px`;
    if (item.style.spriteAssetPath && item.type === "Image") {
      node.title = `Unity sprite: ${item.style.spriteAssetPath}`;
    }
  }

  function renderPreviewControl(item, content, node) {
    if (item.type === "Toggle") {
      const control = document.createElement("input");
      control.type = "checkbox";
      control.checked = Boolean(previewValue(item.id, "value", item.content.checked));
      control.setAttribute("aria-label", item.name);
      control.addEventListener("click", (event) => event.stopPropagation());
      control.addEventListener("change", (event) => { previewState.set(item.id, { ...(previewState.get(item.id) || {}), value: control.checked }); runInteraction(item, control.checked); event.stopPropagation(); });
      content.textContent = "";
      content.append(control, document.createTextNode(item.content.text || item.name));
    } else if (item.type === "Slider") {
      const control = document.createElement("input");
      Object.assign(control, { type: "range", min: item.content.min, max: item.content.max, step: "any", value: previewValue(item.id, "value", item.content.value) });
      control.setAttribute("aria-label", item.name);
      control.addEventListener("input", (event) => { const value = Number(control.value); previewState.set(item.id, { ...(previewState.get(item.id) || {}), value }); runInteraction(item, value); event.stopPropagation(); });
      content.textContent = "";
      content.append(control);
    } else if (item.type === "InputField") {
      const control = document.createElement("input");
      control.type = "text";
      control.value = previewValue(item.id, "text", item.content.text || "");
      control.setAttribute("aria-label", item.name);
      control.addEventListener("click", (event) => event.stopPropagation());
      control.addEventListener("change", (event) => { previewState.set(item.id, { ...(previewState.get(item.id) || {}), text: control.value }); runInteraction(item, control.value); event.stopPropagation(); });
      content.textContent = "";
      content.append(control);
    } else if (item.type === "Dropdown") {
      const control = document.createElement("select");
      (item.content.options || []).forEach((label, index) => control.add(new Option(label, String(index))));
      control.value = String(previewValue(item.id, "value", item.content.value || 0));
      control.setAttribute("aria-label", item.name);
      control.addEventListener("click", (event) => event.stopPropagation());
      control.addEventListener("change", (event) => { const value = Number(control.value); previewState.set(item.id, { ...(previewState.get(item.id) || {}), value }); runInteraction(item, value); event.stopPropagation(); });
      content.textContent = "";
      content.append(control);
    }
  }

  function renderLayers() {
    layerList.replaceChildren();
    const screen = activeScreen();
    [...screen.elements].sort((a, b) => b.zIndex - a.zIndex).forEach((item) => {
      const button = document.createElement("button");
      button.className = `stack-item${item.id === selectedElementId ? " active" : ""}`;
      button.innerHTML = `<span><span class="layer-icon">${typeIcon(item.type)}</span>${escapeHtml(item.name)}</span><small>${item.zIndex}</small>`;
      button.addEventListener("click", () => { selectedElementId = item.id; renderAll(); });
      layerList.append(button);
    });
  }

  function renderInspector() {
    $("[data-document-field='name']").value = layout.name;
    $("[data-target-field='width']").value = layout.target.width;
    $("[data-target-field='height']").value = layout.target.height;
    $$('[data-safe-field]').forEach((input) => setInputValue(input, layout.target.safeAreaInsets[input.dataset.safeField]));
    const item = selectedElement();
    elementFields.disabled = !item || preview;
    if (!item) return;

    fillSelect($("[data-field='parentId']"), [{ value: "", label: "Screen root" }, ...activeScreen().elements.filter((candidate) => candidate.id !== item.id && !isDescendant(candidate.id, item.id)).map((candidate) => ({ value: candidate.id, label: candidate.name }))], item.parentId || "");
    fillSelect($("[data-interaction-field='targetScreenId']"), [{ value: "", label: "None" }, ...layout.screens.map((screen) => ({ value: screen.id, label: screen.name }))], item.interaction.targetScreenId || "");
    fillSelect($("[data-interaction-field='targetElementId']"), [{ value: "", label: "None" }, ...layout.screens.flatMap((screen) => screen.elements.map((candidate) => ({ value: candidate.id, label: `${screen.name} / ${candidate.name}` })))], item.interaction.targetElementId || "");

    $$('[data-field]').forEach((input) => setInputValue(input, item[input.dataset.field]));
    $$('[data-rect-field]').forEach((input) => setInputValue(input, item.rect[input.dataset.rectField]));
    $$('[data-style-field]').forEach((input) => setInputValue(input, normalizeColorForInput(item.style[input.dataset.styleField], input.type)));
    $$('[data-content-field]').forEach((input) => setInputValue(input, item.content[input.dataset.contentField]));
    $$('[data-responsive-field]').forEach((input) => setInputValue(input, item.responsive[input.dataset.responsiveField]));
    $$('[data-interaction-field]').forEach((input) => setInputValue(input, item.interaction[input.dataset.interactionField] ?? ""));
  }

  function fillSelect(select, options, selected) {
    select.replaceChildren(...options.map(({ value, label }) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      option.selected = value === selected;
      return option;
    }));
  }

  function setInputValue(input, value) {
    if (input.type === "checkbox") input.checked = Boolean(value);
    else input.value = value ?? "";
  }

  function currentViewport() {
    return previewSize || { width: layout.target.width, height: layout.target.height, safe: false };
  }

  function safeAreaForViewport(viewport) {
    const source = layout.target.safeAreaInsets || {};
    const scaleX = viewport.width / layout.target.width;
    const scaleY = viewport.height / layout.target.height;
    const boost = viewport.safe ? 1.5 : 1;
    const left = (source.left || 0) * scaleX * boost;
    const right = (source.right || 0) * scaleX * boost;
    const top = (source.top || 0) * scaleY;
    const bottom = (source.bottom || 0) * scaleY;
    return { left, right, top, bottom, width: Math.max(0, viewport.width - left - right), height: Math.max(0, viewport.height - top - bottom) };
  }

  function resolveResponsiveRect(item) {
    const parent = item.parentId ? activeScreen().elements.find((candidate) => candidate.id === item.parentId) : null;
    const parentReference = parent ? { width: parent.rect.width, height: parent.rect.height } : { width: layout.target.width, height: layout.target.height };
    const viewport = currentViewport();
    const parentPreview = parent ? resolveResponsiveRect(parent) : { width: viewport.width, height: viewport.height };
    const dx = parentPreview.width - parentReference.width;
    const dy = parentPreview.height - parentReference.height;
    const preset = item.responsive?.anchorPreset || "TopLeft";
    const result = { ...item.rect };
    if (["Top", "Center", "Bottom"].includes(preset)) result.x += dx / 2;
    if (["TopRight", "Right", "BottomRight"].includes(preset)) result.x += dx;
    if (["Left", "Center", "Right"].includes(preset)) result.y += dy / 2;
    if (["BottomLeft", "Bottom", "BottomRight"].includes(preset)) result.y += dy;
    if (["StretchHorizontal", "StretchAll"].includes(preset)) result.width = Math.max(MIN_SIZE, result.width + dx);
    if (["StretchVertical", "StretchAll"].includes(preset)) result.height = Math.max(MIN_SIZE, result.height + dy);
    if (!parent && item.responsive?.constrainToSafeArea) {
      const safe = safeAreaForViewport(viewport);
      result.x = Math.max(safe.left, Math.min(result.x, safe.left + safe.width - result.width));
      result.y = Math.max(safe.top, Math.min(result.y, safe.top + safe.height - result.height));
    }
    return result;
  }

  function inferAnchorPreset(rect) {
    const min = rect?.anchorMin || { x: 0, y: 1 };
    const max = rect?.anchorMax || min;
    if (min.x === 0 && max.x === 1 && min.y === 0 && max.y === 1) return "StretchAll";
    if (min.x === 0 && max.x === 1) return "StretchHorizontal";
    if (min.y === 0 && max.y === 1) return "StretchVertical";
    const x = min.x < .25 ? "Left" : min.x > .75 ? "Right" : "";
    const y = min.y > .75 ? "Top" : min.y < .25 ? "Bottom" : "";
    return `${y}${x}` || "Center";
  }

  function applyAnchorPreset(item) {
    const preset = item.responsive.anchorPreset;
    const anchors = {
      TopLeft: [0, 1, 0, 1, 0, 1], Top: [.5, 1, .5, 1, .5, 1], TopRight: [1, 1, 1, 1, 1, 1],
      Left: [0, .5, 0, .5, 0, .5], Center: [.5, .5, .5, .5, .5, .5], Right: [1, .5, 1, .5, 1, .5],
      BottomLeft: [0, 0, 0, 0, 0, 0], Bottom: [.5, 0, .5, 0, .5, 0], BottomRight: [1, 0, 1, 0, 1, 0],
      StretchHorizontal: [0, 1, 1, 1, 0, 1], StretchVertical: [0, 0, 0, 1, 0, 1], StretchAll: [0, 0, 1, 1, 0, 1]
    }[preset] || [0, 1, 0, 1, 0, 1];
    item.rect.anchorMin = { x: anchors[0], y: anchors[1] };
    item.rect.anchorMax = { x: anchors[2], y: anchors[3] };
    item.rect.pivot = { x: anchors[4], y: anchors[5] };
  }

  function startPointerOperation(event, item, kind, direction, targetNode = event.currentTarget.closest(".ui-element")) {
    if (preview || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    pointerOperation = {
      item,
      kind,
      direction,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      rect: { ...item.rect },
      targetNode
    };
    targetNode?.setPointerCapture?.(event.pointerId);
  }

  function movePointer(event) {
    const op = pointerOperation;
    if (!op || op.pointerId !== event.pointerId) return;
    const dx = (event.clientX - op.startX) / zoom;
    const dy = (event.clientY - op.startY) / zoom;
    const rect = op.item.rect;
    if (op.kind === "move") {
      rect.x = round(op.rect.x + dx);
      rect.y = round(op.rect.y + dy);
    } else {
      resizeRect(rect, op.rect, dx, dy, op.direction);
    }
    if(designBundle){
      designBundle.sidecar.overrides||={};designBundle.sidecar.overrides[op.item.id]||={};
      for(const field of op.kind==="move"?["x","y"]:["x","y","width","height"])designBundle.sidecar.overrides[op.item.id][`rect.${field}`]={type:"dimension",value:rect[field],unit:"ui"};
      resolvedDesign=window.AInvilUiContracts.resolveUiDesign({layout,...designBundle,previewState:$("#design-preview-state").value});
    }
    renderArtboard();
    renderInspector();
    save();
  }

  function endPointer(event) {
    if (!pointerOperation || pointerOperation.pointerId !== event.pointerId) return;
    pointerOperation.targetNode?.releasePointerCapture?.(event.pointerId);
    pointerOperation = null;
    renderAll();
  }

  function resizeRect(target, start, dx, dy, direction) {
    let { x, y, width, height } = start;
    if (direction.includes("e")) width = Math.max(MIN_SIZE, start.width + dx);
    if (direction.includes("s")) height = Math.max(MIN_SIZE, start.height + dy);
    if (direction.includes("w")) {
      const nextWidth = Math.max(MIN_SIZE, start.width - dx);
      x = start.x + (start.width - nextWidth);
      width = nextWidth;
    }
    if (direction.includes("n")) {
      const nextHeight = Math.max(MIN_SIZE, start.height - dy);
      y = start.y + (start.height - nextHeight);
      height = nextHeight;
    }
    Object.assign(target, { x: round(x), y: round(y), width: round(width), height: round(height) });
  }

  function addElement(type) {
    if (preview) return;
    const defaults = TYPE_DEFAULTS[type];
    const screen = activeScreen();
    const item = element(makeId("UI-ELEMENT"), `${type} ${screen.elements.length + 1}`, type, 120 + screen.elements.length * 16, 120 + screen.elements.length * 16, defaults.width, defaults.height, { text: defaults.text });
    item.zIndex = Math.max(-1, ...screen.elements.map((candidate) => candidate.zIndex)) + 1;
    screen.elements.push(item);
    selectedElementId = item.id;
    renderAll();
    setStatus(`${type} added.`);
  }

  function addScreen() {
    const index = layout.screens.length + 1;
    const screen = { id: makeId("UI-SCREEN"), name: `Screen ${index}`, kind: "Screen", unityScene: "", backgroundColor: "#10182c", elements: [] };
    layout.screens.push(screen);
    activeScreenId = screen.id;
    selectedElementId = null;
    renderAll();
  }

  function switchScreen(id) {
    activeScreenId = id;
    selectedElementId = null;
    previewState.clear();
    renderAll();
  }

  function deleteSelected() {
    const item = selectedElement();
    if (!item) return;
    const descendants = collectDescendants(item.id);
    if (designBundle) for (const id of [item.id, ...descendants]) for (const key of ["bindings","overrides","components","states","navigation"]) if (designBundle.sidecar[key]) delete designBundle.sidecar[key][id];
    if (designBundle?.sidecar.navigation) for (const nav of Object.values(designBundle.sidecar.navigation)) for (const direction of ["up","down","left","right"]) if (nav[direction]===item.id || descendants.has(nav[direction])) delete nav[direction];
    if(authoringExtras.ux) {
      const removed=new Set([item.id,...descendants]);for(const id of removed)delete authoringExtras.ux.elements[id];
      for(const meta of Object.values(authoringExtras.ux.elements))if(meta.allowedOverlap)meta.allowedOverlap=meta.allowedOverlap.filter(id=>!removed.has(id));
    }
    activeScreen().elements = activeScreen().elements.filter((candidate) => candidate.id !== item.id && !descendants.has(candidate.id));
    selectedElementId = null;
    renderAll();
    setStatus(`${item.name} deleted.`);
  }

  function duplicateSelected() {
    const item = selectedElement();
    if (!item) return;
    const copy = deepClone(item);
    copy.id = makeId("UI-ELEMENT");
    copy.name = `${item.name} Copy`;
    copy.rect.x += 24;
    copy.rect.y += 24;
    copy.parentId = item.parentId;
    copy.zIndex += 1;
    activeScreen().elements.push(copy);
    if (designBundle) for (const key of ["bindings","overrides","components","states","navigation"]) if (designBundle.sidecar[key]?.[item.id]) designBundle.sidecar[key][copy.id]=deepClone(designBundle.sidecar[key][item.id]);
    if(authoringExtras.ux?.elements[item.id])authoringExtras.ux.elements[copy.id]=deepClone(authoringExtras.ux.elements[item.id]);
    selectedElementId = copy.id;
    renderAll();
  }

  function changeLayer(delta) {
    const item = selectedElement();
    if (!item) return;
    item.zIndex += delta;
    renderAll();
  }

  function runInteraction(item, runtimeValue) {
    if (!item.interactable) return;
    const interaction = item.interaction || {};
    switch (interaction.action) {
      case "Navigate":
        if (layout.screens.some((screen) => screen.id === interaction.targetScreenId)) {
          activeScreenId = interaction.targetScreenId;
          previewState.clear();
          renderAll();
          setStatus(`Preview navigated to ${activeScreen().name}.`);
        }
        break;
      case "ToggleVisibility": updatePreview(interaction.targetElementId, (value, target) => ({ ...value, visible: !(value.visible ?? target.visible) })); break;
      case "SetVisible": updatePreview(interaction.targetElementId, (value) => ({ ...value, visible: true })); break;
      case "SetHidden": updatePreview(interaction.targetElementId, (value) => ({ ...value, visible: false })); break;
      case "SetText": updatePreview(interaction.targetElementId, (value) => ({ ...value, text: String((interaction.value === "" ? runtimeValue : interaction.value) ?? "") })); break;
      case "SetValue": updatePreview(interaction.targetElementId, (value) => ({ ...value, value: runtimeValue ?? interaction.value })); break;
      case "SetInteractable": updatePreview(interaction.targetElementId, (value) => ({ ...value, interactable: String(interaction.value).toLowerCase() !== "false" })); break;
      default: setStatus(`${item.name} has no preview action.`);
    }
  }

  function updatePreview(targetId, updater) {
    const target = findElement(targetId)?.element;
    if (!target) { setStatus(`Interaction target not found: ${targetId}`, true); return; }
    previewState.set(targetId, updater(previewState.get(targetId) || {}, target));
    renderArtboard();
  }

  function previewValue(id, key, fallback) { return previewState.get(id)?.[key] ?? fallback; }

  function togglePreview() {
    preview = !preview;
    previewState.clear();
    selectedElementId = preview ? null : selectedElementId;
    document.body.classList.toggle("preview-mode", preview);
    $("#toggle-preview").textContent = preview ? "Exit preview" : "Preview";
    $("#toggle-preview").setAttribute("aria-pressed", String(preview));
    $("#mode-label").textContent = preview ? "Preview mode" : "Edit mode";
    renderAll();
  }

  function validateLayout(candidate = layout) {
    const errors = [];
    if (!["1.0.0", "1.1.0"].includes(candidate.schemaVersion)) errors.push("schemaVersion must be 1.0.0 or 1.1.0.");
    if (!candidate.target || candidate.target.width < 320 || candidate.target.height < 240) errors.push("Target resolution is invalid.");
    if (!Array.isArray(candidate.screens) || candidate.screens.length === 0) errors.push("At least one screen is required.");
    const screenIds = new Set();
    const elementIds = new Set();
    candidate.screens?.forEach((screen) => {
      if (!screen.id || screenIds.has(screen.id)) errors.push(`Duplicate or empty screen ID: ${screen.id || "<empty>"}.`);
      screenIds.add(screen.id);
      screen.elements?.forEach((item) => {
        if (!item.id || elementIds.has(item.id)) errors.push(`Duplicate or empty element ID: ${item.id || "<empty>"}.`);
        elementIds.add(item.id);
        if (!item.rect || item.rect.width < MIN_SIZE || item.rect.height < MIN_SIZE) errors.push(`${item.id}: invalid rectangle.`);
        if (!Object.hasOwn(TYPE_DEFAULTS, item.type)) errors.push(`${item.id}: unsupported type ${item.type}.`);
      });
    });
    candidate.screens?.forEach((screen) => screen.elements?.forEach((item) => {
      if (item.parentId && !elementIds.has(item.parentId)) errors.push(`${item.id}: parent ${item.parentId} does not exist.`);
      if (item.interaction?.action === "Navigate" && !screenIds.has(item.interaction.targetScreenId)) errors.push(`${item.id}: target screen ${item.interaction.targetScreenId} does not exist.`);
      if (["ToggleVisibility", "SetVisible", "SetHidden", "SetText", "SetValue", "SetInteractable"].includes(item.interaction?.action) && !elementIds.has(item.interaction.targetElementId)) errors.push(`${item.id}: target element ${item.interaction.targetElementId} does not exist.`);
    }));
    if (candidate.initialScreenId && !screenIds.has(candidate.initialScreenId)) errors.push("initialScreenId does not exist.");
    return errors;
  }

  function exportJson() {
    const errors = validateLayout();
    if (errors.length) { setStatus(errors[0], true); alert(errors.join("\n")); return; }
    download(`${slug(layout.name)}.ui-layout.json`, JSON.stringify(layout, null, 2), "application/json");
    setStatus("UI Layout JSON exported.");
  }

  function exportMarkdown() {
    const safe = layout.target.safeAreaInsets;
    const lines = [`# UI Spec: ${layout.name}`, "", "## Display Contract", "", `- Schema: ${layout.schemaVersion}`, `- Reference resolution: ${layout.target.width} x ${layout.target.height}`, `- Scale mode: ${layout.target.scaleMode}`, `- UI framework: ${layout.target.uiFramework}`, `- Safe area insets (L/R/T/B): ${safe.left}/${safe.right}/${safe.top}/${safe.bottom}`, "", "## Screens", "", "| ID | Name | Kind | Unity Scene |", "| --- | --- | --- | --- |"];
    layout.screens.forEach((screen) => lines.push(`| ${screen.id} | ${screen.name} | ${screen.kind} | ${screen.unityScene || ""} |`));
    lines.push("", "## Elements", "", "| Screen | ID | Parent | Type | Name | X | Y | Width | Height | Anchor | Safe | Z | Text |", "| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- | ---: | --- |");
    layout.screens.forEach((screen) => screen.elements.forEach((item) => lines.push(`| ${screen.id} | ${item.id} | ${item.parentId || ""} | ${item.type} | ${item.name} | ${item.rect.x} | ${item.rect.y} | ${item.rect.width} | ${item.rect.height} | ${item.responsive.anchorPreset} | ${item.responsive.constrainToSafeArea} | ${item.zIndex} | ${(item.content.text || "").replaceAll("|", "\\|")} |`)));
    lines.push("", "## Interactions", "", "| Source | Trigger | Action | Target Screen | Target Element | Value |", "| --- | --- | --- | --- | --- | --- |");
    layout.screens.forEach((screen) => screen.elements.filter((item) => item.interaction?.action && item.interaction.action !== "None").forEach((item) => lines.push(`| ${item.id} | ${item.interaction.trigger} | ${item.interaction.action} | ${item.interaction.targetScreenId || ""} | ${item.interaction.targetElementId || ""} | ${item.interaction.value ?? ""} |`)));
    download(`${slug(layout.name)}.ui-spec.md`, lines.join("\n"), "text/markdown");
    setStatus("Markdown UI Spec exported.");
  }

  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function importFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = JSON.parse(reader.result);
        const retained = imported.designSystem ? imported : imported.sourceDesign || imported;
        const candidate = normalizeLayout(imported.layout || imported);
        const errors = validateLayout(candidate);
        if (errors.length) throw new Error(errors.join("\n"));
        layout = candidate;
        authoringExtras = {documentId:layout.documentId,...(retained.ux?{ux:retained.ux}:{}),...(retained.profile?{profile:retained.profile}:{}),...(!retained.designSystem&&retained.baseSnapshot?{baseSnapshot:retained.baseSnapshot}:{})};
        if (retained.designSystem && retained.sidecar) designBundle = {designSystem:retained.designSystem,sidecar:retained.sidecar,baseSnapshot:retained.baseSnapshot||null};
        else if (designBundle?.sidecar?.documentId !== layout.documentId) designBundle = null;
        activeScreenId = layout.initialScreenId || layout.screens[0].id;
        selectedElementId = null;
        preview = false;
        renderAll();
        setStatus(`${file.name} imported.`);
      } catch (error) {
        setStatus(error.message, true);
        alert(`Import failed:\n${error.message}`);
      }
    };
    reader.readAsText(file);
  }

  function collectDescendants(parentId, result = new Set()) {
    activeScreen().elements.filter((item) => item.parentId === parentId).forEach((item) => { result.add(item.id); collectDescendants(item.id, result); });
    return result;
  }

  function isDescendant(candidateId, parentId) { return collectDescendants(parentId).has(candidateId); }
  function byLayer(a, b) { return a.zIndex - b.zIndex; }
  function round(value) { return Math.round(value * 10) / 10; }
  function slug(value) { return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "ui-layout"; }
  function typeIcon(type) { return ({ Panel: "▣", Image: "◇", Text: "T", Button: "▰", Toggle: "☑", Slider: "↔", InputField: "I", Dropdown: "▾", ScrollView: "↕" })[type] || "•"; }
  function escapeHtml(value) { return String(value).replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]); }
  function cssEscape(value) { return window.CSS?.escape ? CSS.escape(value) : value.replace(/["\\]/g, "\\$&"); }
  function normalizeColorForInput(value, type) { return type === "color" && /^#[0-9a-f]{8}$/i.test(value || "") ? value.slice(0, 7) : value; }

  function designJson() {
    $("#design-system-json").value = JSON.stringify(designBundle?.designSystem || {}, null, 2);
    $("#design-sidecar-json").value = JSON.stringify(designBundle?.sidecar || {}, null, 2);
  }
  function createDesign() {
    const first = selectedElement() || layout.screens.flatMap(screen=>screen.elements).find(item=>item.type==="Button") || layout.screens[0].elements[0];
    designBundle = {designSystem:{schemaVersion:"1.1.0",designSystemId:`DS-${layout.documentId}`,version:"0.1.0",directionRef:"docs/ui/art-direction.md",tokens:{},assets:{},components:{}},
      sidecar:{schemaVersion:"1.1.0",documentId:layout.documentId,designSystemId:`DS-${layout.documentId}`,designSystemVersion:"0.1.0",bindings:{},overrides:{},components:{},states:{},navigation:{}}};
    if(first) {
      designBundle.designSystem.tokens["action.background"]={type:"color",value:first.style.backgroundColor};
      designBundle.designSystem.tokens["action.text"]={type:"color",value:first.style.textColor};
      designBundle.designSystem.tokens["action.font"]={type:"dimension",value:first.style.fontSize,unit:"ui"};
      designBundle.designSystem.components.action={states:{normal:{bindings:{"style.backgroundColor":"action.background","style.textColor":"action.text","style.fontSize":"action.font"}},focused:{bindings:{"style.backgroundColor":"action.background"}}}};
      designBundle.sidecar.components[first.id]="action";
    }
    designJson();renderAll();
  }
  function applyDesignJson() {
    try {
      const candidate={...designBundle,designSystem:JSON.parse($("#design-system-json").value),sidecar:JSON.parse($("#design-sidecar-json").value)};
      window.AInvilUiContracts.resolveUiDesign({layout,...candidate});
      designBundle=candidate;mergeContext=null;renderAll();setStatus("Project design rules applied. Source tokens and explicit overrides are preserved.");
    } catch(error){$("#design-report").textContent=error.message;setStatus(error.message,true);}
  }
  function exportDesign(unity=false) {
    try {
      if(!designBundle)throw new Error("Create or import a design system first.");
      const resolved=window.AInvilUiContracts.resolveUiDesign({layout,...designBundle});
      const result=unity?{layout:resolved.resolvedLayout,presentation:resolved.presentation,provenance:resolved.provenance,...designBundle,layout:resolved.resolvedLayout,
        ...(mergeContext?.unityExport?.layoutHash?{expectedUnityLayoutHash:mergeContext.unityExport.layoutHash}:{})}:{layout,...designBundle,...authoringExtras};
      download(`${slug(layout.name)}.${unity?"unity-request":"authoring-bundle"}.json`,JSON.stringify(result,null,2),"application/json");
      setStatus(unity?"Unity request exported; pass its fields to unity_apply_ui_layout.":"Authoring bundle exported.");
    } catch(error){setStatus(error.message,true);}
  }
  function captureUiBase() {
    try {
      if(!$("#confirm-synchronized").checked)throw new Error("Confirm actual synchronization before recording a base.");
      if(!designBundle)throw new Error("Create or import a design system first.");
      const result=window.AInvilUiContracts.resolveUiDesign({layout,...designBundle});
      designBundle.baseSnapshot=window.AInvilUiContracts.createUiMergeSnapshot({layout:result.resolvedLayout,provenance:result.provenance});
      $("#confirm-synchronized").checked=false;save();setStatus("Synchronization base recorded by user confirmation; no runtime validation claimed.");
    }catch(error){setStatus(error.message,true);}
  }
  function planUiMerge() {
    try {
      if(!designBundle?.baseSnapshot)throw new Error("A last synchronized base is required.");
      const unityExport=JSON.parse($("#unity-export-json").value),unityLayout=unityExport.layout||unityExport;
      const author=window.AInvilUiContracts.resolveUiDesign({layout,...designBundle});
      const authoringSnapshot=window.AInvilUiContracts.createUiMergeSnapshot({layout:author.resolvedLayout,provenance:author.provenance});
      const unitySnapshot=window.AInvilUiContracts.createUiMergeSnapshot({layout:unityLayout,unityRefs:unityExport.unityRefs||{}});
      const plan=window.AInvilUiContracts.planUiRoundTripMerge({baseSnapshot:designBundle.baseSnapshot,authoringSnapshot,unitySnapshot});
      mergeContext={author,authoringSnapshot,unitySnapshot,plan,unityExport};
      const host=$("#ui-merge-conflicts");host.replaceChildren();
      const summary=document.createElement("p");summary.textContent=`${plan.changes.length} independent changes, ${plan.conflicts.length} conflicts, ${plan.losses.length} unobserved properties.`;host.append(summary);
      for(const conflict of plan.conflicts){const key=conflict.elementId?`${conflict.elementId}:${conflict.property||"$element"}`:"$document";const label=document.createElement("label");label.textContent=`${key} — ${conflict.kind}`;const select=document.createElement("select");select.dataset.mergeKey=key;for(const choice of ["","Base","Authoring","Unity"]){const option=document.createElement("option");option.value=choice;option.textContent=choice||"Choose a source";select.append(option);}label.append(select);host.append(label);}
      $("#apply-ui-merge").disabled=false;
    }catch(error){mergeContext=null;$("#apply-ui-merge").disabled=true;setStatus(error.message,true);}
  }
  function applyUiMerge() {
    try {
      if(!mergeContext)throw new Error("Compare a Unity export first.");
      const current=window.AInvilUiContracts.resolveUiDesign({layout,...designBundle});
      const resolutions=Object.fromEntries($$("[data-merge-key]").map(input=>[input.dataset.mergeKey,input.value]));
      const result=window.AInvilUiContracts.applyUiMergePlan({layout:current.resolvedLayout,sidecar:designBundle.sidecar,baseSnapshot:designBundle.baseSnapshot,
        authoringSnapshot:mergeContext.authoringSnapshot,unitySnapshot:mergeContext.unitySnapshot,plan:mergeContext.plan,resolutions,expectedLayoutHash:mergeContext.author.provenance.resolvedHash});
      window.AInvilUiContracts.resolveUiDesign({layout:result.layout,designSystem:designBundle.designSystem,sidecar:result.sidecar});
      layout=normalizeLayout(result.layout);designBundle.sidecar=result.sidecar;designJson();renderAll();$("#apply-ui-merge").disabled=true;
      setStatus("Resolved changes applied to the local document. Unity and the synchronized base are unchanged.");
    }catch(error){setStatus(error.message,true);}
  }
  $("#open-design").addEventListener("click",()=>{designJson();$("#design-dialog").showModal();});
  $("#close-design").addEventListener("click",()=>$("#design-dialog").close());
  $("#create-design").addEventListener("click",createDesign);
  $("#apply-design").addEventListener("click",applyDesignJson);
  $("#export-design").addEventListener("click",()=>exportDesign(false));
  $("#export-unity-design").addEventListener("click",()=>exportDesign(true));
  $("#design-preview-state").addEventListener("change",renderAll);
  $("#capture-ui-base").addEventListener("click",captureUiBase);
  $("#plan-ui-merge").addEventListener("click",planUiMerge);
  $("#apply-ui-merge").addEventListener("click",applyUiMerge);

  inspectorForm.addEventListener("input", (event) => {
    const input = event.target;
    if (input.dataset.documentField) layout[input.dataset.documentField] = input.value;
    if (input.dataset.targetField) layout.target[input.dataset.targetField] = Number(input.value);
    if (input.dataset.safeField) layout.target.safeAreaInsets[input.dataset.safeField] = Number(input.value);
    const item = selectedElement();
    if (item) {
      if (input.dataset.field) {
        const field = input.dataset.field;
        let value = input.type === "checkbox" ? input.checked : input.type === "number" ? Number(input.value) : input.value;
        if (field === "parentId") value ||= null;
        if (field === "id") {
          const oldId = item.id;
          activeScreen().elements.forEach((candidate) => { if (candidate.parentId === oldId) candidate.parentId = value; if (candidate.interaction.targetElementId === oldId) candidate.interaction.targetElementId = value; });
          selectedElementId = value;
        }
        item[field] = value;
      }
      if (input.dataset.rectField) {item.rect[input.dataset.rectField] = Number(input.value);if(designBundle){designBundle.sidecar.overrides||={};designBundle.sidecar.overrides[item.id]||={};designBundle.sidecar.overrides[item.id][`rect.${input.dataset.rectField}`]={type:"dimension",value:Number(input.value),unit:"ui"};}}
      if (input.dataset.styleField) {const value=input.type === "number" ? Number(input.value) : input.value;item.style[input.dataset.styleField]=value;if(designBundle){const field=input.dataset.styleField,type=/Color$/.test(field)?"color":field==="opacity"?"number":"dimension";designBundle.sidecar.overrides||={};designBundle.sidecar.overrides[item.id]||={};designBundle.sidecar.overrides[item.id][`style.${field}`]={type,value,...(type==="dimension"?{unit:"ui"}:{})};}}
      if (input.dataset.contentField) item.content[input.dataset.contentField] = input.type === "checkbox" ? input.checked : input.type === "number" ? Number(input.value) : input.value;
      if (input.dataset.responsiveField) {
        item.responsive[input.dataset.responsiveField] = input.type === "checkbox" ? input.checked : input.value;
        if (input.dataset.responsiveField === "anchorPreset") applyAnchorPreset(item);
      }
      if (input.dataset.interactionField) item.interaction[input.dataset.interactionField] = input.value;
    }
    renderAll();
  });

  $("#palette").addEventListener("click", (event) => { const type = event.target.dataset.addType; if (type) addElement(type); });
  $("#add-screen").addEventListener("click", addScreen);
  $("#delete-element").addEventListener("click", deleteSelected);
  $("#duplicate-element").addEventListener("click", duplicateSelected);
  $("#layer-up").addEventListener("click", () => changeLayer(1));
  $("#layer-down").addEventListener("click", () => changeLayer(-1));
  $("#toggle-preview").addEventListener("click", togglePreview);
  $("#export-json").addEventListener("click", exportJson);
  $("#export-markdown").addEventListener("click", exportMarkdown);
  $("#import-json").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => { if (fileInput.files[0]) importFile(fileInput.files[0]); fileInput.value = ""; });
  $("#new-document").addEventListener("click", () => { if (confirm("Replace the current local document with the sample layout?")) { layout = defaultLayout(); activeScreenId = layout.initialScreenId; selectedElementId = null; renderAll(); } });
  $("#zoom").addEventListener("input", (event) => { zoom = Number(event.target.value) / 100; $("#zoom-value").value = `${event.target.value}%`; renderArtboard(); });
  $("#device-preset").addEventListener("change", (event) => {
    if (event.target.value === "reference") previewSize = null;
    else {
      const [size, suffix] = event.target.value.split("-");
      const [width, height] = size.split("x").map(Number);
      previewSize = { width, height, safe: suffix === "safe" };
    }
    renderArtboard();
  });
  $("#show-safe-area").addEventListener("change", renderArtboard);
  artboard.addEventListener("pointerdown", (event) => { if (event.target === artboard && !preview) { selectedElementId = null; renderAll(); } });
  window.addEventListener("pointermove", movePointer);
  window.addEventListener("pointerup", endPointer);
  window.addEventListener("keydown", (event) => { if ((event.key === "Delete" || event.key === "Backspace") && selectedElementId && !preview && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) deleteSelected(); });

  function updateSelectionSummary() {
    const item = selectedElement();
    $("#selection-summary").textContent = item ? `${item.name} · ${round(item.rect.width)} × ${round(item.rect.height)} · (${round(item.rect.x)}, ${round(item.rect.y)})` : "Nothing selected";
  }

  window.AInvilUiEditor = {
    getBundle:()=>deepClone({layout,...(designBundle||{}),...authoringExtras}),
    setBundle:(bundle)=>{window.AInvilUiContracts.validateUiAuthoring(bundle);layout=normalizeLayout(deepClone(bundle.layout));designBundle=bundle.designSystem?deepClone({designSystem:bundle.designSystem,sidecar:bundle.sidecar,...(bundle.baseSnapshot?{baseSnapshot:bundle.baseSnapshot}:{})}):null;authoringExtras=deepClone({...(bundle.ux?{ux:bundle.ux}:{}),...(bundle.profile?{profile:bundle.profile}:{}),...(!bundle.designSystem&&bundle.baseSnapshot?{baseSnapshot:bundle.baseSnapshot}:{})});renderAll();},
    select:(id)=>{const found=findElement(id);if(found){activeScreenId=found.screen.id;selectedElementId=id;renderAll();}},
    selected:()=>selectedElementId,
    screen:()=>activeScreen().id,
    setStatus
  };
  renderAll();
})();
