"""Audit and export the playable mage skills, including summon-dependent bindings."""
import argparse
import json
from contextlib import ExitStack, redirect_stdout
from pathlib import Path
import sys

import extract_presets as source
from extract_presets import (PRESETS, body_frames, cms, digest, fixed_source,
                             load, properties, record, require)


def tree(node):
    require(not cms.is_uol(node), node.name)
    return {c.name: tree(c) for c in node.children()} if list(node.children()) else node.value


def audio(codec, sound, dest):
    node, status = cms.resolve_uol(sound)
    require(status == "ok", status)
    data = codec.sound_bytes(node)
    require(codec.sound_ext(data) == "mp3" and len(data) == node.value, sound.name)
    if dest:
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
    return {"sha256": digest(data), "durationMs": node.length_ms}


def extract(root):
    from extract_avatar import extract_avatar
    hashes, audit, presets = {}, {}, {}
    with ExitStack() as stack:
        books = fixed_source(stack, "Skill", hashes)
        looks = fixed_source(stack, "Character", hashes)
        sounds = fixed_source(stack, "Sound", hashes)["Skill.img"].parse()
        names = fixed_source(stack, "String", hashes)["Skill.img"].parse()
        effect = fixed_source(stack, "Effect", hashes)["BasicEff.img"].parse().get("Teleport")
        aliases = looks["00002000.img"].parse()
        codec = cms.Codec(None, ["Sound"])
        for spec in load(PRESETS / "mages.json"):
            role = spec["id"]
            dest = root / role if root else None
            parts = spec["parts"]
            body = looks[f"{parts['body']:08d}.img"].parse()
            images, skills, poses = {}, {}, {}
            keys = [spec[slot] for slot in ("attack", "secondary", "zone", "summon", "teleport") if slot in spec]
            for key in keys + list(spec.get("summonBindings", {}).values()):
                require(key.isdecimal() and len(key) in (7, 8) and key not in audit, key)
                book = key[:-4] + ".img"
                node = books[book].parse().get("skill").get(key)
                levels = list(node.get("level").children())
                rank = len(levels)
                require([l.name for l in levels] == list(map(str, range(1, rank + 1))), key)
                level = tree(levels[-1])
                action = node.get("action")
                actions = list(properties(action).values()) if action else []
                frames = body_frames(body, actions, aliases=aliases)
                if key == "2111002":
                    prepare = properties(node.get("prepare")).get("action")
                    require(prepare == "alert5" and actions == ["magic3"], "Explosion phase actions")
                    frames.update(body_frames(body, [prepare], aliases=aliases))
                    for alias, base in ((prepare, "alert"), (actions[0], "stand1")):
                        require(frames[alias] == [
                            {"action": base, "frame": i, "delay": delay}
                            for i, delay in enumerate((-300, 300, 300))], f"Unexpected {alias} frames")
                name = properties(names.get(key))["name"]
                out = dest
                sound = {s.name: audio(codec, s, out / key / (s.name + ".mp3") if out else None)
                         for s in sounds.get(key).children()}
                canvases = {}
                data = {}
                for branch in node.children():
                    if branch.name in ("icon", "prepare", "effect", "affected", "special", "hit", "ball", "tile", "mob", "summon"):
                        data[branch.name] = record(branch, key + "/" + branch.name, canvases, out)
                if key == spec["teleport"]:
                    require(not actions and level["range"] == 150, key)
                    data["effect"] = record(effect, key + "/effect", canvases, out)
                require(key + "/icon" in canvases and "Use" in sound, key)
                audit[key] = dict(book=book, name=name, rank=rank, level=level, actions=frames,
                                  sounds=sound, images=len(canvases), digest=digest(json.dumps(
                                      [data, canvases], sort_keys=True).encode()))
                images.update(canvases)
                skills[key] = dict(data=data, level=level, rank=rank, name=name, useSound=sound["Use"],
                                   hitSound=sound.get("Hit"), action=actions[0] if actions else None)
                poses.update(frames)
            if dest:
                with redirect_stdout(sys.stderr):
                    extract_avatar(source.WZ, dest, poses, parts)
            presets[role] = dict(images=images, skills=skills, body=parts["body"], weaponId=parts["weapon"],
                                 actions=list(dict.fromkeys(action for v in skills.values()
                                     for action in (v["data"].get("prepare", {}).get("action"), v["action"]) if action)), bodyFrames=poses)
    return dict(hashes=hashes, skills=audit), presets


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("parser", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--wz", type=Path, default=source.WZ)
    args = parser.parse_args()
    source.WZ = args.wz
    cms.load_dependencies(args.parser)
    audit, presets = extract(args.out)
    if args.out:
        require(json.loads(json.dumps(audit)) == load(PRESETS / "mage-evidence.json"), "Mage source mismatch")
        print(json.dumps(presets, ensure_ascii=False))
    else:
        print(json.dumps(audit, ensure_ascii=False, indent=2))
