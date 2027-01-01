"""Build the arms and three core stages from the pinned CMS079 Mob and Sound archives."""
import argparse
import json
import io
import struct
import zlib

from PIL import Image
from contextlib import ExitStack
from pathlib import Path

from extract_boss import clip
from extract_skills import PRODUCT, cms, digest, fixed_source, load, properties, require

STUDY = PRODUCT / "research/bosses/zakum"


def compact_frame(dest, frame):
    """Lossless filter selection for the largest RGBA frames, after source verification."""
    path = dest / (frame["key"] + ".png")
    original = path.read_bytes()
    if len(original) < 4096:
        return
    with Image.open(io.BytesIO(original)) as img:
        if img.mode != "RGBA":
            return
        raw = img.tobytes()
        stride = img.width * 4
        rows = b"".join(b"\0" + raw[i:i+stride] for i in range(0, len(raw), stride))
        # Unfiltered scanlines keep runs of identical colours intact on sprite artwork.
        chunk = b"IDAT" + zlib.compress(rows, 8)
        plain = (original[:33] + struct.pack(">I", len(chunk)-4) + chunk +
                 struct.pack(">I", zlib.crc32(chunk)) + original[-12:])
        adaptive = io.BytesIO()
        img.save(adaptive, format="PNG", compress_level=8)
        best = min(original, plain, adaptive.getvalue(), key=len)
    if best is not original:
        with Image.open(io.BytesIO(best)) as candidate:
            require(candidate.size == (frame["width"], frame["height"]) and
                    digest(candidate.convert("RGBA").tobytes()) == frame["rgba"], frame["key"])
        path.write_bytes(best)
        frame["sha256"] = digest(best)


def checked_clip(source, reviewed, tid, action, dest, artwork):
    name = action.split("/")[-1]
    expected = reviewed[name]
    # Arm 3 attack1 skips 6 and 20. Keep original resource keys and play only recorded frames.
    indices = sorted(int(k) for k in expected if k.isdecimal())
    frames = clip(source.get(name), action, dest, tid, indices=indices)
    require(len(frames) == len(indices), tid + "/" + action)
    for i, frame in zip(indices, frames):
        row = expected[str(i)]
        canvas = row["canvas"]
        identity = (frame["width"], frame["height"], frame["rgba"])
        require(identity == (canvas["w"], canvas["h"], canvas["rgba"]), frame["key"])
        for name in ("origin", "delay", "lt", "rb", "head", "a0", "a1", "z0", "z1"):
            require(json.loads(json.dumps(frame.get(name))) == row.get(name), frame["key"] + "/" + name)
        rects = list(row.get("rect", {}).values())
        require(json.loads(json.dumps(frame.get("rect", []))) == rects, frame["key"] + "/rect")
        if identity not in artwork:
            compact_frame(dest, frame)
        # Preserve each logical frame even when it reuses an earlier image.
        frame["key"], frame["sha256"] = artwork.setdefault(identity, (frame["key"], frame["sha256"]))
    return frames


def birth_effects(stack, archives, levels, dest):
    """Only summon ids explicitly referenced by this encounter's admitted skills."""
    ids = {str(v["summonEffect"]) for k, v in levels.items() if k.startswith("200/") and "summonEffect" in v}
    if not ids:
        return {}
    root = fixed_source(stack, "Effect", archives)["Summon.img"].parse()
    result = {}
    for key in sorted(ids):
        require(key in ("1", "5"), "unreviewed summon effect " + key)
        node = root.get(key)
        delay = node.get("delay")
        frames = clip(node, key, dest, prefix="Summon/" + key)
        require((delay.value if delay else None) == {"1": None, "5": 660}[key] and
                [f.get("delay") for f in frames] == {"1": [None] * 4, "5": [90] * 12}[key],
                "summon timing " + key)
        result[key] = {"delay": delay.value if delay else 0, "frames": frames}
    return result


def attack_effects(spec, evidence, tid, name, dest, artwork):
    # Keep the root, group, and source frame clocks separate. WZ uses both
    # effect and effect0 for groups, with a flat effect0 on the core's first attack.
    branch = "effect0" if "effect0" in evidence else "effect"
    ref = evidence.get(branch)
    if not ref or (branch == "effect" and ref.get("effectType") != 2):
        return None
    node = spec.get(branch)
    path = name + "/" + branch
    params = {k: node.get(k).value for k, v in ref.items() if not isinstance(v, dict)}
    require(all(json.loads(json.dumps(v)) == ref[k] for k, v in params.items()), tid + "/" + path)
    if "effectType" in params:
        params["tracks"] = [checked_clip(node, ref, tid, path + "/" + str(n), dest, artwork)
                            for n in sorted(int(k) for k in ref if k.isdecimal())]
    else:
        params["tracks"] = [checked_clip(spec, evidence, tid, path, dest, artwork)]
    if branch == "effect0" and "effect" in evidence and evidence["effect"]["0"]["canvas"]["w"] == 1:
        placeholder = checked_clip(spec, evidence, tid, name + "/effect", dest, artwork)
        require(len(placeholder) == 1 and placeholder[0]["height"] == 1, tid + "/placeholder")
        params["placeholderMs"] = placeholder[0]["delay"]
    return params


