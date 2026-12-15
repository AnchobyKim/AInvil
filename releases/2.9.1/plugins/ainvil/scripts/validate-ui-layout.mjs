#!/usr/bin/env node
import { resolveAInvilPath } from "../core/ainvil-paths.mjs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(scriptDir, "..");
const inputPath = path.resolve(process.argv[2] || resolveAInvilPath("examples/ui/sample_ui_layout.json"));

const layout = JSON.parse(await readFile(inputPath, "utf8"));
const errors = validateUiLayout(layout);
if (errors.length > 0) {
  for (const error of errors) console.error(`ERROR ${error}`);
  process.exitCode = 1;
} else {
  const elementCount = layout.screens.reduce((count, screen) => count + screen.elements.length, 0);
  console.log(`Valid AInvil UI Layout: ${layout.documentId} (${layout.screens.length} screens, ${elementCount} elements)`);
}

export function validateUiLayout(candidate) {
  const errors = [];
  const supportedTypes = new Set(["Panel", "Image", "Text", "Button", "Toggle", "Slider", "InputField", "Dropdown", "ScrollView"]);
  const supportedActions = new Set(["None", "Navigate", "ToggleVisibility", "SetVisible", "SetHidden", "SetText", "SetValue", "SetInteractable"]);
  if (!["1.0.0", "1.1.0"].includes(candidate?.schemaVersion)) errors.push("schemaVersion must be 1.0.0 or 1.1.0.");
  if (!candidate?.documentId) errors.push("documentId is required.");
  if (!candidate?.name) errors.push("name is required.");
  if (!candidate?.target || !Number.isInteger(candidate.target.width) || !Number.isInteger(candidate.target.height) || candidate.target.width < 320 || candidate.target.height < 240) {
    errors.push("target width/height must be valid reference-resolution integers.");
  }
  if (!Array.isArray(candidate?.screens) || candidate.screens.length === 0) {
    errors.push("screens must contain at least one screen.");
    return errors;
  }

  const screenIds = new Set();
  const elementIds = new Set();
  const elements = [];
  for (const screen of candidate.screens) {
    if (!screen?.id || screenIds.has(screen.id)) errors.push(`duplicate or empty screen id: ${screen?.id || "<empty>"}.`);
    else screenIds.add(screen.id);
    if (!Array.isArray(screen?.elements)) errors.push(`${screen?.id || "<screen>"}: elements must be an array.`);
    for (const element of screen?.elements || []) {
      if (!element?.id || elementIds.has(element.id)) errors.push(`duplicate or empty element id: ${element?.id || "<empty>"}.`);
      else elementIds.add(element.id);
      if (!supportedTypes.has(element?.type)) errors.push(`${element?.id}: unsupported type ${element?.type}.`);
      if (!element?.rect || !Number.isFinite(element.rect.x) || !Number.isFinite(element.rect.y) || element.rect.width < 8 || element.rect.height < 8) {
        errors.push(`${element?.id}: rect must include x/y and width/height >= 8.`);
      }
      if (!supportedActions.has(element?.interaction?.action || "None")) errors.push(`${element?.id}: unsupported interaction action.`);
      elements.push(element);
    }
  }

  if (candidate.initialScreenId && !screenIds.has(candidate.initialScreenId)) errors.push(`initialScreenId does not exist: ${candidate.initialScreenId}.`);
  for (const element of elements) {
    if (element.parentId && !elementIds.has(element.parentId)) errors.push(`${element.id}: parent does not exist: ${element.parentId}.`);
    const interaction = element.interaction || {};
    if (interaction.action === "Navigate" && !screenIds.has(interaction.targetScreenId)) errors.push(`${element.id}: target screen does not exist: ${interaction.targetScreenId}.`);
    if (["ToggleVisibility", "SetVisible", "SetHidden", "SetText", "SetValue", "SetInteractable"].includes(interaction.action) && !elementIds.has(interaction.targetElementId)) {
      errors.push(`${element.id}: target element does not exist: ${interaction.targetElementId}.`);
    }
  }

  detectParentCycles(elements, errors);
  return errors;
}

function detectParentCycles(elements, errors) {
  const parents = new Map(elements.map((element) => [element.id, element.parentId]));
  for (const element of elements) {
    const visited = new Set([element.id]);
    let parentId = element.parentId;
    while (parentId) {
      if (visited.has(parentId)) {
        errors.push(`${element.id}: cyclic parent relationship detected.`);
        break;
      }
      visited.add(parentId);
      parentId = parents.get(parentId);
    }
  }
}
