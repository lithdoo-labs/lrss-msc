"""Audit CMS079 and the proposed inputs. No WZ pixels or sound bytes are exported."""
import argparse
import csv
import io
import json
import sys
from collections import Counter
from contextlib import ExitStack
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
WT = ROOT / "projects/world-travel"
sys.path.insert(0, str(ROOT / "projects/shared/avatar-presets"))
import extract_presets as source
from extract_avatar import FOLDERS
from extract_mages import tree
from extract_presets import cms, digest, fixed_source, load, properties, require

JOBS = dict(zip("500 510 511 512 1500 1510 1511 1512".split(), [5, 8, 6, 10, 5, 7, 8, 0]))
# Proposed source variants. A transformed attack must have a body track on that morph.
# In normal form the uppercut is shared, but the two charged punches have distinct art.
BINDINGS = [
    ("brawler", "normal", "2000", "5001001", "5101003", "5111005", "5001002", "transform"),
    ("brawler", "transform", "1100", "5111006", "5121007", "5121003", "5101004", "super"),
    ("brawler", "super", "1101", "5121005", "5121004", "off", "5121001", "normal"),
    ("striker", "normal", "2000", "5101002", "5101003", "15100004", "15101003", "energy"),
    ("striker", "energy", "2000", "15101005", "5121002", "off", "15111007", "normal"),
]
TARGETS = {k for row in BINDINGS for k in row[3:7] if k.isdecimal()}
COMPARE = {"5110001", "5111002"}
NORMAL = "straight somersault backspin doubleupper dash screw eburster eorb wave".split()
MORPHS = {"1100": ["shockwave", "fist", "screw"], "1101": ["snatch", "demolition", "dragonstrike"]}


