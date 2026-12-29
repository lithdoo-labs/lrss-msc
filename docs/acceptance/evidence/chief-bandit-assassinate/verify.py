"""Read the pinned sources locally. Only --write replaces the adjacent evidence tables."""
import argparse
import csv
import io
import json
import re
import subprocess
import sys
from contextlib import ExitStack
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
WT = ROOT / "projects/world-travel"
sys.path.insert(0, str(ROOT / "projects/shared/avatar-presets"))
from extract_presets import cms, body_frames, digest, fixed_source, load, properties, require
from extract_mages import audio, tree

PINS = {"maplestory-v62-decomp": "e7e4ca75337fbb9581127614f7de8b6bfa83e4be",
        "openms": "07994de02756356e3e025e3aca9e79433898d2c8"}
ID = "4221001"
ACTIONS = ("assassination", "assassinationS")


def csv_text(rows):
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return out.getvalue()


# Anchor records only. Keep the index tied to the actual enclosing wrapper:
# two overlapping lifts cover the same damage instructions.
RANGES = """
2f 4332 4343 status-read
99 1190 1202 status-clock
99 1903 1932 status-value-and-expiry
99 5467 5488 same-mask-timestamp
9a 177 183 timestamp-read
9a 187 198 timestamp-write
66 1321 1333 input-exception
ee 2003 2019 skill-dispatch-subtractions
ee 2063 2064 dispatch-jump
ee 1688 1692 dispatch-call
ee 2382 2403 melee-entry
ee 2410 2427 nonzero-required
e9 2116 2137 status-skill-crosscheck
e9 3041 3051 input-exception
e9 4107 4114 skill-id
e9 4156 4169 start-and-movement
e9 4185 4222 support-and-field-bit
ef 331 337 flash-jump-opposite-test
e9 4250 4252 other-movement-skill
e9 4269 4292 follow-only-landing-and-action
e9 4316 4320 facing
e9 4530 4539 rank-count
e9 4596 4636 mirror-and-translate
e9 4647 4676 filter-and-empty-list
75 2076 2078 count-limit
75 2125 2134 same-object-filter
75 2157 2178 body-intersection
e9 4956 4967 action
e9 4988 4999 release-ratio
e9 5081 5103 initial-dark-sight
e9 5125 5131 initial-visual
e9 5132 5145 follow-visual-and-other-skill
e4 5174 5190 visual-argument
e9 5175 5203 lines-initial-vs-follow
e9 5344 5362 physical-call
e9 5428 5457 base-time
e9 5671 5695 cumulative-increments
e9 5733 5759 queue-and-next-line
e9 5779 5788 target-and-line-counts
e9 5878 5894 phase-and-facing
e9 5905 5919 no-target-and-object
e9 6047 6053 first-type-gate
e9 6076 6095 target-count-and-object
eb 756 774 remember-deadline
13 2566 2584 weapon-type
ef 1314 1359 retry-once
e8 5384 5395 retry-before-position-consumption
f4 2810 2812 frame-clock
ef 1085 1112 landing-guards
ef 1158 1189 forward-distance
ef 1192 1224 choose-support
e9 6180 6215 second-cue-and-landing
e9 2374 2416 consume-position
f4 5739 5761 sound-selector
9b 317 358 action-specific-rank-reads
9b 359 397 status-can-modify-crit
9b 2624 2640 damage-field
9b 2683 2688 percent
9b 2699 2708 critical-gate
9b 2719 2751 critical-addition
9b 2823 2867 elapsed-clamp-and-multiply
9b 5375 5419 same-address-second-lift
f2 5051 5060 remote-effect-argument
f3 1191 1210 remote-increments
f3 1244 1261 remote-enqueue
"""


def anchors(ref):
    for folder, pin in PINS.items():
        def git(*args):
            return subprocess.check_output(["git", "-C", str(ref / folder), *args], text=True).strip()
        require(git("rev-parse", "HEAD") == pin and not git("status", "--porcelain"), folder)
    repo = ref / "maplestory-v62-decomp"
    for function, expected in {
        "00665371": ["timeGetTime()", "FUN_00668bf7()"],
        "0066c1d7": ["timeGetTime()", "param_10 == 0x3a"],
        "007d3e08": ["case 0x1e:", "case 0x1f:", "0x875)"],
    }.items():
        body = (repo / "src/c/gmsv62" / f"FUN_{function}.c").read_text(encoding="utf8")
        require(all(needle in body for needle in expected), function)
    statuses = {r["addr"]: r["status"] for r in csv.DictReader(
        (repo / "PROGRESS.csv").read_text(encoding="utf8").splitlines()) if r["module"] == "GMSv62"}
    cache, results = {}, []
    for spec in RANGES.strip().splitlines():
        suffix, start, end, topic = spec.split()
        chunk = "001" + suffix
        if chunk not in cache:
            src = repo / "src/lifted/msmain" / f"chunk_{chunk}.c"
            cache[chunk] = src.read_text(encoding="utf8").splitlines()
        lines = cache[chunk]
        a, b = int(start), int(end)
        wrapper = next(x for x in lines[a-1::-1] if x.startswith("void f_msmain_") and "{" in x)
        fn = re.search(r"msmain_([0-9a-f]{8})", wrapper)[1]
        block = lines[a-1:b]
        pcs = [re.search(r"/\* ([0-9a-f]{8}) ", line)[1] for line in block]
        results.append(dict(topic=topic, chunk=chunk, line=a, endLine=b, firstPc=pcs[0], lastPc=pcs[-1],
                            function=fn, status=statuses[fn], sha256LF=digest("\n".join(block).encode())))
    return results


