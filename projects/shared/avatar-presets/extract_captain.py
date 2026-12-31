"""Read the Captain's CMS079 skill clips and Battleship layers into the build workspace."""
import argparse
import json
import sys
from contextlib import ExitStack, redirect_stdout
from pathlib import Path

import extract_presets as source
from extract_avatar import extract_avatar
from extract_mages import audio, tree
from extract_presets import PRESETS, body_frames, cms, digest, fixed_source, load, properties, record, require

RANKS = {"5201004": 20, "5210000": 20, "5221006": 10, "5201002": 20, "5221007": 30, "5221008": 30}


def resolve(node):
    value, status = cms.resolve_uol(node)
    require(status == "ok", node.name)
    return value


def ship_frames(root, out):
    require(root.get("info").get("tamingMob").value == 4, "unexpected battleship")
    layer_dir = out / "ship"
    layer_dir.mkdir(parents=True, exist_ok=True)
    actions = {}
    for action in ("stand1", "walk1", "jump", "fly", "cannon", "torpedo"):
        frames = actions[action] = []
        for frame in root.get(action).children():
            if not frame.name.isdecimal():
                continue
            require(len(frames) == int(frame.name), action)
            row = {"delay": resolve(frame.get("delay")).value}
            for key, z in (("0", "tamingMobFront"), ("1", "tamingMobRear")):
                art = resolve(frame.get(key))
                props = properties(art)
                require(isinstance(art, cms.WzCanvasProperty) and props["z"] == z, action)
                image = cms.decode_scaled_canvas(art, cms.decode_canvas).convert("RGBA")
                name = digest(image.tobytes()) + ".png"
                if not (layer_dir / name).exists():
                    image.save(layer_dir / name)
                row[key] = {"path": name, "origin": props["origin"]}
                for prop, value in (("lt", props["lt"]), ("rb", props["rb"]),
                                    ("navel", art.get("map").get("navel").value)):
                    require(row.setdefault(prop, value) == value, f"mismatched ship layer {action}/{prop}")
            frames.append(row)
    (layer_dir / "actions.json").write_text(json.dumps(actions), encoding="utf8")


def extract(out):
    parts = load(PRESETS / "captain.json")
    hashes, images, skills = {}, {}, {}
    with ExitStack() as stack:
        source.export_key_down_bar(stack, out, hashes, "KeyDownBar")
        books = fixed_source(stack, "Skill", hashes)
        labels = fixed_source(stack, "String", hashes)["Skill.img"].parse()
        sounds = fixed_source(stack, "Sound", hashes)["Skill.img"].parse()
        looks = fixed_source(stack, "Character", hashes)
        gun = properties(looks[f"Weapon/{parts['weapon']:08d}.img"].parse().get("info"))
        require(gun["afterImage"] == "gun" and gun["attackSpeed"] == 5, "unsupported captain weapon")
        ship_frames(looks["TamingMob/01932000.img"].parse(), out)
        codec = cms.Codec(None, ["Sound"])
        for key, rank in RANKS.items():
            node = books[key[:-4] + ".img"].parse().get("skill").get(key)
            if node.get("weapon"):
                require(node.get("weapon").value == 49, key)
            data = {}
            for name in ("icon", "effect", "effect0", "hit", "mob", "ball", "keydown", "special"):
                if node.get(name):
                    data[name] = record(node.get(name), f"{key}/{name}", images, out)
            # Tail marker and static cannon ball have no authored delay.
            if key == "5201004":
                data["effect"]["10"].setdefault("delay", 90)
            if key == "5221007":
                data["ball"]["0"].setdefault("delay", 60)
            sound = sounds.get(key)
            use = "Use2" if key == "5201002" else "Use"
            action = node.get("action").get("0").value if node.get("action") else None
            if key == "5201002":
                action = node.get("prepare").get("action").value
            skills[key] = dict(data=data, rank=rank, action=action, name=labels.get(key).get("name").value,
                               level=tree(node.get("level").get(str(rank))),
                               useSound=audio(codec, sound.get(use), out / key / "Use.mp3"),
                               hitSound=audio(codec, sound.get("Hit"), out / key / "Hit.mp3") if sound.get("Hit") else None)
        actions = [skills[key]["action"] for key in ("5201004", "5210000", "5201002")]
        rows = body_frames(looks[f"{parts['body']:08d}.img"].parse(), actions)
    with redirect_stdout(sys.stderr):
        extract_avatar(source.WZ, out, rows, parts)
    return dict(weaponId=parts["weapon"], body=parts["body"], actions=actions, images=images,
                skills=skills, archives=hashes)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("parser", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--wz", type=Path, default=source.WZ)
    args = parser.parse_args()
    source.WZ = args.wz
    cms.load_dependencies(args.parser)
    print(json.dumps(extract(args.out), ensure_ascii=False))
