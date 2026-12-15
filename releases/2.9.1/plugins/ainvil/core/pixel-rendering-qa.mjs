import { digest, findingsReport, finite, index, integer, requireThat, rows } from "./production-qa-shared.mjs";

const maxPixels = 4 * 1024 * 1024;
const steps = { right: [1, 0], left: [-1, 0], down: [0, 1], up: [0, -1] };
const color = (value) => {
  requireThat(typeof value === "string" && /^[0-9a-f]{8}$/i.test(value), "Expected eight RGBA hex digits");
  return Number.parseInt(value, 16);
};
function luminance(rgba) {
  const linear = (byte) => {
    const s = byte / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  requireThat((rgba & 255) === 255, "Glyph contrast probes require opaque colors");
  return 0.2126*linear(rgba >>> 24) + 0.7152*linear((rgba >>> 16) & 255) + 0.0722*linear((rgba >>> 8) & 255);
}

function raster(frame) {
  const width = integer(frame?.width, "frame width", 1, 4096), height = integer(frame?.height, "frame height", 1, 4096);
  requireThat(width * height <= maxPixels, "Frame exceeds pixel budget");
  const bytes = width * height * 4;
  const encoded = frame.rgba;
  requireThat(typeof encoded === "string" && encoded.length === Math.ceil(bytes / 3) * 4, "Invalid frame byte count");
  const data = Buffer.from(encoded, "base64");
  requireThat(data.length === bytes && data.toString("base64") === encoded, "Expected canonical RGBA base64");
  const at = (x, y) => x < 0 || y < 0 || x >= width || y >= height ? null : data.readUInt32BE((y*width + x)*4);
  return { width, height, at, hash: digest({ width, height, rgba: encoded }) };
}

export function verifyPixelRendering({ logical, presented, scale, origin = [0, 0], palette, outlineProbes,
  nearest = true, pattern, stability = [], comparisons = [], glyphProbes = [] } = {}) {
  const source = raster(logical);
  const scaleValue = integer(scale, "integer scale", 1, 16);
  const [left, top] = rows(origin, "presentation origin", 2, 2).map((v) => integer(v, "origin", 0, 4096));
  const findings = [];
  let inspected = 0;
  const spendPixels = (count) => {
    inspected += count;
    requireThat(inspected <= 8000000, "Pixel analysis budget exceeded; split the request");
  };
  const fail = (code, details = {}) => findings.push({ severity: "fail", code, ...details });
  const missing = (code) => findings.push({ severity: "missing", code });
  if (presented === undefined) missing("MissingPresentation");
  else {
    const target = raster(presented);
    if (left + source.width*scaleValue > target.width || top + source.height*scaleValue > target.height) fail("PresentationOutsideFrame");
    else if (nearest) {
      spendPixels(source.width * source.height * scaleValue**2);
      let mismatch = 0;
      for (let y = 0; y < source.height * scaleValue; y += 1) for (let x = 0; x < source.width * scaleValue; x += 1) {
        mismatch += Number(source.at(Math.floor(x/scaleValue), Math.floor(y/scaleValue)) !== target.at(left + x, top + y));
      }
      if (mismatch) fail("PresentationPixelMismatch", { pixels: mismatch });
    }
  }
  const allowed = palette === undefined ? null : new Set(rows(palette, "palette", 1024, 1).map(color));
  if (allowed) {
    spendPixels(source.width * source.height);
    let outsidePalette = 0;
    for (let y = 0; y < source.height; y += 1) for (let x = 0; x < source.width; x += 1) {
      if (!allowed.has(source.at(x, y))) outsidePalette += 1;
    }
    if (outsidePalette) fail("OutsidePalette", { pixels: outsidePalette });
  }
  for (const probe of index(rows(outlineProbes ?? [], "outline probes", 1024), "outline probe").values()) {
    const x = integer(probe.x, "outline x", 0, source.width - 1), y = integer(probe.y, "outline y", 0, source.height - 1);
    requireThat(Object.hasOwn(steps, probe.direction), "Invalid outline direction");
    const [dx, dy] = steps[probe.direction], at = (i) => source.at(x + i*dx, y + i*dy);
    const colors = [probe.outside, probe.outline, probe.inside].map(color);
    requireThat(new Set(colors).size === 3, "Outline probe needs three distinct colors");
    const thickness = integer(probe.thickness, "required outline thickness", 1, 32);
    let measured = 0;
    while (at(measured) === colors[1]) measured += 1;
    spendPixels(measured + 2);
    if (measured !== thickness || at(-1) !== colors[0] || at(measured) !== colors[2]) fail("OutlineMismatch", { probeId: probe.id, measured });
  }
  if (pattern) {
    const tiles = rows(pattern.tile, "pattern rows", 16, 1).map((row) => rows(row, "pattern columns", 16, 1).map(color));
    requireThat(tiles.every((row) => row.length === tiles[0].length), "Pattern tile must be rectangular");
    const box = readBox(pattern.box, source);
    spendPixels(box.width * box.height);
    let mismatch = 0;
    for (let y = 0; y < box.height; y += 1) for (let x = 0; x < box.width; x += 1) {
      mismatch += Number(source.at(box.x + x, box.y + y) !== tiles[y % tiles.length][x % tiles[0].length]);
    }
    if (mismatch) fail("PatternMismatch", { pixels: mismatch });
  }
  for (const probe of index(rows(glyphProbes, "glyph probes", 1024), "glyph probe").values()) {
    const box = readBox(probe.box, source);
    const glyph = color(probe.foreground), backdrop = color(probe.background);
    const levels = [luminance(glyph), luminance(backdrop)];
    const ratio = (Math.max(...levels) + 0.05) / (Math.min(...levels) + 0.05);
    const minRatio = finite(probe.minContrast, "required glyph contrast ratio", 1, 21);
    const minPixels = integer(probe.minPixels, "required foreground pixels", 1, box.width * box.height);
    requireThat(glyph !== backdrop, "Glyph and background colors must differ");
    spendPixels(box.width * box.height);
    let foreground = 0, background = 0;
    for (let y = 0; y < box.height; y += 1) for (let x = 0; x < box.width; x += 1) {
      const value = source.at(box.x + x, box.y + y);
      foreground += Number(value === glyph);
      background += Number(value === backdrop);
    }
    if (ratio < minRatio || foreground < minPixels || !background) {
      fail("GlyphProbeMismatch", { probeId: probe.id, contrastRatio: ratio, foreground, background });
    }
  }
  const delta = (raw, baselineBox, candidateBox) => {
    const target = raster(raw), box = readBox(baselineBox, source), other = readBox(candidateBox ?? baselineBox, target);
    requireThat(box.width === other.width && box.height === other.height, "Comparison boxes must have the same size");
    spendPixels(box.width * box.height);
    let changedPixels = 0;
    for (let y = 0; y < box.height; y += 1) for (let x = 0; x < box.width; x += 1) {
      changedPixels += Number(source.at(box.x + x, box.y + y) !== target.at(other.x + x, other.y + y));
    }
    return { changedPixels, comparedPixels: box.width*box.height, candidateHash: target.hash };
  };
  for (const sample of index(rows(stability, "stability probes", 12), "stability probe").values()) {
    const { changedPixels } = delta(sample.frame, sample.box, sample.candidateBox);
    const limit = integer(sample.maxChanged ?? 0, "allowed changed pixels", 0, maxPixels);
    if (changedPixels > limit) fail("UnstablePixelRegion", { probeId: sample.id, changedPixels });
  }
  const imageComparisons = [...index(rows(comparisons, "comparisons", 8), "comparison").values()]
    .map(({ id, frame, box, candidateBox }) => ({ id, ...delta(frame, box, candidateBox) }));
  return findingsReport(findings, { logicalHash: source.hash, imageComparisons, inspectedPixels: inspected,
    limitation: "Captured pixels only. Readability, visual quality, render settings and occlusion require capture provenance or separate review." });
}

function readBox(box, frame) {
  const x = integer(box?.x, "box x", 0, frame.width - 1), y = integer(box?.y, "box y", 0, frame.height - 1);
  return { x, y, width: integer(box.width, "box width", 1, frame.width - x), height: integer(box.height, "box height", 1, frame.height - y) };
}
