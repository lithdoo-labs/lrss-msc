"""Compile the shared thief movement skills and the equipped weapon's combat assets."""
import argparse
import json
import sys
from contextlib import ExitStack, redirect_stdout
from pathlib import Path

import extract_presets as source
from extract_avatar import extract_avatar
from extract_mages import audio, tree
from extract_presets import PRESETS, body_frames, cms, fixed_source, load, record, require


def partner_frames(node, body, actions, key, images, out):
    # Resolve body aliases first, then resolve any UOL on the special layer.
    # The resulting table is indexed by the displayed avatar frame, not elapsed time.
    mapping, frames, indices = {}, {}, {}
    for action, rows in body_frames(body, actions).items():
        mapping[action] = []
        for i, row in enumerate(rows):
            pose, index = row.get("action", action), row.get("frame", i)
            name = (pose, index)
            if name not in indices:
                frame, status = cms.resolve_uol(node.get(pose).get(str(index)))
                require(status == "ok" and isinstance(frame, cms.WzCanvasProperty), str(name))
                indices[name] = len(frames)
                path = str(len(frames))
                frames[path] = record(frame, key + "/special/" + path, images, out)
            mapping[action].append(indices[name])
    return frames, mapping


def extract(out, night_lord=False):
    parts = load(PRESETS / ("night-lord.json" if night_lord else "chief-bandit.json"))
    weapon = parts["weapon"]
    hashes, skills, images = {}, {}, {}
    with ExitStack() as stack:
        books = fixed_source(stack, "Skill", hashes)
        names = fixed_source(stack, "String", hashes)["Skill.img"].parse()
        sound_book = fixed_source(stack, "Sound", hashes)
        sounds = sound_book["Skill.img"].parse()
        looks = fixed_source(stack, "Character", hashes)
        basic = fixed_source(stack, "Effect", hashes)["BasicEff.img"].parse()
        codec = cms.Codec(None, ["Sound"])
        extra = {}
        if night_lord:
            stabs = ("stabO1", "stabO2", "proneStab")
            choices = (("4121007", 30), ("4111005", 30), ("4111002", 30))
            passive = books["400.img"].parse().get("skill").get("4000001")
            extra["reach"] = 200 + passive.get("level").get("8").get("range").value
        else:
            choices = (("4211002", 30), ("4201005", 30), ("4211003", 20), ("4211006", 30), ("4221001", 30))
        for key, rank in (*choices[:2], ("4001003", 20), *choices[2:], ("4111006", 20)):
            node = books[key[:-4] + ".img"].parse().get("skill").get(key)
            if key in ("4211002", "4201005", "4221001"):
                require(node.get("weapon").value == weapon // 10000 % 100 == 33, key)
            data = {}
            for branch in node.children():
                if branch.name in ("hit", "effect", "icon", "mob"):
                    data[branch.name] = record(branch, key + "/" + branch.name, images, out)
            if key == "4221001":
                require(node.get("skillType").value == 4 and not node.get("hit"), key)
                data["special"] = record(node.get("special"), key + "/special", images, out)
            if key == "4111002":
                data["effect0"] = record(node.get("effect0"), key + "/effect0", images, out)
                data["dead"] = record(node.get("special").get("dead"), key + "/dead", images, out)
                poses = ["stand1", "walk1", "jump", "fly", "rope", "ladder", "prone", "sit", "alert",
                         "darksight", "avenger", "swingO1", "swingO2", "swingO3", *stabs]
                data["special"], extra["partnerPoses"] = partner_frames(
                    node.get("special"), looks[f"{parts['body']:08d}.img"].parse(), poses, key, images, out)
            if key == "4121007":
                require(node.get("weapon").value == 47 and not node.get("ball"), key)
                star = fixed_source(stack, "Item", hashes)["Consume/0207.img"].parse().get("02070007")
                data["ball"] = record(star.get("bullet"), key + "/ball", images, out)
            if key == "4111005":
                ball = node.get("ball")
                data["ball"] = record(ball, key + "/ball", images, out)
                require(data["ball"]["rotatePeriod"] == 400 and "delay" not in data["ball"]["0"], key)
                # Hold the single centered image for one rotation. No frame rate is authored.
                data["ball"]["0"]["delay"] = data["ball"]["rotatePeriod"]
                common = looks["Afterimage/hit.img"].parse().get("mace1")
                data["hit"] = {"0": record(common, key + "/hit/0", images, out)}
                data["hit"]["0"]["1"].setdefault("delay", 120)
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
            if key == "4221001":
                skills[key]["useSound2"] = sound["Use2"]
        actions = [s["action"] for s in skills.values() if s["action"]]
        if not night_lord:
            actions.append("assassinationS")
        if night_lord:
            actions.extend(["swingO1", "swingO2", "swingO3", *stabs])
        frames = body_frames(looks[f"{parts['body']:08d}.img"].parse(), actions)
        with redirect_stdout(sys.stderr):
            # Use the same validated weapon for the sprite layers, combat timing and sound.
            info = extract_avatar(source.WZ, out, frames, parts)
        after = looks[f"Afterimage/{info['afterImage']}.img"].parse().get("0")
        if night_lord:
            require(info["attack"] == 7 and info["afterImage"] == "swordOL" and info["sfx"] == "tGlove",
                    "Unexpected claw")
            area = {pose: {k: after.get(pose).get(k).value for k in ("lt", "rb")} for pose in stabs}
            voices = sound_book["Weapon.img"].parse().get(info["sfx"])
            extra["weaponSounds"] = {key: audio(codec, voices.get(key), out / (key + ".mp3"))
                                     for key in ("Attack", "Attack2")}
        else:
            require(info["attack"] == 1 and not after.get("savage"), "Unreviewed dagger action")
            area = {k: after.get("swingO1").get(k).value for k in ("lt", "rb")}
        return dict(body=parts["body"], weaponId=weapon, speed=info["attackSpeed"], area=area,
                    skills=skills, images=images, actions=actions, bodyFrames=frames, **extra)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("parser", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--wz", type=Path, default=source.WZ)
    parser.add_argument("--night-lord", action="store_true")
    args = parser.parse_args()
    source.WZ = args.wz
    cms.load_dependencies(args.parser)
    print(json.dumps(extract(args.out, args.night_lord), ensure_ascii=False))
