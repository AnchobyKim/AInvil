"""Inspect or derive PNG pixel art under an explicit, reproducible recipe."""

import argparse
from collections import Counter
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re

from PIL import Image, __version__ as pillow_version


def inspect(image):
    width, height = image.size
    alpha = image.getchannel("A")
    histogram = alpha.histogram()
    colors = image.getcolors(maxcolors=65536)
    pixels = image.load()
    border = Counter(
        pixels[x, y]
        for x, y in {(x, y) for x in range(width) for y in (0, height - 1)}
        | {(x, y) for y in range(height) for x in (0, width - 1)}
    )
    return {
        "size": [width, height],
        "alphaZero": histogram[0],
        "alphaPartial": sum(histogram[1:255]),
        "paletteColorsRGBA": len(colors) if colors is not None else None,
        "visiblePaletteColors": len({rgba[:3] for _, rgba in colors if rgba[3]}) if colors is not None else None,
        "contentBounds": list(bounds) if (bounds := alpha.getbbox()) else None,
        "opaqueBorderColors": len([color for color in border if color[3] == 255]),
        "possibleBakedBackground": histogram[255] == width * height and 1 <= len(border) <= 2,
        "horizontalSeamMismatches": sum(pixels[0, y] != pixels[width - 1, y] for y in range(height)),
        "verticalSeamMismatches": sum(pixels[x, 0] != pixels[x, height - 1] for x in range(width)),
    }


def transform(image, recipe):
    unknown = set(recipe) - {"crop", "canvas", "scale", "palette", "tileGrid"}
    if unknown:
        raise ValueError(f"Unknown recipe fields: {sorted(unknown)}")
    if "tileGrid" in recipe:
        cell_width, cell_height = recipe["tileGrid"]
        if cell_width < 1 or cell_height < 1 or image.width % cell_width or image.height % cell_height:
            raise ValueError("Source size does not fit the declared cell grid")
    if "crop" in recipe:
        left, top, right, bottom = recipe["crop"]
        if not (0 <= left < right <= image.width and 0 <= top < bottom <= image.height):
            raise ValueError("Crop rectangle escapes the source")
        image = image.crop((left, top, right, bottom))
    if "canvas" in recipe:
        width, height, offset_x, offset_y = recipe["canvas"]
        if not (0 <= offset_x <= width - image.width and 0 <= offset_y <= height - image.height
                and 1 <= width <= 4096 and 1 <= height <= 4096):
            raise ValueError("Source and offset must fit the bounded canvas")
        canvas = Image.new("RGBA", (width, height))
        canvas.paste(image, (offset_x, offset_y))
        image = canvas
    scale = recipe.get("scale", 1)
    if type(scale) is not int or not 1 <= scale <= 8 or max(image.size) * scale > 4096:
        raise ValueError("An integer scale from 1 to 8 must produce dimensions at most 4096")
    if scale != 1:
        image = image.resize((image.width * scale, image.height * scale), Image.Resampling.NEAREST)
    if "palette" in recipe:
        colors = recipe["palette"]
        if not 1 <= len(colors) <= 32 or any(not re.fullmatch(r"#[0-9a-fA-F]{6}", color) for color in colors):
            raise ValueError("Use 1–32 explicit RGB colors")
        palette = [bytes.fromhex(color[1:]) for color in colors]
        if any(0 < count for count in image.getchannel("A").histogram()[1:255]):
            raise ValueError("Pixel palette normalization requires binary alpha")
        def nearest(pixel):
            red, green, blue, alpha = pixel
            if alpha == 0:
                return 0, 0, 0, 0
            rgb = min(palette, key=lambda item: (item[0] - red)**2 + (item[1] - green)**2 + (item[2] - blue)**2)
            return *rgb, alpha
        image.putdata([nearest(pixel) for pixel in image.getdata()])
    return image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--recipe", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if bool(args.recipe) != bool(args.output):
        parser.error("Supply both --recipe and a new --output, or neither for inspection")
    if args.source.stat().st_size > 64 * 1024 * 1024:
        parser.error("Source PNG exceeds 64 MiB")
    source = args.source.read_bytes()
    with Image.open(BytesIO(source), formats=["PNG"]) as decoded:
        if max(decoded.size) > 4096 or getattr(decoded, "n_frames", 1) != 1:
            parser.error("Use a single-frame PNG at most 4096 × 4096")
        image = decoded.convert("RGBA")
    report = {"sourceSha256": sha256(source).hexdigest(), "source": inspect(image), "pillowVersion": pillow_version,
              "limitations": ["Border and seam observations require visual review", "No grid or anchor is inferred"]}
    if args.recipe:
        recipe = json.loads(args.recipe.read_text(encoding="utf-8-sig"))
        if not isinstance(recipe, dict):
            parser.error("Recipe must be a JSON object")
        derived = transform(image, recipe)
        output = BytesIO()
        derived.save(output, format="PNG", optimize=False)
        data = output.getvalue()
        with args.output.open("xb") as file:
            file.write(data)
        report.update(recipe=recipe, outputSha256=sha256(data).hexdigest(), derived=inspect(derived))
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
