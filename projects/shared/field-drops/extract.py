"""Approved CMS079 loose currency artwork and Game cues for both field hosts."""
import argparse
import json
import sys
from contextlib import ExitStack
from pathlib import Path
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "avatar-presets"))
import extract_presets as source
from extract_mages import audio
from extract_presets import cms, fixed_source, require


def extract(out):
    hashes, images, frames = {}, {}, {}
    with ExitStack() as stack:
        raw = fixed_source(stack, "Item", hashes)["Special/0900.img"].parse()
        for i in range(4):
            code = f"{9000000+i:08d}"
            icon = raw.get(code).get("iconRaw")
            require([frame.name for frame in icon.children()] == ["0", "1", "2", "3"], code)
            for frame in icon.children():
                image = cms.decode_scaled_canvas(frame, cms.decode_canvas).convert("RGBA")
                require(image.size == (frame.width, frame.height), code)
                frames[code + "/" + frame.name] = image
        # One shared page, with the original RGBA pixels and rectangles of all 16 frames.
        page = Image.new("RGBA", (max(f.width for f in frames.values()), sum(f.height for f in frames.values())))
        offset = 0
        for key, frame in frames.items():
            page.paste(frame, (0, offset))
            images[key] = dict(size=frame.size, sourceY=offset)
            offset += frame.height
        out.mkdir(parents=True, exist_ok=True)
        page.save(out / "items.png")
        game = fixed_source(stack, "Sound", hashes)["Game.img"].parse()
        codec = cms.Codec(None, ["Sound"])
        cues = {key: audio(codec, game.get(key), out / (key + ".mp3")) for key in ("DropItem", "PickUpItem")}
    return dict(hashes=hashes, images=images, cues=cues)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("parser", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--wz", type=Path, default=source.WZ)
    args = parser.parse_args()
    source.WZ = args.wz
    cms.load_dependencies(args.parser)
    print(json.dumps(extract(args.out)))
