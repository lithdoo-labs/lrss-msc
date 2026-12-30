"""Read the four Adventurer bow skills and the equipped bow from the reviewed WZ."""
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
    parts = load(PRESETS / "archer.json")
    hashes, images, skills = {}, {}, {}
    with ExitStack() as stack:
        book, strings, sound, char = (fixed_source(stack, name, hashes)
                                      for name in ("Skill", "String", "Sound", "Character"))
        labels = strings["Skill.img"].parse()
        voices = sound["Skill.img"].parse()
        codec = cms.Codec(None, ["Sound"])
        bow = char[f"Weapon/{parts['weapon']:08d}.img"].parse()
        info = properties(bow.get("info"))
        require(info["attack"] == 3 and info["sfx"] == info["afterImage"] == "bow", "bow required")
        after = char["Afterimage/bow.img"].parse().get("0")
        area = {pose: {key: after.get(pose).get(key).value for key in ("lt", "rb")}
                for pose in ("swingT1", "swingT3", "proneStab")}
        actions = ["shoot1", *area]
        frames = body_frames(char[f"{parts['body']:08d}.img"].parse(), actions, aliases=char["00002000.img"].parse())
        eye = book["300.img"].parse().get("skill").get("3000002")
        reach = 300 + eye.get("level").get("8").get("range").value
        for key in ("3111004", "3111006", "3121003", "3121004"):
            node = book[key[:-4] + ".img"].parse().get("skill").get(key)
            require(node.get("weapon").value == parts["weapon"] // 10000 % 100 == 45, key)
            data = {}
            for branch in ("icon", "effect", "ball", "special", "hit", "prepare", "keydown", "keydownend"):
                if node.get(branch):
                    data[branch] = record(node.get(branch), key + "/" + branch, images, out)
            sound_set = {s.name: audio(codec, s, out / key / (s.name + ".mp3"))
                         for s in voices.get(key).children()}
            skills[key] = dict(name=labels.get(key).get("name").value, data=data, rank=30,
                               level=tree(node.get("level").get("30")), useSound=sound_set["Use"],
                               hitSound=sound_set.get("Hit"))
        weapon = sound["Weapon.img"].parse().get("bow")
        clips = {k: audio(codec, weapon.get(k), out / (k + ".mp3")) for k in ("Attack", "Attack2")}
        with redirect_stdout(sys.stderr):
            extract_avatar(source.WZ, out, frames, parts)
        return dict(body=parts["body"], weaponId=parts["weapon"], speed=info["attackSpeed"], area=area,
                    reach=reach, skills=skills, images=images, actions=actions, bodyFrames=frames,
                    weaponSounds=clips, weaponSfx="bow")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("parser", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--wz", type=Path, default=source.WZ)
    args = parser.parse_args()
    source.WZ = args.wz
    cms.load_dependencies(args.parser)
    print(json.dumps(extract(args.out), ensure_ascii=False))
