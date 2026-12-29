"""Read pinned local sources. Only --write may replace the adjacent evidence tables."""
import argparse
import array
import csv
import io
import json
import re
import struct
import subprocess
import sys
from collections import Counter, defaultdict
from contextlib import ExitStack
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
TRAVEL = ROOT / "projects/world-travel"
BOSS = ROOT / "projects/boss-battle"
sys.path.insert(0, str(ROOT / "projects/shared/avatar-presets"))
import extract_presets as source
from extract_presets import body_frames, cms, digest, fixed_source, load, properties, require
from extract_mages import audio, tree

GMS = "maplestory-v62-decomp"
REFS = {GMS: "e7e4ca75337fbb9581127614f7de8b6bfa83e4be",
        "openms": "07994de02756356e3e025e3aca9e79433898d2c8"}
NAMES = {"2301001": "快速移动", "2301002": "群体治愈", "2301005": "圣箭术",
         "2311004": "圣光", "2321003": "强化圣龙", "2321007": "光芒飞箭"}
# Selected instructions only. Retain the containing PROGRESS row and source line for inspection.
SITES = {
    "dispatch": "7b94e8 7b94ee 7b94f4 7b9514 7b951a 7b952e 7b9550 7b955f 7b9598 7b959e "
                "7b95b7 7b95bd 7b95c3 7b95c9 7b95d8 7b9b40 7b9c3c 7ba30e",
    "body": "40633b 406342 406348 406719 40671d 7ab37e 7ab388 7ab38f 7ab39c 7ab3c1 7ab405 "
            "7ab423 7ab429 7ab44e 7ab451 7ab466 7ab46d 7ab486 7ab4a8 7ab548 7ab54d 7ab559",
    "arrow": "7ab5de 7ab5ec 7ab6ab 7ab6e0 7ab6ea 7ab707 7ab72a 7ab744 7ab74b 7ab955 "
             "7ab95e 7ab972 7ab977 7ab987 7ab98c 7ab994 7ab9a6 7aba74 7aba92 7abaaf 7abaf9 "
             "5d588a 5d58a6 5d58b7 5d58e4 87acab 87acb5",
    "party": "7bad4e 7bad5d 615911 61594b 7bada7 7bade0 7badf6 7badfc 7bae05 7bae27 7bae3c "
             "7bd419 7bd45e 7bd471 7bd482 7bd49f 7bd4be 7bd4de 7bd4e2 7bd4f9 7bd50a",
    "area": "7ab605 7ab626 7abb30 7abb3b 7abb44 7abb51 7abb5e 7abb6b 7abcce 7abcd4 7abcf1 "
            "7abd13 7abd40 7abd54 7abd6e 7abdc3 7abdeb 7abdfd 7abe3f 7abe4b "
            "5da4e5 5da4ed 5da51e 5da525 5da538 5daedf 5d55fd 5d560c 5d5610 "
            "5d5634 5d5652 5d565f 5d566b 5d566e",
    "damage": "7abecc 7abecf 7abf17 7abf5b 66ea82 66ea9e 66eb4f 66eb54 66eb5f 66eb81 66eb90 66ec71 "
              "66e3bb 66e3ed 66e3f3 66e3fb 66e4ac 66e4af 66e4b7 66e4bd 66e4f3 66e4fe 66ee24 "
              "66ee39 66ee3e 66f48b 7ac033 7ac068 7ac08d 7ce28f 7ce29a 7ce2a1",
    "summon": "7bb613 67ae01 67ae0b 67ae11 67ae1f 67af57 67b17f 67b9e9 67ba08 67ba0f 67ba1e "
              "67ba26 67ba2e 67ba33 653317 65331f 653326 67c7b7 67c7de 67c800 67c807 67c80c "
              "67c819 67c821 67c824 67ca46 67ca8c 67ca9a 67cacd 67cad5 67cb02 67cb16 "
              "67cb36 67cb5c 67cb5f 67cb73 67cb83 67cbbf 67cbc7 67cc9a 67cdae 654380 65438a "
              "67cf04 67cf19 67cf23 67cf2b 67cf89 67d06c 67d20f 67d215 67eebf 67eef9 67f046 67f080",
    "teleport": "7ace9c 7ad273 7a5d59 7a5d5f 7a5d6b",
    "data-view": "8ecb60 8ecb62 8ecb64 8ecb66 8ed700 8ed702 8ed704 8ed706 8ed708 8ed70a 8ed70c 8ed70e 8ed70f",
}


def as_csv(rows):
    buf = io.StringIO()
    out = csv.DictWriter(buf, fieldnames=list(rows[0]), lineterminator="\n")
    out.writeheader()
    out.writerows(rows)
    return buf.getvalue()


