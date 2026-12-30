"""CMS079 Dawn Warrior, with Crusader Shout on the inactive East slot."""
import argparse
import json
import sys
from contextlib import ExitStack, redirect_stdout
from pathlib import Path

from PIL import Image

import extract_presets as source
from extract_avatar import extract_avatar
from extract_mages import audio, tree
from extract_presets import PRESETS, body_frames, cms, fixed_source, load, properties, record, require

RANKS = {"11001002": 20, "11001003": 20, "1111008": 30, "11111001": 20, "11110005": 20,
         "11111002": 20, "11101004": 30, "11111004": 30, "11111006": 30}
SWORD = ("swingT1", "swingT2", "swingT3", "stabO1", "stabO2")


def pack_effects(out, images, role="dawn-warrior"):
    # Finish alone has 142 frames. Keep the frame order and original RGBA
    # rectangles, and preload each narrow strip only once in both products.
    paths = [key for key in images if key.split("/")[1] in ("finish", "effect", "hit")]
    paths.sort(key=lambda key: (-images[key]["size"][0], key))
    pages = []
    for path in paths:
        width, height = images[path]["size"]
        if not pages or pages[-1]["width"] * 10 > width * 11 or pages[-1]["height"] + height > 2048:
            pages.append(dict(width=width, height=0, paths=[]))
        pages[-1]["paths"].append(path)
        pages[-1]["height"] += height
    for index, page in enumerate(pages):
        name = f"{role}/atlas/{index}"
        atlas = Image.new("RGBA", (page["width"], page["height"]))
        offset = 0
        for path in page["paths"]:
            with Image.open(out / (path + ".png")) as frame:
                require(tuple(images[path]["size"]) == frame.size, path)
                atlas.paste(frame, (0, offset))
                images[path].update(page=name, sourceY=offset)
                offset += frame.height
        dest = out / (name + ".png")
        dest.parent.mkdir(parents=True, exist_ok=True)
        atlas.save(dest)


def extract(out):
    parts = load(PRESETS / "dawn-warrior.json")
    hashes, skills, images = {}, {}, {}
    with ExitStack() as stack:
        books = fixed_source(stack, "Skill", hashes)
        names = fixed_source(stack, "String", hashes)["Skill.img"].parse()
        sound = fixed_source(stack, "Sound", hashes)
        sounds = sound["Skill.img"].parse()
        looks = fixed_source(stack, "Character", hashes)
        info = properties(looks[f"Weapon/{parts['weapon']:08d}.img"].parse().get("info"))
        require((info["attack"], info["attackSpeed"], info["afterImage"], info["sfx"]) ==
                (5, 6, "swordTL", "swordL"), "unexpected two-handed sword")
        after = looks["Afterimage/swordTL.img"].parse().get("0")
        codec = cms.Codec(None, ["Sound"])
        for key, rank in RANKS.items():
            node = books[key[:-4] + ".img"].parse().get("skill").get(key)
            data = {}
            for branch in node.children():
                if branch.name in ("icon", "effect", "effect1", "hit", "mob", "ball", "state", "finish"):
                    if key == "11111004" and branch.name == "effect":
                        # The first branch is for one-handed swords.
                        data["effect"] = record(branch.get("1"), key + "/effect", images, out)
                    else:
                        data[branch.name] = record(branch, key + "/" + branch.name, images, out)
            if key == "11101004":
                data["hit"]["0"]["3"].setdefault("delay", 120)
            if key == "11001002":
                # Shared physical sword trails are stored once for all three sword attacks.
                data["trail"] = {a: record(after.get(a), key + "/trail/" + a, images, out) for a in SWORD}
            if "state" in data:
                # Indexed sprites, never played as a sequential animation.
                data["state"]["0"].setdefault("delay", 300)
            voices = {} if key == "11110005" else {
                s.name: audio(codec, s, out / key / (s.name + ".mp3")) for s in sounds.get(key).children()}
            action = node.get("action")
            skills[key] = dict(data=data, level=tree(node.get("level").get(str(rank))), rank=rank,
                               action=action.get("1" if key == "11111004" else "0").value if action else None,
                               name=names.get(key).get("name").value,
                               useSound=voices.get("Use"), hitSound=voices.get("Hit"))
        pack_effects(out, images)
        actions = [*SWORD, *(s["action"] for s in skills.values() if s["action"])]
        frames = body_frames(looks[f"{parts['body']:08d}.img"].parse(), actions, aliases=looks["00002000.img"].parse())
        with redirect_stdout(sys.stderr):
            extract_avatar(source.WZ, out, frames, parts)
        return dict(body=parts["body"], weaponId=parts["weapon"], skills=skills, images=images,
                    actions=actions, bodyFrames=frames)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("parser", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--wz", type=Path, default=source.WZ)
    args = parser.parse_args()
    source.WZ = args.wz
    cms.load_dependencies(args.parser)
    print(json.dumps(extract(args.out), ensure_ascii=False))
