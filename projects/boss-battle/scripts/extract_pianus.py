"""Extract the public pair or one isolated validation roster."""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw
from extract_creatures import extract_creatures
from extract_skills import PRODUCT, digest

STUDY = PRODUCT / "research/bosses/pianus"


def warning(dest, width, height, index):
    # Own the clipped width in the clip itself, including the 46 px sliver at VRLeft.
    image = Image.new("RGBA", (width, height))
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, width-1, height-1), fill=(250, 36, 11, 190 if index else 48),
                   outline=(92, 0, 15, 255), width=2)
    for offset in range(2, width-2, 12):
        for y in (2, height-5):
            draw.rectangle((offset, y, min(offset+6, width-3), y+2), fill=(255, 239, 119, 255))
    key = "mob/8510100/warning/" + str(index)
    path = dest / (key + ".png")
    path.parent.mkdir(exist_ok=True, parents=True)
    image.save(path)
    return dict(width=width, height=height, key=key, sha256=digest(path.read_bytes()), origin=[width//2, height])


def extract(parser, out, side):
    sides = {"right": "8510000", "left": "8520000"}
    goals = list(sides.values()) if side == "both" else [sides[side]]
    result = extract_creatures(parser, out, STUDY, "pianus", [*goals, "8510100"])
    dest = out / "content/[FSDB]adventure/[resource]Effect"
    result["marker"] = warning(dest, 160, 106, 0)
    result["lines"] = [warning(dest, width, 10, i+1) for i, width in enumerate([120, 46])]
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parser-root", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--side", required=True, choices=["left", "right", "both"])
    args = parser.parse_args()
    print(json.dumps(extract(args.parser_root, args.out, args.side), separators=(",", ":")))
