"""Convert a local single-frame PNG into the pixel QA raster JSON contract."""

import argparse
import base64
import json
from pathlib import Path

from PIL import Image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    if not args.source.is_file() or args.source.stat().st_size > 8 * 1024 * 1024:
        parser.error("Expected a PNG file up to 8 MiB")
    with Image.open(args.source, formats=["PNG"]) as image:
        if image.n_frames != 1 or max(image.size) > 4096 or image.width * image.height > 4 * 1024 * 1024:
            parser.error("Expected one PNG frame within the pixel QA limits")
        rgba = base64.b64encode(image.convert("RGBA").tobytes()).decode("ascii")
        print(json.dumps({"width": image.width, "height": image.height, "rgba": rgba}))


if __name__ == "__main__":
    main()
