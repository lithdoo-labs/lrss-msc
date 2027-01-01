"""Validate map-specific binding, clip, image and cue metadata against the local archives."""
import json
from contextlib import ExitStack

from extract_altar import birth_effects, checked_clip
from extract_skills import cms, digest, fixed_source, load, require


def simple(node, expected, path):
    result = {k: node.get(k).value for k, value in expected.items() if not isinstance(value, dict)}
    require(all(json.loads(json.dumps(v)) == expected[k] for k, v in result.items()), path)
    return result


def extract_creatures(parser, out, study, folder_name, template_ids, *, music=None):
    cms.load_dependencies(parser)
    assets = out / "content/[FSDB]adventure"
    bodies, fx = assets / "[resource]Mob", assets / "[resource]Effect"
    audio_dir = out / folder_name
    audio_dir.mkdir(exist_ok=True, parents=True)
    pins, catalog = load(study / "archives.json"), load(study / "skills.json")
    archives, templates, levels, shared = {}, [], {}, {}
    with ExitStack() as stack:
        images = fixed_source(stack, "Mob", archives)
        audio = fixed_source(stack, "Sound", archives)
        skills = fixed_source(stack, "Skill", archives)["MobSkill.img"].parse()
        sounds = audio["Mob.img"].parse()
        codec = cms.Codec(None, ["Sound"])
        require(all(pins[k] == v for k, v in archives.items()), folder_name + " archive mismatch")
        if music:
            group, key = music.split("/")
            song = codec.sound_bytes(audio[group + ".img"].parse().get(key))
            require(digest(song) == load(study / "field.json")["music"][music]["sha256"], key)
            (audio_dir / (key + ".mp3")).write_bytes(song)
        samples = {tid: catalog["summons"][tid] if tid in catalog["summons"] else load(study / (tid + ".json"))
                   for tid in template_ids}
        bindings = {str(b["skill"]) + "/" + str(b["level"]) for sample in samples.values()
                    for b in sample["mob"]["info"].get("skill", {}).values()}
        require(bindings <= catalog["levels"].keys(), "Missing monster skill level")
        for binding, data in catalog["levels"].items():
            if binding not in bindings:
                continue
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
                if skill in ("100", "140", "141") and kind == "mob":
                    require(len(rows) == 1 and expected["icon" if skill == "100" else "repeat"] == 1, binding)
                    rows[0]["delay"] = 100  # A static icon, removed by the status clock.
                rule["visuals"][kind] = rows
            levels[binding] = rule
        births = birth_effects(stack, archives, levels, fx)
        extras = {}
        for tid, sample in samples.items():
            raw, mob = images[tid + ".img"].parse(), sample["mob"]
            props = raw.get("info")
            info = simple(props, mob["info"], tid + "/info")
            if "revive" in mob["info"]:
                info["revive"] = str(props.get("revive").get("0").value)
                require(info["revive"] == str(mob["info"]["revive"]["0"]), tid + "/revive")
            info["skills"] = [simple(props.get("skill").get(k), v, tid + "/skill/" + k)
                              for k, v in mob["info"].get("skill", {}).items()]
            if "selfDestruction" in mob["info"]:
                info["selfDestruction"] = simple(props.get("selfDestruction"), mob["info"]["selfDestruction"], tid)
            artwork, actions, attacks = {}, {}, {}
            for name, spec in mob.items():
                if name in ("info", "jump"):
                    continue
                pose = name.startswith("skill")
                actions[name] = checked_clip(raw, mob, tid, name, fx if pose else bodies, shared if pose else artwork)
                if tid == "8510100" and name == "stand":
                    require(raw.get(name).get("zigzag").value == spec["zigzag"] == 1, tid)
                    info["zigzag"] = 1
                if not name.startswith("attack"):
                    continue
                ref = spec["info"]
                node = raw.get(name).get("info")
                attack = simple(node, ref, tid + "/" + name)
                attack["range"] = simple(node.get("range"), ref["range"], name + "/range")
                for kind in ("effect", "hit"):
                    if kind in ref:
                        attack[kind] = checked_clip(node, ref, tid, name + "/" + kind, bodies, artwork)
                if "areaWarning" in ref:
                    attack["areaWarning"] = checked_clip(node, ref, tid, name+"/areaWarning", fx, shared)
                if "attach" in ref["hit"]:
                    attack["attach"] = node.get("hit").get("attach").value
                    require(attack["attach"] == ref["hit"]["attach"], name)
                if "effect0" in ref:
                    group = node.get("effect0")
                    extra = simple(group, ref["effect0"], name + "/effect0")
                    tracks = extra["tracks"] = []
                    for n in map(str, range(5)):
                        track = ref["effect0"][n]
                        if "uol" in track:
                            link = group.get(n)
                            require(cms.is_uol(link) and link.value == track["uol"] == "0", tid + "/effect0/" + n)
                            require({k: v for k, v in track.items() if k != "uol"} == ref["effect0"]["0"], tid)
                            tracks.append(tracks[0])
                        else:
                            tracks.append(checked_clip(group, ref["effect0"], tid, name+"/effect0/"+n, fx, shared))
                    extras.setdefault(tid, {})[name] = extra
                attacks[name] = attack
            clips = {}
            folder = audio_dir / tid
            folder.mkdir(exist_ok=True)
            for name, ref in sample["sounds"].items():
                sound, status = cms.resolve_uol(sounds.get(tid).get(name))
                require(status == "ok", tid + "/" + name)
                data = codec.sound_bytes(sound)
                require(codec.sound_ext(data) == "mp3" and digest(data) == ref["sha256"], name)
                if name == "CharDan3":
                    require(ref["sha256"] == sample["sounds"]["CharDam3"]["sha256"], tid)
                    continue
                (folder / (name + ".mp3")).write_bytes(data)
                clips[name] = dict(sha256=ref["sha256"])
            templates.append(dict(templateId=tid, info=info, actions=actions, attacks=attacks, audio=clips))
    return dict(archives=archives, templates=templates, levels=levels, extras=extras, births=births)