def as_json(obj):
    return json.dumps(obj, indent=2, ensure_ascii=False) + "\n"


def check_references(root):
    for folder, expected in REFS.items():
        def git(*args):
            return subprocess.check_output(["git", "--no-optional-locks", "-C", str(root/folder),
                                            *args], text=True).strip()
        require(git("rev-parse", "HEAD") == expected and not git("status", "--porcelain"), folder)
    path = root/GMS
    pcs = {int(pc, 16): topic for topic, group in SITES.items() for pc in group.split()}
    progress = {}
    with (path/"PROGRESS.csv").open(encoding="utf8") as f:
        for row in csv.DictReader(f):
            if row["module"] != "GMSv62":
                continue
            start = int(row["addr"], 16)
            for pc in pcs:
                if start <= pc < start + int(row["size"]):
                    progress[pc] = row
    found = {}
    for chunk in sorted({pc >> 14 for pc in pcs}):
        name = f"chunk_{chunk:05x}.c"
        lines = (path/"src/lifted/msmain"/name).read_text(encoding="utf8").splitlines()
        for i, line in enumerate(lines, 1):
            m = re.search(r"/\* ([a-f0-9]{8}) (.+?) \*/", line)
            if not m or (pc := int(m[1], 16)) not in pcs or pc in found:
                continue
            fn = progress[pc]
            found[pc] = dict(topic=pcs[pc], pc=m[1], file=name, line=i, function=fn["addr"],
                             status=fn["status"], instruction=m[2])
    require(pcs.keys() == found.keys(), "Missing instruction " + str(pcs.keys()-found.keys()))
    return [found[pc] for pc in pcs]


def infer_constants(sites):
    # Data in this section was printed as 32-bit x86 instructions. Check contiguous widths
    # and decode the same bytes as little-endian doubles. No original executable is loaded.
    ops = {int(r["pc"], 16): r["instruction"] for r in sites if r["topic"] == "data-view"}
    encodings = {"xor esi, dword ptr [ebx]": "3333", "add byte ptr [eax], al": "0000",
                 "sar dword ptr [edi], cl": "d33f", "clc": "f8", "aas": "3f"}
    result = {}
    for name, start in [("healScale", 0x8ecb60), ("healCountFactor", 0x8ed700), ("flightMsPerPx", 0x8ed708)]:
        raw = b""
        while len(raw) < 8:
            pc = start + len(raw)
            op = ops[pc]
            if op.startswith("jecxz "):
                raw += struct.pack("Bb", 0xe3, int(op.split()[1], 16) - (pc+2))
            else:
                raw += bytes.fromhex(encodings[op])
        result[name] = dict(address=f"{start:08x}", inferredLittleEndian=raw.hex(" "),
                            candidate=struct.unpack("<d", raw)[0])
    return result


def measure(codec, leaf):
    result = audio(codec, leaf, None)
    raw = codec.sound_bytes(cms.resolve_uol(leaf)[0])
    pcm = subprocess.check_output(["ffmpeg", "-v", "error", "-f", "mp3", "-i", "pipe:0",
                                   "-ac", "1", "-ar", "24000", "-f", "s16le", "pipe:1"], input=raw)
    samples = array.array("h", pcm)
    if sys.byteorder != "little":
        samples.byteswap()
    energy = [sum(x*x for x in samples[i:i+240]) for i in range(0, len(samples)-239, 240)]
    peak = max(energy)
    require(peak > 0, "silent Use")
    active = [i*10 for i, e in enumerate(energy) if 1000*e >= peak]
    result["relativeMinus30dB"] = dict(firstWindowMs=active[0], peakWindowMs=energy.index(peak)*10,
                                       lastWindowMs=active[-1])
    return result


