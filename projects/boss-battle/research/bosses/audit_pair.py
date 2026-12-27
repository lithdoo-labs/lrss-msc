"""Read CMS079 locally. Only emit measurement records, never frames or audio."""
import argparse
import json
import re
import sys
from contextlib import ExitStack
from io import BytesIO
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(HERE.parents[1] / "scripts"))
from extract_skills import cms, fixed_source, digest
from canvas_scale import decode_scaled_canvas
import extract_presets as presets


def numbers(d):
    return [d[k] for k in d if k.isdecimal()]


def audit(root, write):
    parser = root / "projects/world-travel/.work/source-build/parser"
    assert presets.load(parser / ".parser-view.json")["revision"] == "79344c95774a911adf93a4d43c67e5fc51fa6e76"
    presets.WZ = root / "source-assets/cms079"
    assert presets.load(presets.WZ / "manifest.json") == presets.load(ROOT / "source-assets/cms079/manifest.json")
    cms.load_dependencies(parser)
    hashes, pixels = {}, {}
    with ExitStack() as stack:
        def archive(name):
            return fixed_source(stack, name, hashes)

        mobs, strings, sound, maps, reactors = map(archive, ("Mob", "String", "Sound", "Map", "Reactor"))
        names = strings["Mob.img"].parse()
        books = strings["MonsterBook.img"].parse()
        locations = strings["Map.img"].parse().get("ossyria")
        item_names = strings["Etc.img"].parse().get("Etc")
        items = archive("Item")
        item_groups = {k: items[f"Etc/0{k}.img"].parse() for k in ("400", "403")}
        quests = archive("Quest")
        quest_names, checks, acts = (quests[k + ".img"].parse() for k in ("QuestInfo", "Check", "Act"))
        levels = archive("Skill")["MobSkill.img"].parse()
        audio = sound["Mob.img"].parse()
        codec = cms.Codec(None, ["Sound"])

        def clip(p):
            node, status = cms.resolve_uol(p)
            assert status == "ok"
            data = codec.sound_bytes(node)
            return dict(bytes=len(data), sha256=digest(data), format=codec.sound_ext(data),
                        **({"uol": p.value} if cms.is_uol(p) else {}))

        def tree(p):
            node, status = cms.resolve_uol(p)
            assert status == "ok", (p.name, status)
            d = {c.name: tree(c) for c in node.children()}
            if isinstance(node, cms.WzCanvasProperty):
                if node not in pixels:
                    with decode_scaled_canvas(node, cms.decode_canvas, region=cms.REGION) as img:
                        pixels[node] = dict(w=img.width, h=img.height, rgba=digest(img.convert("RGBA").tobytes()))
                        if write:
                            buf = BytesIO()
                            img.save(buf, format="PNG")
                            pixels[node]["png"] = len(buf.getvalue())
                d["canvas"] = pixels[node]
            if not d:
                return node.value
            if cms.is_uol(p):
                d["uol"] = p.value
            return d

        def context(mid, outside, quest_ids, item_ids):
            entrances = maps[f"Map/Map2/{outside}.img"].parse().get("portal")
            result = dict(maps={i: tree(locations.get(i)) for i in [outside, mid]},
                          approachMap=outside, portals=tree(entrances), quests={}, items={})
            for sid in item_ids:
                info = item_groups[sid[:3]].get("0"+sid).get("info")
                result["items"][sid] = dict(name=item_names.get(sid).get("name").value,
                    info={c.name: c.value for c in info.children()
                          if not cms.is_uol(c) and not isinstance(c, cms.WzCanvasProperty) and not list(c.children())})
            for qid in quest_ids:
                details = quest_names.get(qid)
                # Record explicit references, not the narrative or dialogue.
                mentions = {c.name: sorted(set(re.findall(r"#(?:o|t|i)\d+", c.value)))
                            for c in details.children() if c.name.isdecimal() and isinstance(c.value, str)}
                rules = {step.name: {v.name: tree(v) for v in step.children()
                                     if v.name in ("exp", "money", "pop", "item", "skill", "nextQuest")}
                         for step in acts.get(qid).children()}
                result["quests"][qid] = dict(name=details.get("name").value, textRefs=mentions,
                                            check=tree(checks.get(qid)), actSelected=rules)
            return result

        for folder, mid in (("papulatus", "220080001"), ("pianus", "230040420")):
            field = maps[f"Map/Map2/{mid}.img"].parse()
            scene = {k: tree(field.get(k)) for k in
                     ("info", "life", "reactor", "portal", "foothold", "ladderRope", "seat", "area")
                     if field.get(k)}
            music = [scene["info"]["bgm"]]
            bosses = {str(v["id"]) for v in numbers(scene["life"]) if v["type"] == "m"}
            if folder == "papulatus":
                assert not bosses
                bosses.add("8500000")  # OpenMS reactor hypothesis, not an entry in Map.wz.
                scene["clock"] = tree(reactors["2201004.img"].parse())
                scene["item"] = tree(item_names.get("4031179"))
                scene["npc"] = tree(strings["Npc.img"].parse().get("2041025"))
                music.append("Bgm09/TimeAttack")
                if "Reactor.img" in sound:
                    sfx = sound["Reactor.img"].parse().get("2201004")
                    if sfx:
                        scene["reactorSounds"] = {c.name: clip(c) for c in sfx.children()}
            scene["music"] = {s: clip(sound[s.split("/")[0]+".img"].parse().get(s.split("/")[1])) for s in music}
            records, spells, summons = {}, {}, {}
            todo, pending = set(), set()
            while bosses or todo or pending:
                if bosses or pending:
                    targets, group = (bosses, records) if bosses else (pending, summons)
                    sid = min(targets)
                    targets.remove(sid)
                    if sid in records or sid in summons:
                        continue
                    obj = tree(mobs[sid + ".img"].parse())
                    info = obj["info"]
                    targets.update(map(str, numbers(info.get("revive", {}))))
                    for ref in numbers(info.get("skill", {})):
                        todo.add((ref["skill"], ref["level"]))
                    for track in obj.values():
                        spec = track.get("info", {})
                        if "disease" in spec:
                            todo.add((spec["disease"], spec["level"]))
                    bank = audio.get(sid)
                    group[sid] = dict(name=names.get(sid).get("name").value, mob=obj,
                                      sounds={c.name: clip(c) for c in bank.children()} if bank else {})
                    print(folder, sid, len(pixels), flush=True)
                else:
                    skill, level = min(todo)
                    todo.remove((skill, level))
                    key = f"{skill}/{level}"
                    if key not in spells:
                        row = tree(levels.get(str(skill)).get("level").get(str(level)))
                        spells[key] = row
                        if skill == 200:
                            pending.update(map(str, numbers(row)))
            assert set(records) == ({"8500000", "8500001", "8500002"} if folder == "papulatus"
                                    else {"8510000", "8520000"})
            if folder == "papulatus":
                extra = context(mid, "220080000", "6361 6362 6363 7101 7102 7103 7104 7105 7107 7109 7302".split(),
                                "4031172 4031176 4031177 4031178 4031179 4031870 4001084".split())
            else:
                extra = context(mid, "230040410", ["3076", "7302"], ["4031253", "4001085"])
            extra["monsterBook"] = {}
            for sid in sorted(records.keys() | summons.keys()):
                book = books.get(sid)
                if book:
                    episode = book.get("episode").value
                    extra["monsterBook"][sid] = dict(
                        map=tree(book.get("map")), reward=tree(book.get("reward")),
                        episodeSha256=digest(episode.encode("utf8")), mentionsFireWeakness="害怕火属性攻击" in episode)
            yield folder, {**records, "field": scene, "context": extra, "skills": dict(levels=spells, summons=summons),
                           "archives": hashes}


def canonical(data):
    if isinstance(data, dict):
        return {k: canonical(v) for k, v in data.items() if not (k == "png" and "rgba" in data)}
    if isinstance(data, list):
        return list(map(canonical, data))
    return data


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--source-root", type=Path, default=ROOT)
    cli.add_argument("--write", action="store_true", help="replace the two research data sets only")
    args = cli.parse_args()
    for folder, files in audit(args.source_root, args.write):
        for stem, data in files.items():
            path = HERE / folder / (stem + ".json")
            if args.write:
                path.parent.mkdir(exist_ok=True)
                path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf8", newline="\n")
            else:
                assert canonical(presets.load(path)) == canonical(json.loads(json.dumps(data))), path
        print(folder, "evidence OK")