def keys(n):
    return [f.name for f in n.children()]


def read_local():
    results = WT / "research/result"
    slots = (results / "map/MOTION-SLOT-NAMES.csv").read_text(encoding="utf8").splitlines()
    require([slots[n].split(",")[2] for n in (65, 66)] == list(ACTIONS), "motion slots")
    archive = results / "stage-readiness/forensics/T088-FIELD-9E6CA4-CFG.txt"
    excerpt = archive.read_text(encoding="utf8").splitlines()[652:662]
    for i, token in [(0, "0098DC24"), (4, "push 0x1f4"), (5, "push 0x406849"), (9, "call 0x93cb27")]:
        require(token in excerpt[i], token)
    return dict(motionRows=slots[65:67], t088Lines653to662Sha256LF=digest("\n".join(excerpt).encode()))


def map_input(archive, map_id):
    key = f"Map/Map{map_id[0]}/{map_id}.img"
    root = archive[key].parse()
    info = properties(root.get("info"))
    segments = [dict(layer=int(layer.name), platform=int(platform.name), id=int(line.name),
                     **{k: line.get(k).value for k in ("x1", "y1", "x2", "y2")})
                for layer in root.get("foothold").children() for platform in layer.children()
                for line in platform.children()]
    return dict(path=key, mapId=map_id, mapEnvironment={k: info[k] for k in ("swim", "fieldLimit")},
                footholdCollisionPlan=dict(segments=segments))


def inspect(parser):
    pins = load(WT / "scripts/source-build/reviewed-pins.json")["parser"]
    for path, sha in pins["files"].items():
        require(digest((parser / path).read_bytes()) == sha, path)
    cms.load_dependencies(parser)
    data = dict(parserRevision=pins["revision"], parserFiles=len(pins["files"]), archives={},
                local=read_local(), manuals={}, visuals={}, sounds={})
    levels, frames = [], []
    with ExitStack() as stack:
        books, char, strings, sound, item, maps = (
            fixed_source(stack, name, data["archives"])
            for name in ("Skill", "Character", "String", "Sound", "Item", "Map"))
        names = strings["Skill.img"].parse()
        items = item["Consume/0229.img"].parse()
        labels = strings["Consume.img"].parse()
        for key in ["2290092", "2290093"]:
            info = items.get("0" + key).get("info")
            rec = data["manuals"][key] = dict(label=tree(labels.get(key)), **{
                k: tree(info.get(k)) for k in ("masterLevel", "success", "reqSkillLevel", "skill")})
            require("职业：侠盗" in rec["label"]["desc"] and str(rec["skill"]["0"]) == ID, key)
        data["bookName"] = {k: names.get(k).get("bookName").value for k in ("420", "421", "422")}
        skill = books["422.img"].parse().get("skill").get(ID)
        hidden = books["400.img"].parse().get("skill").get("4001003")
        data["darkSight"] = dict(label=names.get("4001003").get("h20").value,
                                 level=tree(hidden.get("level").get("20")))
        text = tree(names.get(ID))
        data.update(skillId=ID, name=text["name"], description=text["desc"], fields=keys(skill),
                    action=tree(skill.get("action")), weapon=skill.get("weapon").value,
                    skillType=skill.get("skillType").value, invisible=skill.get("invisible").value)
        require(data["weapon"] == 33 and data["skillType"] == 4 and "hit" not in data["fields"], ID)
        for rank, node in enumerate(skill.get("level").children(), 1):
            row = tree(node)
            lt, rb = row.pop("lt"), row.pop("rb")
            label = text[row["hs"]]
            mp, percent, seconds, critical, prop = map(int, re.findall(r"\d+", label))
            require(int(node.name) == rank and row["hs"] == f"h{rank}" and
                    [mp, percent*5, seconds, critical, prop] ==
                    [row[k] for k in ("mpCon", "damage", "time", "criticalDamage", "prop")], label)
            require((lt, rb, row["mobCount"], row["attackCount"]) ==
                    ((-100, -120), (-10, 0), 1, 3), label)
            levels.append(dict(rank=rank, **row, left=lt[0], top=lt[1], right=rb[0], bottom=rb[1],
                               textPercent=percent, label=label))
        require(len(levels) == 30 and levels[-1]["damage"] == 600, "levels")
        data["level30"] = tree(skill.get("level").get("30"))
        for branch in ("effect", "special"):
            group, elapsed = skill.get(branch), 0
            for index, ref in enumerate(c for c in group.children() if c.name.isdecimal()):
                art, status = cms.resolve_uol(ref)
                require(status == "ok" and isinstance(art, cms.WzCanvasProperty) and int(ref.name) == index, branch)
                image = cms.decode_scaled_canvas(art, cms.decode_canvas).convert("RGBA")
                props = properties(art)
                x, y = props["origin"]
                frames.append(dict(path=f"{branch}/{index}", startRawMs=elapsed, delayMs=props["delay"],
                                   width=image.width, height=image.height, originX=x, originY=y,
                                   maxAlpha=image.getchannel("A").getextrema()[1],
                                   z=props.get("z"), link=None if ref is art else ref.value,
                                   rgbaSha256=digest(image.tobytes())))
                elapsed += props["delay"]
            data["visuals"][branch] = dict(rawMs=elapsed, count=index+1,
                                           action=group.get("action").value if group.get("action") else None)
        require([(v["count"], v["rawMs"]) for v in data["visuals"].values()] == [(25, 1960), (10, 600)], "fx")
        parts = load(ROOT / "projects/shared/avatar-presets/chief-bandit.json")
        data["body"] = body_frames(char[f"{parts['body']:08d}.img"].parse(), ACTIONS)
        info = properties(char[f"Weapon/{parts['weapon']:08d}.img"].parse().get("info"))
        data["dagger"] = dict(id=parts["weapon"], speed=info["attackSpeed"], sfx=info["sfx"],
                              afterImage=info["afterImage"])
        require(data["dagger"]["id"] == 1332027 and data["dagger"]["speed"] == 4, "dagger")
        codec = cms.Codec(None, ["Sound"])
        voices = sound["Skill.img"].parse()
        for voice in voices.get(ID).children():
            target = voices.get("4121001").get(voice.name)
            result = audio(codec, voice, None)
            require(voice.value == "../4121001/" + voice.name and result == audio(codec, target, None), voice.name)
            data["sounds"][voice.name] = dict(uol=voice.value, **result)
        require(set(data["sounds"]) == {"Use", "Use2"}, "sounds")
        fields = {k: map_input(maps, k) for k in ("200090010", "220080001", "230000000", "230040420", "280030000")}
        data["maps"] = {k: dict(path=f["path"], **f["mapEnvironment"],
                                segments=len(f["footholdCollisionPlan"]["segments"])) for k, f in fields.items()}
    return data, levels, frames, fields