def inspect_mobs(archive, names, maps):
    # Current encounter roster including secondary forms, summons and mines.
    config = load(BOSS/"content/project.json")["mapMonsters"]
    rosters = {"deck": [config[0]["templateId"]],
               "zakum": [str(8800000+i) for i in range(11)] +
                        list(load(BOSS/"research/bosses/zakum/skills.json")["summons"]),
               "clock": config[2]["sequence"] + ["8500003", "8500004"],
               "pianus": ["8510000", "8520000", "8510100"]}
    boss = {k: group for group, items in rosters.items() for k in items}
    require(len(boss) == 26, "roster changed")
    # Recreate the M10.4 scope from the same lists as scripts/m10/scope.mjs.
    travel = (TRAVEL/"scripts/wz_fsdb/village-walk-map-ids.txt").read_text(encoding="utf8").split()
    travel.append("910000000")
    route = load(TRAVEL/"design/references/M9-HELIOS-ROUTE.json")
    travel.extend(map(str, route["east"] + route["west"]))
    for ids in load(TRAVEL/"scripts/m10/maps.json").values():
        travel.extend(ids)
    require(len(set(travel)) == len(travel) == 271, "WT scope changed")
    placements, locations, environments = defaultdict(set), {}, {}
    arenas = load(BOSS/"content/project.json")["mapIds"][1:]
    for mid in travel + arenas:
        field = maps[f"Map/Map{mid[0]}/{mid}.img"].parse()
        props = properties(field.get("info"))
        env = {key: props.get(key) for key in ("swim", "fieldLimit", "link")}
        if mid in arenas:
            environments[mid] = env
            continue
        local = Counter()
        for item in field.get("life").children() if field.get("life") else ():
            row = properties(item)
            if row.get("type") == "m":
                tid = str(int(row["id"]))
                placements[tid].add(mid)
                local[tid] += 1
        locations[mid] = dict(**env, monsters=dict(sorted(local.items())))
    stats, rows = Counter(), []
    for filename, img in sorted(archive.items()):
        if not filename.endswith(".img") or not filename[:-4].isdecimal():
            continue
        node = img.parse().get("info")
        if not node:
            continue
        k = str(int(filename[:-4]))
        props = properties(node)
        attr = props.get("elemAttr", "")
        match = re.search(r"H(\d)", attr, re.I)
        holy = match[1] if match else "-"
        undead = props.get("undead")
        stats[f"undead={undead},H={holy}"] += 1
        if k not in boss and not undead and not match:
            continue
        label = names.get(k)
        rows.append(dict(id=k, name=properties(label).get("name") if label else None, boss=props.get("boss"),
                         undead=undead, elemAttr=attr, H=holy, invincible=props.get("invincible"),
                         link=props.get("link"), encounter=boss.get(k), placementMaps=" ".join(sorted(placements.get(k, ())))))
    require({r["id"] for r in rows if r["encounter"]} == set(boss), "missing boss data")
    undead = {r["id"] for r in rows if r["undead"] == 1}
    examples = {k: v for k, v in locations.items() if undead.intersection(v["monsters"])}
    placed = sorted(undead.intersection(placements))
    require((len(undead), len(examples), len(placed)) == (151, 16, 14), "undead scope changed")
    return dict(templatesWithInfo=sum(stats.values()), crossTab=dict(sorted(stats.items())),
                bossRoster=rosters, arenas=environments, travelMaps=len(travel),
                travelUndeadIds=placed, travelMapsWithUndeadLife=examples), rows


