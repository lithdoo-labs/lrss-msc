"""CMS079 Paladin with a one-handed mace and shield. Only the four equipped charges are playable."""
import argparse
import json
import sys
from contextlib import ExitStack, redirect_stdout
from pathlib import Path

import extract_presets as source
from extract_avatar import extract_avatar
from extract_dawn import pack_effects
from extract_mages import audio, tree
from extract_presets import PRESETS, body_frames, cms, fixed_source, load, properties, record, require

RANKS = {"1001004": 20, "1001005": 20, "1211002": 30, "1221009": 30, "1220010": 10,
         "1211004": 30, "1211006": 30, "1211008": 30, "1221004": 20, "1221001": 30}
MACE = ("swingO1", "swingO2", "swingO3", "stabO1", "stabO2")
ELEMENTS = ("1", "2", "3", "5")


def element_effect(node, path, images, out):
    # Blast aliases its first nine frames to the neutral animation. Follow
    # only those references, preserving each frame's origin and duration.
    result = {}
    for frame in node.children():
        actual, status = cms.resolve_uol(frame)
        require(status == "ok", path)
        result[frame.name] = record(actual, path + "/" + frame.name, images, out)
    return result


def pack_paladin(out, images):
    # The four Blast clips share their opening frames. Store one atlas crop
    # per distinct canvas, while leaving equipment and icons addressable.
    unique, links = {}, {}
    for path, image in images.items():
        if path.split("/")[1] in ("effect", "hit"):
            first = unique.setdefault((image["size"], image["rgbaSha256"]), path)
            if first != path:
                links[path] = first
    pack_effects(out, {key: images[key] for key in unique.values()}, "paladin")
    for path, first in links.items():
        images[path].update(images[first])


def extract(out):
    parts = load(PRESETS / "paladin.json")
    hashes, skills, images = {}, {}, {}
    with ExitStack() as stack:
        source.export_key_down_bar(stack, out, hashes, "KeyDownBar1")
        books = fixed_source(stack, "Skill", hashes)
        names = fixed_source(stack, "String", hashes)["Skill.img"].parse()
        sounds = fixed_source(stack, "Sound", hashes)["Skill.img"].parse()
        looks = fixed_source(stack, "Character", hashes)
        catch = fixed_source(stack, "Effect", hashes)["BasicEff.img"].parse().get("Catch")
        info = properties(looks[f"Weapon/{parts['weapon']:08d}.img"].parse().get("info"))
        require((info["attack"], info["attackSpeed"], info["afterImage"], info["sfx"]) ==
                (1, 4, "mace", "mace"), "unexpected one-handed mace")
        mace = looks["Afterimage/mace.img"].parse()
        codec = cms.Codec(None, ["Sound"])
        for key, rank in RANKS.items():
            node = books[key[:-4] + ".img"].parse().get("skill").get(key)
            require(len(list(node.get("level").children())) == rank, key)
            data = {}
            for branch in node.children():
                path = key + "/" + branch.name
                if key in ("1211002", "1221009") and branch.name in ("effect", "hit"):
                    base = branch.get("0") if branch.name == "hit" else branch
                    data[branch.name] = {n: element_effect(base.get(n), path + "/" + n, images, out)
                                         for n in ELEMENTS}
                elif branch.name in ("icon", "effect", "hit", "mob"):
                    data[branch.name] = record(branch, path, images, out)
            action = node.get("action")
            action = action.get("0").value if action else None
            if key == "1001004":
                data["trail"] = {a: record(mace.get("0").get(a), key + "/trail/" + a, images, out) for a in MACE}
            elif key == "1211002":
                data["trail"] = {n: {a: record(mace.get("charge").get(n).get(a),
                                                key + "/trail/" + n + "/" + a, images, out)
                                     for a in MACE} for n in ELEMENTS}
            elif key == "1221009":
                stab = node.get("afterimage").get("mace").get("stabO2")
                data["area"] = {p: stab.get(p).value for p in ("lt", "rb")}
                require(action == "blast" and data["area"] == {"lt": (-150, -60), "rb": (0, 0)}, key)
            elif key == "1221001":
                action = node.get("prepare").get("action").value
                require(action == "dash" and node.get("prepare").get("time").value == 0, key)
                data["catchSuccess"] = record(catch.get("Success"), key + "/catchSuccess", images, out)
                fail = record(catch.get("Fail"), key + "/catchFail/0", images, out)
                # Fail is a static canvas. Give it the same lifetime as Success.
                fail["delay"] = sum(v["delay"] for k, v in data["catchSuccess"].items() if k.isdecimal())
                data["catchFail"] = {"0": fail}
            voices = {} if key == "1220010" else {
                s.name: audio(codec, s, out / key / (s.name + ".mp3")) for s in sounds.get(key).children()}
            skills[key] = dict(data=data, level=tree(node.get("level").get(str(rank))), rank=rank,
                               action=action, name=names.get(key).get("name").value,
                               useSound=voices.pop("Use", None), variantSounds=voices)
        pack_paladin(out, images)
        actions = [*MACE, "alert4", "blast", "dash"]
        frames = body_frames(looks[f"{parts['body']:08d}.img"].parse(), actions, aliases=looks["00002000.img"].parse())
        with redirect_stdout(sys.stderr):
            extract_avatar(source.WZ, out, frames, parts)
        return dict(body=parts["body"], weaponId=parts["weapon"], speed=info["attackSpeed"], skills=skills, images=images,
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
