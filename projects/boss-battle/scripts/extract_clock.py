"""Read the five Time Tower templates and their reviewed clips from this checkout."""
import argparse
import json
from contextlib import ExitStack
from pathlib import Path

from PIL import Image, ImageDraw
from extract_altar import checked_clip
from extract_skills import PRODUCT, cms, digest, fixed_source, load, properties, require

STUDY = PRODUCT / "research/bosses/papulatus"


def simple(node, expected, path):
    result = {k: node.get(k).value for k, value in expected.items() if not isinstance(value, dict)}
    require(all(json.loads(json.dumps(v)) == expected[k] for k, v in result.items()), path)
    return result


def marker(dest):
    # Product-owned warning. Both the dashed outline and feet ticks use the collision footprint.
    image = Image.new("RGBA", (130, 100))
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, 129, 99), fill=(255, 45, 17, 48), outline=(130, 30, 0, 224), width=2)
    for offset in range(0, 130, 12):
        for y in (2, 95):
            draw.rectangle((offset, y, offset+6, y+2), fill=(255, 222, 69, 255))
    for offset in range(9, 90, 12):
        for x in (2, 125):
            draw.rectangle((x, offset, x+2, offset+6), fill=(255, 222, 69, 255))
    key = "mob/8500003/warning/0"
    path = dest / (key + ".png")
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path)
    return dict(width=130, height=100, key=key, sha256=digest(path.read_bytes()), origin=[65, 100])


def extract(parser, out):
    cms.load_dependencies(parser)
    assets = out / "content/[FSDB]adventure"
    bodies, fx = assets / "[resource]Mob", assets / "[resource]Effect"
    audio_dir = out / "clock"
    audio_dir.mkdir(exist_ok=True, parents=True)
    pins, catalog = load(STUDY / "archives.json"), load(STUDY / "skills.json")
    archives, templates, levels, shared = {}, [], {}, {}
    with ExitStack() as stack:
        images = fixed_source(stack, "Mob", archives)
        audio = fixed_source(stack, "Sound", archives)
        skills = fixed_source(stack, "Skill", archives)["MobSkill.img"].parse()
        sounds = audio["Mob.img"].parse()
        codec = cms.Codec(None, ["Sound"])
        require(all(pins[k] == v for k, v in archives.items()), "Time Tower archive mismatch")
        song = codec.sound_bytes(audio["Bgm09.img"].parse().get("TimeAttack"))
        require(digest(song) == load(STUDY / "field.json")["music"]["Bgm09/TimeAttack"]["sha256"], "TimeAttack")
        (audio_dir / "TimeAttack.mp3").write_bytes(song)
        for binding, data in catalog["levels"].items():
            skill, level = binding.split("/")
            node = skills.get(skill).get("level").get(level)
            rule = simple(node, data, binding)
            rule["visuals"] = {}
            for kind in ("affected", "effect", "mob", "mob0"):
                if kind not in data:
                    continue
                parent, status = cms.resolve_uol(node.get(kind))
                require(status == "ok", binding + kind)
                expected = data[kind]
                if kind == "affected":
                    rule["affectedPos"] = parent.get("pos").value
                    require(rule["affectedPos"] == expected["pos"], binding + "/pos")
                rows = checked_clip(node, data, skill+"00"+level, kind, fx, shared)
                if skill == "114":
                    require(all(r["width"] == r["height"] == 1 for r in rows), binding)
                    continue  # Both tracks are transparent placeholders.
                if skill == "100" and kind == "mob":
                    require(len(rows) == 1 and expected["icon"] == 1, binding)
                    rows[0]["delay"] = 100  # A static icon, removed by the status clock.
                rule["visuals"][kind] = rows
            levels[binding] = rule
        extras = {}
        for index in range(5):
            tid = str(8500000+index)
            sample = catalog["summons"][tid] if index >= 3 else load(STUDY / (tid + ".json"))
            raw, mob = images[tid + ".img"].parse(), sample["mob"]
            props = raw.get("info")
            info = simple(props, mob["info"], tid + "/info")
            if "revive" in mob["info"]:
                info["revive"] = str(props.get("revive").get("0").value)
                require(info["revive"] == str(mob["info"]["revive"]["0"]), tid + "/revive")
            info["skills"] = [simple(props.get("skill").get(k), v, tid + "/skill/" + k)
                              for k, v in mob["info"].get("skill", {}).items()]
            if index >= 3:
                info["selfDestruction"] = simple(props.get("selfDestruction"), mob["info"]["selfDestruction"], tid)
            artwork, actions, attacks = {}, {}, {}
            for name, spec in mob.items():
                if name in ("info", "jump"):
                    continue
                pose = name.startswith("skill")
                actions[name] = checked_clip(raw, mob, tid, name, fx if pose else bodies, shared if pose else artwork)
                if not name.startswith("attack"):
                    continue
                ref = spec["info"]
                node = raw.get(name).get("info")
                attack = simple(node, ref, tid + "/" + name)
                attack["range"] = simple(node.get("range"), ref["range"], name + "/range")
                for kind in ("effect", "hit"):
                    if kind in ref:
                        attack[kind] = checked_clip(node, ref, tid, name + "/" + kind, bodies, artwork)
                if "attach" in ref["hit"]:
                    attack["attach"] = node.get("hit").get("attach").value
                    require(attack["attach"] == ref["hit"]["attach"], name)
                if "effect0" in ref:
                    group = node.get("effect0")
                    extra = simple(group, ref["effect0"], name + "/effect0")
                    extra["tracks"] = [checked_clip(group, ref["effect0"], tid, name+"/effect0/"+str(n), fx, shared)
                                       for n in range(5)]
                    extras[name] = extra
                attacks[name] = attack
            clips = {}
            folder = audio_dir / tid
            folder.mkdir(exist_ok=True)
            for name, ref in sample["sounds"].items():
                sound, status = cms.resolve_uol(sounds.get(tid).get(name))
                require(status == "ok", tid + "/" + name)
                data = codec.sound_bytes(sound)
                require(codec.sound_ext(data) == "mp3" and digest(data) == ref["sha256"], name)
                (folder / (name + ".mp3")).write_bytes(data)
                clips[name] = dict(sha256=ref["sha256"])
            templates.append(dict(templateId=tid, info=info, actions=actions, attacks=attacks, audio=clips))
    return dict(archives=archives, templates=templates, levels=levels, extras=extras, marker=marker(fx))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parser-root", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    print(json.dumps(extract(args.parser_root, args.out), separators=(",", ":")))