def proposals(data):
    # These are model inputs for comparison, never 079 runtime measurements.
    rules = data["level30"]
    rows = []
    for t in (0, 100, 2999, 3000, 5999, 6000, 8999, 9000, 11999, 12000, 12001, 199980):
        steps = 1 + min(t//1000, rules["time"])//3
        base = rules["damage"] // 5
        pct = base * steps
        rows.append(dict(hiddenMs=t, steps=steps, candidatePercent=pct,
                         ifRawTimesSteps=rules["damage"] * steps,
                         ifBase100AndAddBeforeSteps=(base + rules["criticalDamage"] - 100) * steps,
                         ifBase100AndMultiplyCritical=pct * rules["criticalDamage"] // 100))
    require([r["candidatePercent"] for r in rows[3::2]] == [240, 360, 480, 600, 600], "charge")
    require(rows[-1]["ifBase100AndAddBeforeSteps"] == 1350, "add before steps")
    return rows


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--references", type=Path, default=ROOT / ".work/references")
    cli.add_argument("--parser", type=Path, default=WT / ".work/source-build/parser")
    cli.add_argument("--write", action="store_true")
    args = cli.parse_args()
    ref = args.references.resolve()
    index = anchors(ref)
    data, levels, frames, maps = inspect(args.parser.resolve())
    sample = dict(data=data, maps=maps)
    runs = json.loads(subprocess.check_output(["node", str(HERE / "probe.mjs"), str(ref / "openms")],
                                             cwd=ROOT, input=json.dumps(sample), encoding="utf8"))
    timing = runs.pop("timing")

    def pretty(obj):
        return json.dumps(obj, ensure_ascii=False, indent=2) + "\n"

    files = {"cms079.json": pretty(data), "levels.csv": csv_text(levels), "frames.csv": csv_text(frames),
             "gms062.csv": csv_text(index), "damage.csv": csv_text(proposals(data)),
             "timeline.csv": csv_text(timing), "experiments.json": pretty(dict(references=PINS, **runs))}
    for name, content in files.items():
        path = HERE / name
        if args.write:
            path.write_text(content, encoding="utf8", newline="\n")
        else:
            require(path.read_text(encoding="utf8") == content, name)
        print(name, len(content.splitlines()), digest(content.encode()))


if __name__ == "__main__":
    main()