def ordinary_attacks(source, reviewed, tid, dest, artwork, actions, warnings, core_effects, extras):
    attacks = {}
    # Only stand-alone core effects are independent of a Mob component's
    # template identity. Arm and summon auxiliary artwork stays local.
    shared = core_effects if tid in ("8800000", "8800001", "8800002") else {}
    mirror = load(STUDY / "8800009.json")["mob"] if tid == "8800010" else None
    for name, action in reviewed.items():
        if not name.startswith("attack"):
            continue
        frames = checked_clip(source, reviewed, tid, name, dest, artwork)
        for i, frame in enumerate(frames):
            if "delay" not in frame:
                # BB4.0 hypothesis only. Arm 8 omits 15 delays in the mirrored attack.
                missing = (name == "attack1" and 8 <= i <= 22) or (name == "attack2" and i <= 14)
                require(tid == "8800010" and missing, frame["key"])
                frame["delay"] = mirror[name][str(i)]["delay"]
            require(frame["delay"] > 0 and (tid == "6300004" or all(k in frame for k in ("lt", "rb", "head"))), frame["key"])
        actions[name] = frames
        spec = source.get(name).get("info")
        evidence = action["info"]
        extra = attack_effects(spec, evidence, tid, name, dest.with_name("[resource]Effect"), warnings)
        if extra:
            extras.setdefault(tid, {})[name] = extra
        attack = {k: spec.get(k).value for k, v in evidence.items() if not isinstance(v, dict)}
        attack["range"] = properties(spec.get("range"))
        require(all(json.loads(json.dumps(v)) == evidence[k] for k, v in attack.items()), tid + "/" + name)
        require(attack["type"] in (0, 1, 3) and attack["attackAfter"] > 0, tid + "/" + name)
        if attack["type"] == 3:
            # These are standalone field effects. Share matching decoded images across core stages.
            folder = dest.with_name("[resource]Effect")
            attack["areaWarning"] = checked_clip(spec, evidence, tid, name + "/areaWarning", folder, warnings)
            require(all(f.get("delay", 0) > 0 for f in attack["areaWarning"]), name + "/areaWarning")
        if tid in ("8800000", "8800001", "8800002", "6300003", "6400003"):
            attack["effect"] = checked_clip(spec, evidence, tid, name + "/effect", dest, shared)
            require(all(f.get("delay", 0) > 0 for f in attack["effect"]), name + "/effect")
        attack["hit"] = checked_clip(spec, evidence, tid, name + "/hit", dest, shared)
        require(all(f.get("delay", 0) > 0 for f in attack["hit"]), name + "/hit")
        attach = spec.get("hit").get("attach")
        require((attach.value if attach else None) == evidence["hit"].get("attach"), name + "/attach")
        if attach:
            attack["attach"] = attach.value
        attacks[name] = attack
    return attacks