def encode(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def report(name, data, write):
    if name.endswith(".csv"):
        f = io.StringIO()
        out = csv.DictWriter(f, list(data[0]), lineterminator="\n")
        out.writeheader()
        out.writerows(data)
        text = f.getvalue()
    else:
        text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    path = HERE / name
    if write:
        path.write_text(text, encoding="utf8", newline="\n")
    require(path.read_text(encoding="utf8") == text, f"Mismatch: {name}")
    print(name, len(data), digest(text.encode()))


def resolve(node):
    item, status = cms.resolve_uol(node)
    require(status == "ok", f"{node.name}: {status}")
    return item


def image_key(item):
    rgba = cms.decode_scaled_canvas(item, cms.decode_canvas).convert("RGBA")
    return [rgba.width, rgba.height, digest(rgba.tobytes()), properties(item)]


def clips(owner, path, node):
    # Keep alternate branches separate. A missing delay is unknown, not a 0 ms frame.
    frames, meta = [], {}
    for ref in node.children():
        item = resolve(ref)
        if isinstance(item, cms.WzCanvasProperty):
            require(ref.name.isdecimal() and int(ref.name) == len(frames), (owner, path, ref.name))
            frames.append(image_key(item))
        elif list(item.children()):
            yield from clips(owner, path + "/" + ref.name, item)
        else:
            meta[ref.name] = item.value
    if frames:
        delays = [p.get("delay") for w, h, key, p in frames]
        total = sum(delays) if None not in delays else ""
        yield dict(id=owner, track=path, frames=len(frames), durationMs=total, delays=encode(delays),
                   sizes=encode([[w, h] for w, h, *_ in frames]),
                   origins=encode([p.get("origin") for *_, p in frames]), metadata=encode(meta),
                   sha256=digest(encode([frames, meta]).encode()))


def scan_skills(books, strings, sounds):
    # Preserve the installed ranks even after the new loadouts go live.
    equipped = load(HERE / "baseline.json")["config"]["levels"]
    names = strings["Skill.img"].parse()
    audio = sounds["Skill.img"].parse()
    codec = cms.Codec(None, ["Sound"])
    with (WT / "research/result/task057-string-data.csv").open(encoding="utf8", newline="") as f:
        index = {row[1]: row[2:4] for row in csv.reader(f) if row and row[0] == "Skill"}
    skills, levels, tracks, cues, icons = [], [], [], [], {}
    for job, count in JOBS.items():
        group = books[job + ".img"].parse().get("skill")
        require(len(list(group.children())) == count, job)
        for entry in sorted(group.children(), key=lambda n: n.name):
            key = entry.name
            text = properties(names.get(key))
            require(index[key] == [text["name"], text.get("desc", "").replace("\n", r"\n")], key)
            ranks = tree(entry.get("level"))
            require(sorted(map(int, ranks)) == list(range(1, len(ranks) + 1)), key)
            top = ranks[str(len(ranks))]
            extra = {}
            for prop in ["action", "prepare", "weapon", "req", "invisible", "masterLevel", "afterimage"]:
                if entry.get(prop):
                    extra[prop] = tree(entry.get(prop))
            if entry.get("tile/effectDistance"):
                extra["effectDistance"] = entry.get("tile/effectDistance").value
            focus = key in TARGETS | COMPARE
            rank = equipped.get(key, len(ranks))
            require(str(rank) in ranks, (key, rank))
            skills.append(dict(job=job, id=key, name=text["name"], maxRank=len(ranks),
                               baselineRank=equipped.get(key, ""), proposedRank=rank if key in TARGETS else "",
                               fields=encode(extra), maxLevel=encode(top)))
            if not focus:
                continue
            for r, params in ranks.items():
                require(text.get(params["hs"]), (key, r))
                levels.append(dict(id=key, rank=r, fields=encode(params)))
            for ref in entry.children():
                if ref.name.startswith(("effect", "hit")) or ref.name in ("keydown", "ball", "mob", "tile", "special", "affected"):
                    tracks.extend(clips(key, ref.name, resolve(ref)))
            icon = image_key(resolve(entry.get("icon")))
            require(icon[:2] == [32, 32], key)
            icons[key] = digest(encode(icon).encode())
            sound = audio.get(key)
            if sound is None:
                require(key == "15100004", key)
                continue
            for ref in resolve(sound).children():
                item = resolve(ref)
                data = codec.sound_bytes(item)
                require(len(data) == item.value and codec.sound_ext(data) == "mp3", (key, ref.name))
                cues.append(dict(id=key, cue=ref.name, source=item.parent.name + "/" + item.name,
                                 durationMs=item.length_ms, bytes=len(data), sha256=digest(data)))
    require(set(icons) == TARGETS | COMPARE, "missing skills")
    require(set(equipped) <= TARGETS, "installed skills must be accounted for")
    require(Counter(Counter(r["name"] for r in skills).values()) == {1: 19, 2: 15}, "job roster")
    return skills, levels, tracks, cues, icons


def bodies(chars, morphs):
    actions, gear = [], []
    frames = source.body_frames(chars["00002000.img"].parse(), NORMAL)
    poses = sorted({(r["action"], r["frame"]) for name in NORMAL for r in frames[name] if "action" in r})
    for slot, ident in load(WT / "content/initial-avatar.json").items():
        item = chars[f"{FOLDERS[slot]}{ident:08d}.img"].parse()
        if slot in ("face", "faceAcc"):
            require(item.get("default") and item.get("hit"), slot)
            gear.append(dict(slot=slot, id=ident, check="default,hit", absent=""))
        elif slot == "weapon":
            require(item.get("48") and not list(item.get("48").children()), "transparent knuckle")
            gear.append(dict(slot=slot, id=ident, check="transparent 48", absent=""))
        else:
            missing = [f"{p}/{n}" for p, n in poses if item.get(f"{p}/{n}") is None]
            gear.append(dict(slot=slot, id=ident, check=len(poses), absent=" ".join(missing)))
    for name in NORMAL:
        for idx, frame in enumerate(frames[name]):
            actions.append(dict(body=2000, action=name, frame=idx, delay=frame["delay"],
                                pose=frame["action"] + "/" + str(frame["frame"]),
                                move=encode(frame.get("move")), lt="", rb="", sha256=""))
    for key, names in MORPHS.items():
        body = morphs[key + ".img"].parse()
        require(not body.get("dash"), key + " dash now available")
        for name in names + ["stand", "walk", "alert", "jump", "prone", "fly", "sit", "ladder", "rope"]:
            for f in body.get(name).children():
                if f.name.isdecimal():
                    image = image_key(resolve(f))
                    p = image[-1]
                    actions.append(dict(body=int(key), action=name, frame=f.name, delay=p["delay"],
                                        pose="", move="", lt=encode(p.get("lt")), rb=encode(p.get("rb")),
                                        sha256=digest(encode(image).encode())))
    return actions, gear


def summary(skills, levels, tracks, sounds, actions):
    times = Counter()
    for row in actions:
        times[(row["body"], row["action"])] += abs(row["delay"])
    require(times[2000, "doubleupper"] == 1140 and times[1100, "screw"] == 840
            and times[1101, "dragonstrike"] == 1440, "body times")
    upper = [json.loads(l["fields"]) for l in levels if l["id"] == "5101003"]
    require(len(upper) == 20 and all(l["attackCount"] == "2" and "cooltime" not in l for l in upper), "uppercut")
    signatures = {(t["id"], t["track"]): t for t in tracks}
    require(signatures["5101003", "effect"]["durationMs"] == 1260, "effect overlap")
    require(signatures["5101004", "keydown"]["durationMs"] == 960 and
            signatures["15101003", "keydown"]["durationMs"] == 1440, "charge variants")
    pairs = {}
    for a, b in [("5101004", "15101003"), ("5110001", "15100004"), ("5111002", "15101005")]:
        comparisons = {}
        for rows, field in [(tracks, "track"), (sounds, "cue")]:
            def select(key):
                return {r[field]: r["sha256"] for r in rows if r["id"] == key}
            x, y = select(a), select(b)
            comparisons[field] = {p: ("different" if p in x and p in y else "only " + (a if p in x else b))
                                  if x.get(p) != y.get(p) else "same" for p in sorted(x.keys() | y.keys())}
        pairs[a + "/" + b] = comparisons
    names = {r["id"]: r["name"] for r in skills}
    buttons = []
    for job, state, body, lb, rb, north, east, next_state in BINDINGS:
        for key, ident in zip(["LB/Q", "RB/E", "Y/V", "B/X"], [lb, rb, north, east]):
            toggle = key == "Y/V"
            action = "" if toggle else json.loads(next(r["fields"] for r in skills if r["id"] == ident))["action"]["0"]
            ms = "" if toggle else times[int(body), action]
            require(toggle or ms > 0, (job, state, key))
            buttons.append(dict(job=job, state=state, body=body, key=key, id=ident, name=names.get(ident, "解除"),
                                nextState=next_state if toggle else "", action=action, bodyMs=ms,
                                activation="press" if toggle else "hold-release" if action == "screw"
                                else "repeat" if key in ("LB/Q", "RB/E") else "tap",
                                uppercutExtraMs=0 if action == "doubleupper" else ""))
    require(len({(b["job"], b["state"], b["key"]) for b in buttons}) == 20, "bindings")
    attacks = [b for b in buttons if b["action"]]
    require((len(attacks), len({a["id"] for a in attacks}), len({a["name"] for a in attacks})) == (15, 14, 13),
            "attack slots, ids, names")
    require({b["job"] for b in attacks if b["state"] == "normal" and b["key"] == "RB/E"
             and b["id"] == "5101003" and b["uppercutExtraMs"] == 0} == {"brawler", "striker"}, "uppercut")
    return buttons, pairs


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--sources", type=Path, default=ROOT)
    cli.add_argument("--write", action="store_true")
    args = cli.parse_args()
    base = args.sources.resolve()
    parser = base / "projects/world-travel/.work/source-build/parser"
    pin = load(WT / "scripts/source-build/reviewed-pins.json")["parser"]
    for name, expected in pin["files"].items():
        require(digest((parser / name).read_bytes()) == expected, name)
    source.WZ = base / "source-assets/cms079"
    require(load(source.WZ / "manifest.json") == load(ROOT / "source-assets/cms079/manifest.json"), "079 manifest")
    cms.load_dependencies(parser)
    hashes = {}
    with ExitStack() as stack:
        def archive(name):
            return fixed_source(stack, name, hashes)
        data = scan_skills(archive("Skill"), archive("String"), archive("Sound"))
        skills, levels, tracks, sounds, icons = data
        actions, gear = bodies(archive("Character"), archive("Morph"))
        effects = archive("Effect")["BasicEff.img"].parse()
        for name in ["Transform", "TransformOnLadder"]:
            tracks.extend(clips("BasicEff", name, effects.get(name)))
        ui = archive("UI")["Basic.img"].parse().get("KeyDownBar1")
        bar = {}
        for part in ("bar", "gauge", "graduation"):
            w, h, sha, _ = image_key(resolve(ui.get(part)))
            require((w, h) == ((1, 8) if part == "gauge" else (72, 12)), part)
            bar[part] = dict(width=w, height=h, rgba=sha)
    buttons, comparisons = summary(skills, levels, tracks, sounds, actions)
    raw = dict(parser=pin["revision"], archives=hashes, icons=icons, comparisons=comparisons, keyDownBar1=bar)
    for name, rows in [("bindings", buttons), ("skills", skills), ("levels", levels), ("actions", actions),
                       ("gear", gear), ("tracks", tracks), ("sounds", sounds)]:
        report(name + ".csv", rows, args.write)
    report("cms079.json", raw, args.write)


if __name__ == "__main__":
    main()