def inspect(wz, parser):
    pins = load(TRAVEL/"scripts/source-build/reviewed-pins.json")["parser"]
    for path, sha in pins["files"].items():
        require(digest((parser/path).read_bytes()) == sha, path)
    cms.load_dependencies(parser)
    require(load(wz/"manifest.json") == load(source.WZ/"manifest.json"), "wrong WZ manifest")
    source.WZ = wz
    data = dict(references=REFS, parserPin=pins["revision"], parserFilesChecked=len(pins["files"]),
                archives={}, skills={}, controls={}, actions={})
    frames, levels = [], []

    def frame(path, index, item, start):
        canvas, status = cms.resolve_uol(item)
        require(status == "ok" and isinstance(canvas, cms.WzCanvasProperty), path)
        props = properties(canvas)
        image = cms.decode_scaled_canvas(canvas, cms.decode_canvas).convert("RGBA")
        x, y = props.get("origin", [None, None])
        frames.append(dict(path=path, frame=index, startMs=start, delayMs=props.get("delay"),
                           width=image.width, height=image.height, originX=x, originY=y, z=props.get("z"),
                           a0=props.get("a0"), a1=props.get("a1"), rgbaSha256=digest(image.tobytes())))
        return props.get("delay")

    def sequence(path, node):
        elapsed = 0
        items = [v for v in node.children() if v.name.isdecimal()]
        for i, item in enumerate(items):
            require(str(i) == item.name, path)
            delay = frame(path, i, item, elapsed)
            elapsed = elapsed + delay if elapsed is not None and delay is not None else None
        return dict(frames=len(items), totalMs=elapsed,
                    metadata={v.name: tree(v) for v in node.children() if not v.name.isdecimal()})

    with ExitStack() as stack:
        skill, string, char, effect, sound, mob, maps = (
            fixed_source(stack, f, data["archives"]) for f in ("Skill", "String", "Character", "Effect", "Sound", "Mob", "Map"))
        labels = string["Skill.img"].parse()
        voice = sound["Skill.img"].parse()
        body = char["00002000.img"].parse()
        codec = cms.Codec(None, ["Sound"])
        historical = (TRAVEL/"research/result/task057-string-data.csv").read_text(encoding="utf8").splitlines()
        for k in [*NAMES, "2311006", "2321008"]:
            node = skill[k[:-4]+".img"].parse().get("skill").get(k)
            raw = properties(node)
            label = properties(labels.get(k))
            ranks = [tree(rank) for rank in node.get("level").children()]
            action = list(properties(node.get("action")).values()) if node.get("action") else []
            entry = dict(name=label["name"], description=label["desc"], rank=len(ranks), last=ranks[-1],
                         tooltip=label["h"+str(len(ranks))], actions=action, fields=list(raw),
                         elemAttr=raw.get("elemAttr"), invisible=raw.get("invisible"),
                         req=tree(node.get("req")) if node.get("req") else None)
            if k not in NAMES:
                if k == "2311006":
                    entry["summonAttack"] = tree(node.get("summon").get("attack1").get("info"))
                else:
                    entry["hitAfter"] = properties(node.get("hit").get("0")).get("hitAfter")
                data["controls"][k] = entry
                continue
            require(NAMES[k] == label["name"] and len(ranks) == (20 if k == "2301001" else 30), k)
            entry["csvLine"], = [i for i, line in enumerate(historical, 1)
                                 if line.startswith("Skill," + k + "," + label["name"] + ",")]
            data["actions"].update(body_frames(body, action))
            for i, rank in enumerate(ranks, 1):
                require(rank["hs"] == "h"+str(i), k)
                keys = "mpCon mad mastery hp time range mobCount attackCount bulletCount lt rb".split()
                require(set(rank) <= set(keys + ["hs"]), "new level fields")
                levels.append(dict(skill=k, rank=i, **{key: rank.get(key) for key in keys}, text=label[rank["hs"]]))
            entry["sound"] = {v.name: measure(codec, v) for v in voice.get(k).children()}
            require(list(entry["sound"]) == ["Use"], "unexpected sound branches")
            clips = entry["clips"] = {}
            for key in ("icon", "iconMouseOver", "iconDisabled"):
                frame(k+"/"+key, 0, node.get(key), None)
            for key in ("ball", "effect", "affected", "hit", "summon"):
                group = node.get(key)
                if not group:
                    continue
                if key in ("hit", "summon"):
                    for child in group.children():
                        branch = key+"/"+child.name
                        clips[branch] = sequence(k+"/"+branch, child)
                else:
                    clips[key] = sequence(k+"/"+key, group)
            data["skills"][k] = entry
        data["teleport"] = sequence("BasicEff/Teleport", effect["BasicEff.img"].parse().get("Teleport"))
        data["teleportSoundHashes"] = {k: audio(codec, voice.get(k).get("Use"), None)["sha256"]
                                       for k in ("2101002", "2201002", "2301001", "12101003")}
        require(len(set(data["teleportSoundHashes"].values())) == 1, "teleport Use mismatch")
        data["mobs"], mobs = inspect_mobs(mob, string["Mob.img"].parse(), maps)
        ally = [f for f in frames if f["path"] == "2301002/affected"]
        enemy = [f for f in frames if f["path"] == "2301002/hit/0"]
        require(len(ally) == len(enemy) == 7 and all(
            a["rgbaSha256"] == b["rgbaSha256"] and a["originY"] - b["originY"] == 70
            for a, b in zip(ally, enemy)), "heal anchors")
    return data, levels, frames, mobs


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--source-root", type=Path, default=ROOT, help="Checkout with full WZ, parser and references")
    args.add_argument("--write", action="store_true")
    root = args.parse_args()
    refs = root.source_root/".work/references"
    sites = check_references(refs)
    data, levels, frames, mobs = inspect(root.source_root/"source-assets/cms079",
                                         root.source_root/"projects/world-travel/.work/source-build/parser")
    sample = dict(skills=data["skills"], actions=data["actions"], mobs=mobs, inferred062=infer_constants(sites))
    experiments = subprocess.check_output(["node", str(HERE/"probe.mjs"), str(refs/"openms")],
                                          input=as_json(sample).encode("utf8"))
    outputs = {"cms079.json": as_json(data), "levels.csv": as_csv(levels), "frames.csv": as_csv(frames),
               "mobs.csv": as_csv(mobs), "gms062.csv": as_csv(sites), "experiments.json": as_json(json.loads(experiments))}
    for filename, content in outputs.items():
        path = HERE/filename
        if root.write:
            path.write_text(content, encoding="utf8", newline="\n")
        require(path.read_text(encoding="utf8") == content, "Evidence differs: "+filename)
    print(f"Checked {len(outputs)} files, {len(levels)} levels, {len(frames)} canvases, {len(mobs)} mob rows, "
          f"{len(sites)} GMS instructions and headless module assertions.")


if __name__ == "__main__":
    main()