def extract(parser, out):
    cms.load_dependencies(parser)
    archives, templates, warnings = {}, [], {}
    with ExitStack() as stack:
        images = fixed_source(stack, "Mob", archives)
        sound_images = fixed_source(stack, "Sound", archives)
        sounds = sound_images["Mob.img"].parse()
        skill_root = fixed_source(stack, "Skill", archives)["MobSkill.img"].parse()
        catalog = load(STUDY / "skills.json")
        levels = {}
        codec = cms.Codec(None, ["Sound"])
        pins = load(STUDY / "archives.json")
        require(all(pins[k] == v for k, v in archives.items()), "BB4.0 archive")
        audio_dir = out / "altar"
        audio_dir.mkdir(exist_ok=True)
        dest = out / "content/[FSDB]adventure/[resource]Mob"
        music = codec.sound_bytes(sound_images["Bgm06.img"].parse().get("FinalFight"))
        (audio_dir / "FinalFight.mp3").write_bytes(music)
        for binding, data in catalog["levels"].items():
            skill, level = binding.split("/")
            raw = skill_root.get(skill).get("level").get(level)
            entry = {k: v for k, v in data.items() if not isinstance(v, dict)}
            entry["visuals"] = {}
            for track in ("affected", "effect", "mob0", "mob", "tile"):
                if track not in data:
                    continue
                folder = dest.with_name("[resource]Effect")
                parent = raw.get(track)
                variants = list(data[track]) if track == "tile" else [None]
                for variant in variants:
                    name = track if variant is None else track + variant
                    node = parent if variant is None else parent.get(variant)
                    node, status = cms.resolve_uol(node)
                    require(status == "ok", binding + name)
                    rows = clip(node, name, folder, skill + "00" + level)
                    expected = data[track] if variant is None else data[track][variant]
                    if name == "affected":
                        pos = node.get("pos")
                        require((pos.value if pos is not None else None) == expected.get("pos"), binding + "/affected/pos")
                        if pos is not None:
                            entry["affectedPos"] = pos.value
                    for i, row in enumerate(rows):
                        ref = expected[str(i)]
                        require(row["rgba"] == ref["canvas"]["rgba"], binding + name)
                        identity = (row["width"], row["height"], row["rgba"])
                        row["key"], row["sha256"] = warnings.setdefault(identity, (row["key"], row["sha256"]))
                    entry["visuals"][name] = rows
            levels[binding] = entry
        births = birth_effects(stack, archives, levels, dest.with_name("[resource]Effect"))
        core_effects, extras = {}, {}
        for number in [*range(8800003, 8800011), *range(8800000, 8800003), *catalog["summons"]]:
            tid = str(number)
            source = images[tid + ".img"].parse()
            summon = tid in catalog["summons"]
            study = catalog["summons"][tid] if summon else load(STUDY / (tid + ".json"))
            reviewed = study["mob"]
            require(summon or source.get("info").get("noFlip").value == 1, tid)
            artwork, info, audio = {}, {}, {}
            actions = {name: checked_clip(source, reviewed, tid, name, dest, artwork)
                       for name in ("stand", "fly", "move", "hit1", "die1") if name in reviewed}
            if not summon and "regen" in reviewed:
                actions["regen"] = checked_clip(source, reviewed, tid, "regen", dest.with_name("[resource]Effect"), warnings)
            info["skills"] = list(reviewed["info"].get("skill", {}).values())
            for name in reviewed:
                if not name.startswith("skill"):
                    continue
                frames = checked_clip(source, reviewed, tid, name, dest.with_name("[resource]Effect"), warnings)
                for frame in frames:
                    if "delay" not in frame:
                        require(tid == "8800007", frame["key"])
                        frame["delay"] = 100  # BB fallback for the 15 missing delays on each arm 5 skill.
                actions[name] = frames
            attacks = ordinary_attacks(source, reviewed, tid, dest, artwork, actions, warnings, core_effects, extras)
            for key in ("maxHP", "maxMP", "bodyAttack", "hpRecovery", "mpRecovery", "pushed", "noFlip"):
                if key not in reviewed["info"]:
                    continue
                info[key] = source.get("info").get(key).value
                require(info[key] == reviewed["info"][key], tid + "/" + key)
            trigger = source.get("info").get("selfDestruction")
            if trigger:
                info["selfDestruction"] = properties(trigger)
                require(info["selfDestruction"] == reviewed["info"].get("selfDestruction"), tid + "/selfDestruction")
            revive = source.get("info").get("revive")
            successors = [c.value for c in revive.children()] if revive else []
            require(successors == list(reviewed["info"].get("revive", {}).values()), tid + "/revive")
            if successors:
                if summon:
                    info["children"] = [str(k) for k in successors]
                else:
                    require(len(successors) == 1, tid + "/revive")
                    info["revive"] = str(successors[0])
            for key in ("flySpeed", "speed", "boss"):
                if key in reviewed["info"]:
                    info[key] = reviewed["info"][key]
            folder = audio_dir / tid
            folder.mkdir(exist_ok=True)
            clips = ["Damage", "Die"]
            for attack in attacks:
                clips.extend(["Attack" + attack[6:], "CharDam" + attack[6:]])
            clips.extend(k for k in study["sounds"] if k.startswith("Skill") or k == "Regen")
            for name in clips:
                if name not in study["sounds"]:
                    continue
                node, status = cms.resolve_uol(sounds.get(tid).get(name))
                require(status == "ok", tid + "/" + name)
                data = codec.sound_bytes(node)
                sha = digest(data)
                require(codec.sound_ext(data) == "mp3" and sha == study["sounds"][name]["sha256"], name)
                (folder / (name + ".mp3")).write_bytes(data)
                audio[name] = dict(sha256=sha)
            templates.append(dict(templateId=tid, actions=actions, info=info, attacks=attacks, audio=audio))
    return dict(archives=archives, templates=templates, levels=levels, births=births, extras=extras)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parser-root", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    print(json.dumps(extract(args.parser_root, args.out), separators=(",", ":")))
