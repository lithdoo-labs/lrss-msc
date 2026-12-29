"""Bake the avatar's prepared sit pose between the original CMS079 mount layers."""
import base64
import io
import json
import sys
from pathlib import Path

from PIL import Image


def pack_ship(root, images):
    # Use the existing ms-morph sprite sheet format without resampling any frame.
    shelves = []
    width = height = 0
    for image, refs in sorted(images.values(), key=lambda pair: -pair[0].height):
        shelf = next((row for row in shelves if row[0] + image.width <= 1024), None)
        if shelf is None:
            shelf = [0, height]
            shelves.append(shelf)
            height += image.height
        for frame in refs:
            frame.update(sourceX=shelf[0], sourceY=shelf[1])
        shelf[0] += image.width
        width = max(width, shelf[0])
    page = Image.new("RGBA", (width, height))
    for image, refs in images.values():
        page.paste(image, (refs[0]["sourceX"], refs[0]["sourceY"]))
        for frame in refs:
            frame.update(pageWidth=width, pageHeight=height)
    page.save(root / "ship.png")


def compose(root, rider):
    pages = {key: Image.open(io.BytesIO(base64.b64decode(data))).convert("RGBA")
             for key, data in rider["pages"].items()}
    layers = []
    for layer in rider["layers"]:
        page = pages[layer["page"]]
        if "source" in layer:
            src = layer["source"]
            x, y = src["x"], src["y"]
            page = page.crop((x, y, x + src["w"], y + src["h"]))
        layers.append((page, layer["left"], layer["top"]))
    result, images = {}, {}
    for action, frames in json.loads((root / "actions.json").read_text(encoding="utf8")).items():
        result[action] = []
        for frame in frames:
            def mount(key):
                layer = frame[key]
                ox, oy = layer["origin"]
                with Image.open(root / layer["path"]) as art:
                    return art.convert("RGBA"), -ox, -oy

            dx, dy = frame["navel"]
            draw = [mount("1"), *((im, x + dx, y + dy) for im, x, y in layers), mount("0")]
            left, top = min(x for _, x, _ in draw), min(y for _, _, y in draw)
            right = max(x + im.width for im, x, _ in draw)
            bottom = max(y + im.height for im, _, y in draw)
            canvas = Image.new("RGBA", (right - left, bottom - top))
            for image, x, y in draw:
                canvas.alpha_composite(image, (x - left, y - top))
            visual = dict(origin=[-left, -top], width=canvas.width, height=canvas.height,
                          properties=dict(lt=frame["lt"], rb=frame["rb"]), durationMs=frame["delay"])
            images.setdefault((canvas.size, canvas.tobytes()), (canvas, []))[1].append(visual)
            result[action].append(visual)
    pack_ship(root, images)
    return result


if __name__ == "__main__":
    print(json.dumps(compose(Path(sys.argv[1]), json.load(sys.stdin))))
