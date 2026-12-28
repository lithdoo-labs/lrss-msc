"""Extract Chief Bandit skills and the equipped dagger's melee range."""
import argparse
import json
import sys
from contextlib import ExitStack, redirect_stdout
from pathlib import Path

import extract_presets as source
from extract_avatar import extract_avatar
from extract_mages import audio, tree
from extract_presets import PRESETS, body_frames, cms, fixed_source, load, properties, record, require


def extract(out):
    parts = load(PRESETS / "chief-bandit.json")
    weapon = parts["weapon"]
    hashes, skills, images = {}, {}, {}
    with ExitStack() as stack:
        books = fixed_source(stack, "Skill", hashes)
        names = fixed_source(stack, "String", hashes)["Skill.img"].parse()
        sounds = fixed_source(stack, "Sound", hashes)["Skill.img"].parse()
        looks = fixed_source(stack, "Character", hashes)
        basic = fixed_source(stack, "Effect", hashes)["BasicEff.img"].parse()
        info = properties(looks[f"Weapon/{weapon:08d}.img"].parse().get("info"))
        after = looks[f"Afterimage/{info['afterImage']}.img"].parse().get("0")
        require(info["attack"] == 1 and not after.get("savage"), "Unreviewed dagger action")
        area = {k: after.get("swingO1").get(k).value for k in ("lt", "rb")}
        codec = cms.Codec(None, ["Sound"])
        for key, rank in (("4211002", 30), ("4201005", 30), ("4001003", 20), ("4211003", 20),
                          ("4211006", 30), ("4111006", 20)):
            node = books[key[:-4] + ".img"].parse().get("skill").get(key)
            if key in ("4211002", "4201005"):
                require(node.get("weapon").value == weapon // 10000 % 100 == 33, key)
            data = {}
            for branch in node.children():
                if branch.name in ("hit", "effect", "icon", "mob"):
                    data[branch.name] = record(branch, key + "/" + branch.name, images, out)
            if key == "4211002":
                for name in ("remain", "effect"):
                    data[name] = record(basic.get("Assaulter").get(name), key + "/" + name, images, out)
            if key == "4111006":
                # Flash Jump keeps the locomotion pose. Flying1 belongs to 14101004.
                require(not node.get("action"), key)
                data["effect"] = record(basic.get("Flying"), key + "/effect", images, out)
            if key == "4001003":
                # Only these four CMS079 smoke frames omit delay. OpenMS uses 120 ms.
                for i in range(4):
                    data["effect"][str(i)].setdefault("delay", 120)
            sound = {s.name: audio(codec, s, out / key / (s.name + ".mp3")) for s in sounds.get(key).children()}
            skills[key] = dict(data=data, level=tree(node.get("level").get(str(rank))), rank=rank,
                               action=node.get("action").get("0").value if node.get("action") else None,
                               name=names.get(key).get("name").value,
                               useSound=sound["Use"], hitSound=sound.get("Hit"))
        actions = [s["action"] for s in skills.values() if s["action"]]
        frames = body_frames(looks[f"{parts['body']:08d}.img"].parse(), actions)
        with redirect_stdout(sys.stderr):
            extract_avatar(source.WZ, out, frames, parts)
        return dict(body=parts["body"], weaponId=weapon, speed=info["attackSpeed"], area=area,
                    skills=skills, images=images, actions=actions, bodyFrames=frames)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("parser", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--wz", type=Path, default=source.WZ)
    args = parser.parse_args()
    source.WZ = args.wz
    cms.load_dependencies(args.parser)
    print(json.dumps(extract(args.out), ensure_ascii=False))
