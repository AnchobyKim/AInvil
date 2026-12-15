"""Measure a declared palette signal in sealed images. Does not identify an object semantically."""
import hashlib
import io
import json
import statistics
import sys
from pathlib import Path

from PIL import Image


def luminance(rgb):
    def linear(byte):
        value = byte / 255
        return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4

    return sum(linear(value) * weight for value, weight in zip(rgb, (0.2126, 0.7152, 0.0722)))


def measure(filename, digest, region, palette, tolerance, shape_comparison=False):
    with Path(filename).open("rb") as file:
        raw = file.read(1024 * 1024 + 1)
    if len(raw) > 1024 * 1024 or hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("Sealed image changed or exceeded the byte limit.")
    with Image.open(io.BytesIO(raw)) as image:
        if image.format != "PNG" or not 0 < image.width * image.height <= 16_000_000:
            raise ValueError("Expected a bounded PNG.")
        left, top, width, height = region
        if left + width > image.width or top + height > image.height:
            return {"presence": "Unknown", "reason": "ROI escapes image."}
        crop = image.crop((left, top, left + width, top + height)).convert("RGB")
    marked, colors, background = [], [], []
    for i, value in enumerate(crop.getdata()):
        point = (i % width, i // width)
        if any(max(abs(channel - wanted) for channel, wanted in zip(value, color)) <= tolerance for color in palette):
            marked.append(point)
            colors.append(value)
        elif point[0] in (0, width - 1) or point[1] in (0, height - 1):
            background.append(value)
    if not marked:
        return {"presence": "NoPaletteMatch", "pixels": 0}
    xs, ys = zip(*marked)
    x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
    edge = x0 == 0 or y0 == 0 or x1 == width - 1 or y1 == height - 1
    fg = statistics.median(luminance(color) for color in colors)
    bg = statistics.median(luminance(color) for color in background) if background else None
    result = {"presence": "PaletteMatch", "pixels": len(marked), "screenSizePx": [x1 - x0 + 1, y1 - y0 + 1],
            "bounds": [left + x0, top + y0, x1 - x0 + 1, y1 - y0 + 1],
            "contrast": (max(fg, bg) + 0.05) / (min(fg, bg) + 0.05) if bg is not None else None,
            "touchesRoiEdge": edge, "occlusion": "Unknown"}
    if shape_comparison:
        points = set(marked)
        size_x, size_y = result["screenSizePx"]
        grid = [
            int((x0 + ((2 * column + 1) * size_x) // 16,
                 y0 + ((2 * row + 1) * size_y) // 16) in points)
            for row in range(8) for column in range(8)
        ]
        result["shape"] = {"grid": grid, "fill": len(marked) / (size_x * size_y)}
    return result


def main():
    spec = json.loads(sys.argv[1])
    rows = sys.argv[2:]
    if len(rows) % 2 or not 1 <= len(rows) // 2 <= 20:
        raise ValueError("Expected one to twenty sealed PNGs.")
    print(json.dumps([
        measure(rows[i], rows[i + 1], spec["regions"][i // 2], spec["palette"], spec["tolerance"],
                spec.get("shapeComparison", False))
        for i in range(0, len(rows), 2)
    ]))


if __name__ == "__main__":
    main()
