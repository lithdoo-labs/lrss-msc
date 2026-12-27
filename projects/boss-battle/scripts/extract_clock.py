"""Read the five Time Tower templates and their reviewed clips from this checkout."""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw
from extract_creatures import extract_creatures
from extract_skills import PRODUCT, digest

STUDY = PRODUCT / "research/bosses/papulatus"


def marker(dest):
    # Product-owned warning. Both the dashed outline and feet ticks use the collision footprint.
    image = Image.new("RGBA", (130, 100))
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, 129, 99), fill=(255, 45, 17, 48), outline=(130, 30, 0, 224), width=2)
    for offset in range(0, 130, 12):
        for y in (2, 95):
            draw.rectangle((offset, y, offset+6, y+2), fill=(255, 222, 69, 255))
    for offset in range(9, 90, 12):
        for x in (2, 125):
            draw.rectangle((x, offset, x+2, offset+6), fill=(255, 222, 69, 255))
    key = "mob/8500003/warning/0"
    path = dest / (key + ".png")
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path)
    return dict(width=130, height=100, key=key, sha256=digest(path.read_bytes()), origin=[65, 100])


def extract(parser, out):
    result = extract_creatures(parser, out, STUDY, "clock", [str(8500000+i) for i in range(5)],
                               music="Bgm09/TimeAttack")
    result["marker"] = marker(out / "content/[FSDB]adventure/[resource]Effect")
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parser-root", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    print(json.dumps(extract(args.parser_root, args.out), separators=(",", ":")))
