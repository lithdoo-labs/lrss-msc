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
from bisect import bisect_left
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
NAMES = {"3111004": "箭雨", "3111006": "箭扫射", "3121003": "飞龙冲击波", "3121004": "暴风箭雨"}
CONTROLS = ["3211006", "3221003", "13111000", "13111001", "13111002", "3000002", "3101002", "3110001"]
# Only source locations and disassembly comments, never a runtime dependency.
SITES = {
    "dispatch": "7b961b 7b9621 7b9623 7b9629 7b9baf 7ba000 7ba003 7ba02c 7ba034 7ba046 7ba04d 7ba0a7 7ba0ac "
                "7ba0ce 7ba0d6 7ba0dd 7ba0e6 7ba0ee 7ba0f5",
    "close": "7a723e 7a7245 7a7a7e 7a7a83 7a7a8d 7a7a90 7a7a93 7a7a95 7a7a98 7a7a9b 7a7a9f "
             "7a7aa3 7a7aa5 7a7aa8 7a7ab7 7a7abd 7a7c5e 7a7c63 7a7c6f 7a7c71",
    "admission": "7a953c 7a9541 7a9547 7a9549 7a954f 7a9551 7a9558 7a955a 7a9595 7a9599 "
                 "7a95a1 7a95a8 7a95ac 7a95b3 7a95ff 7a9606 7a960e 7a9615 7a961e",
    "reach": "7a98d7 7a98dc 7a98e1 7a9958 7a995b 7a99d0 7a99db 7a99de 7a99e5 7a99ee 7a99f9 7a99ff "
             "7a9a06 7a9a0d 7a9a13 7a9a1e 7a9a24 7a9a2b 7a9a38 7a9a3b 7a9a71 7a9a80 7a9a8c "
             "7a9a8f 7a9a92 7a9a9c 7a9ad3 7a9d08 7a9d1c 7a9d38 7a9d4c 7a9d70 5d588a 5d58a6 5d58b7 5d58e4",
    "rectangle": "7a9ae2 7a9ae8 7a9b38 7a9b3e 7a9b72 7a9b77 7a9b84 7a9ba8 7a9bb6 7a9bc4 7a9bda 7a9bea "
                 "7a9c26 7a9c30 7a9c41 7a9c6b 7a9c71 7a9c8f 7a9c95 7a9eb8 7a9ec2 7a9ec9",
    "body": "406708 406719 40671d 7aa078 7aa07f 7aa084 7aa087 7aa08b 79d0e4 79d0e9 79d103 79d118 "
            "7aa096 7aa0cc 7aa0d5 7aa0dd",
    "rain": "7aa208 7aa20e 7aa586 7aa58b 7aa5f9 7aa5fc 7aa601 7aa624 7aa62f 7aa630 7aa6f0 7aa6f4 "
            "7aa700 7aa705 7aa70f 7aa760 7aa769 7aa76e 7aa771 7aa78d 7aa7a1 427fa1 427fac 427fce 428001 428025 428053 "
            "428077 4280a5 4280c9 4280f7 42811b 428149 42816d 42819b 4281bf 4281ed 4281f4 4281f7 "
            "428217 428245 42824c 42824f 4282ea 42830e 42830f",
    "flight": "7aa131 7aa13c 7aa142 7aa152 7aa155 7aa157 7aa253 7aa259 7aa267 79d14d 79d152 79d17b 7aa27c 7aa28f 7aa292 7aa2ac 7aa2b5 "
              "7aa2d9 7aa2de 7aa38a 7aa39c 7aa39d 7aa3a5 7aa433 7aa43e 7aa446 7aa451 7aa455 "
              "7aa45b 7aa527 7aa535 7aa53e 7aa5d3 7aa5d9 7aa5dd 7aa5e9 7aa5ef 7aa5f2 87acab 87acb5",
    "number": "7aa479 7aa47f 7aa489 7aa490 7aa496 7aa49a 7aa49e 7aa4a8 7aa954 5cbfa5 5cbfab 5cbfb5 5cbfb9 5cbfbc 5cbfc0",
    "push": "7aaa3e 7aaa45 7aaa54 7aaa57 7aaa60 7aaa67 5cdcb1 5cdcba 5cdcbe 7aaa70 7aaa77 "
            "5ca1ff 5ca208 5ca20c 5ca211 5ca217 7aaa83 7aaa8e 7aaa94 7aaaa0 7aaaa3 7aaaa8 7aaaad 7aaaaf "
            "7aaab2 7aaab4 7aaabb 7aaabe 7aaac7 7aaad1 7aaad6 7aaadb 7aaae3 7aaaec 7aaaf7 7aaafb",
    "hold": "7bb2d2 7bb2d8 7bb2f0 7bb2f7 7bb359 7bb36f 7bb3a3 7bb3a9 7bb3db 7bb3e2 7bb3e8 7bb3ee 7bb40a 7bb491 7bb496 "
            "7bb4cb 7bb4d0 7bb50d 7bb513 7bb529 7a17a9 7a17ae 7a3bc9 7a3bcf 7a3c36 7a3c3c 7a3c47 7a3c54 7a3c57 7a3c59 7a3c7d 7a3c80 7a3c85 7a3cac "
            "7a3ce5 7a3d36 7a3d47 7a3d51 7a3d53 7a3d8b 7a3d9d 7a3da5 7a3dac 7a3db1 7a3dbc 7a3dc6 "
            "7a3dce 7a3dd9 7a3de3 7a3de6 7a9ed7 7a9ede 7a9f61 7a9f64 7a9fd2 7a9fd7 7aa01f "
            "7b0bf4 7b0bfb 7b0c22 7b0ca8 7b0d51",
    "data-view": "8ed708 8ed70a 8ed70c 8ed70e 8ed70f",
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
    ordered = sorted(pcs)
    progress = {}
    with (path/"PROGRESS.csv").open(encoding="utf8") as f:
        for row in csv.DictReader(f):
            if row["module"] != "GMSv62":
                continue
            start = int(row["addr"], 16)
            end = start + int(row["size"])
            for pc in ordered[bisect_left(ordered, start):bisect_left(ordered, end)]:
                progress[pc] = row
    found = {}
    # The entire function is filed by entry point, even when it crosses a chunk boundary.
    for chunk in sorted({int(row["addr"], 16) >> 14 for row in progress.values()}):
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


def flight_factor(sites):
    # Interpret only these five contiguous entries in the constant pool as a little-endian double.
    op = {int(r["pc"], 16): r["instruction"] for r in sites if r["topic"] == "data-view"}
    require([op[0x8ed708 + i] for i in (0, 2, 4, 6, 7)] ==
            ["add byte ptr [eax], al"] * 3 + ["clc", "aas"], "constant view")
    return struct.unpack("<d", bytes.fromhex("00 00 00 00 00 00 f8 3f"))[0]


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
    require(peak > 0, "silent sound")
    active = [i*10 for i, e in enumerate(energy) if 1000*e >= peak]
    result["relativeMinus30dB"] = dict(firstWindowMs=active[0], peakWindowMs=energy.index(peak)*10,
                                       lastWindowMs=active[-1])
    return result


def encounters(archive, names, maps):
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
    arenas = load(BOSS/"content/project.json")["mapIds"][1:]
    def environment(mid):
        field = maps[f"Map/Map{mid[0]}/{mid}.img"].parse()
        raw = properties(field.get("info"))
        return dict(swim=raw.get("swim"), fieldLimit=raw.get("fieldLimit"),
                    bit2=bool(raw.get("fieldLimit", 0) & 2), link=raw.get("link"))
    fields = {k: environment(k) for k in travel}
    data = dict(travelMaps=len(fields),
                travelBit2=[k for k, v in fields.items() if v["bit2"]],
                travelSwim=[k for k, v in fields.items() if v["swim"]],
                travelLinks={k: v["link"] for k, v in fields.items() if v["link"]},
                arenas={k: environment(k) for k in arenas})
    rows = []
    for tid, group in boss.items():
        monster = archive[tid.zfill(7)+".img"].parse()
        info = properties(monster.get("info"))
        name = properties(names.get(tid)).get("name") if names.get(tid) else None
        rows.append(dict(group=group, id=tid, name=name, boss=info.get("boss"), speed=info.get("speed"),
                         flySpeed=info.get("flySpeed"), pushed=info.get("pushed"), invincible=info.get("invincible"),
                         link=info.get("link"), move=bool(monster.get("move")), fly=bool(monster.get("fly"))))
    return data, rows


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
                           width=image.width, height=image.height, originX=x, originY=y, visible=bool(image.getchannel("A").getbbox()),
                           z=props.get("z"),
                           mount=json.dumps(tree(canvas.get("map"))) if canvas.get("map") else None,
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
        skill, string, char, items, sound, mob, maps = (
            fixed_source(stack, f, data["archives"]) for f in ("Skill", "String", "Character", "Item", "Sound", "Mob", "Map"))
        labels = string["Skill.img"].parse()
        data["jobBooks"] = {k: properties(labels.get(k))["bookName"]
                            for k in ("300", "310", "311", "312", "320", "321", "322", "1311")}
        voice = sound["Skill.img"].parse()
        codec = cms.Codec(None, ["Sound"])
        historical = (TRAVEL/"research/result/task057-string-data.csv").read_text(encoding="utf8").splitlines()
        data["localTranscripts"] = {}
        for filename in ("WAVE14-COMBAT-DISPATCH-SRC.txt", "MASS-READING-30FNS.txt"):
            doc = TRAVEL/"research/result/atlas"/filename
            data["localTranscripts"][filename] = digest(doc.read_text(encoding="utf8").encode("utf8"))
        for k in [*NAMES, *CONTROLS]:
            node = skill[k[:-4]+".img"].parse().get("skill").get(k)
            raw = properties(node)
            label = properties(labels.get(k))
            ranks = [tree(rank) for rank in node.get("level").children()]
            action = list(properties(node.get("action")).values()) if node.get("action") else []
            entry = dict(name=label["name"], description=label["desc"], rank=len(ranks), last=ranks[-1],
                         tooltip=label["h"+str(len(ranks))], actions=action, fields=list(raw),
                         weapon=raw.get("weapon"), invisible=raw.get("invisible"),
                         req=tree(node.get("req")) if node.get("req") else None)
            entry["csvLine"], = [i for i, line in enumerate(historical, 1)
                                 if line.startswith("Skill," + k + "," + label["name"] + ",")]
            if k not in NAMES:
                if k == "3000002":
                    entry["range"] = [r["range"] for r in ranks]
                data["controls"][k] = entry
                continue
            require(NAMES[k] == label["name"] and len(ranks) == 30 and raw["weapon"] == 45, k)
            for i, rank in enumerate(ranks, 1):
                keys = "mpCon damage mobCount attackCount bulletCount range prop lt rb".split()
                require(rank["hs"] == "h"+str(i) and set(rank) <= set(keys + ["hs"]), k)
                levels.append(dict(skill=k, rank=i, **{key: rank.get(key) for key in keys}, text=label[rank["hs"]]))
            entry["sound"] = {v.name: measure(codec, v) for v in voice.get(k).children()}
            clips = entry["clips"] = {}
            for key in ("icon", "iconMouseOver", "iconDisabled"):
                frame(k+"/"+key, 0, node.get(key), None)
            for key in ("effect", "prepare", "keydown", "keydownend", "ball", "hit", "special"):
                group = node.get(key)
                if not group:
                    continue
                if key in ("hit", "special"):
                    key += "/0"
                    entry[key.split("/")[0]+"Params"] = {
                        v.name: tree(v) for v in group.children() if not v.name.isdecimal()}
                    require([v.name for v in group.children() if v.name.isdecimal()] == ["0"], key)
                    group = group.get("0")
                clips[key] = sequence(k+"/"+key, group)
            data["skills"][k] = entry
        data["actions"] = body_frames(char["00002000.img"].parse(),
                                      ["shoot1", "shootF", "proneStab", "swingT1", "swingT3"])
        weapons = data["weapons"] = {}
        for wid in ("1452057", "1452000"):
            weapon = char["Weapon/0"+wid+".img"].parse()
            raw = properties(weapon.get("info"))
            label = string["Eqp.img"].parse().get("Eqp").get("Weapon").get(wid)
            info = {key: raw.get(key) for key in ("attack", "attackSpeed", "afterImage", "sfx", "incPAD",
                                                  "knockback", "reqLevel", "stand", "walk")}
            weapons[wid] = dict(name=properties(label)["name"], info=info, fields=list(properties(weapon)))
            for action, rows in data["actions"].items():
                for i in range(len(rows)):
                    frame(wid+"/"+action, i, weapon.get(action).get(str(i)).get("weapon"), None)
        after = char["Afterimage/bow.img"].parse()
        data["afterimage"] = {v.name: {act.name: {p: properties(act).get(p) for p in ("lt", "rb")}
                                         for act in v.children()} for v in after.children() if v.name.isdecimal()}
        arrow = items["Consume/0206.img"].parse().get("02060000")
        raw = properties(arrow.get("info"))
        data["ammunition"] = dict(id=2060000, name=properties(string["Consume.img"].parse().get("2060000"))["name"],
                                  info={k: raw.get(k) for k in ("incPAD", "slotMax")},
                                  bullet=sequence("2060000/bullet", arrow.get("bullet")))
        bow = sound["Weapon.img"].parse().get("bow")
        data["bowSound"] = {v.name: measure(codec, v) for v in bow.children()}
        data["environments"], mobs = encounters(mob, string["Mob.img"].parse(), maps)
    return data, levels, frames, mobs


def timing_chart(data, probe):
    """Derived candidate, separate from WZ clips and from OpenMS's unmodified volleys."""
    speed6 = probe["openms"]["timing"][0]
    volley = probe["candidate"]["salvo"]
    hold = probe["openms"]["holds"][1]
    clips = data["skills"]["3121004"]["clips"]
    blue, ink, grey, green, amber = "#1854a2", "#102d45", "#486379", "#007464", "#aa4517"
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 630" role="img" aria-labelledby="t d">',
           '<title id="t">神射手技能时序对照</title>',
           '<desc id="d">速度六，候选出箭点距脚点三十像素。箭雨命中晚于动作，箭扫射有四次发射，暴风箭雨独立计时。</desc>',
           '<rect width="1100" height="630" fill="#f7fafc"/>',
           '<g font-family="Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="15">']

    def label(x, y, text, color=ink, anchor="start", size=15):
        out.append(f'<text x="{x}" y="{y}" font-size="{size}" text-anchor="{anchor}" fill="{color}">{text}</text>')

    def col(ms):
        return 178 + round(ms * .66)

    def bar(start, end, y, color, title):
        left, width = col(start), col(end)-col(start)
        out.append(f'<rect x="{left}" y="{y-14}" width="{width}" height="28" rx="4" fill="{color}"/>')
        label(left+width//2, y+5, title, "#ffffff", "middle", 14)

    def mark(ms, y, color, dy=26):
        out.append(f'<circle cx="{col(ms)}" cy="{y}" r="5" fill="{color}"/>')
        label(col(ms), y+dy, ms, color, "middle", 13)

    label(30, 42, "神射手   /   出手、到达与持续发射", size=25)
    label(30, 74, "候选时间表，单位 ms。速度 6，朝右。出箭 X = 30，单体瞄准 X = 260，飞龙另有 X = 400 的目标。", grey)
    for ms in range(0, 1300, 100):
        x = col(ms)
        out.append(f'<path d="M{x} 120 V558" stroke="#d7e3eb"/>')
        label(x, 110, ms, grey, "middle", 14)
    label(30, 149, "常规射击动作")
    release = speed6["release"]
    bar(0, release, 144, blue, f"shoot1   ·   出手 {release}")
    bar(release, speed6["duration"], 144, grey, "收招至 800")
    label(30, 205, "箭雨")
    bar(release, speed6["inferredRain"], 200, green, "按出手加 400 推算")
    mark(speed6["inferredRain"], 200, amber)
    label(30, 271, "箭扫射")
    for item in volley:
        mark(item["launch"], 266, blue)
        mark(item["due"], 266, amber)
    label(30, 337, "飞龙冲击波")
    mark(release, 332, blue)
    for timer in probe["candidate"]["pulse"]["timers"]:
        mark(release+timer, 332, amber)
    label(30, 405, "暴风箭雨")
    for when in hold["shots"]:
        mark(when, 400, blue)
    label(col(1000)+8, 405, "松键", green)
    label(30, 474, "准备图层")
    bar(0, clips["prepare"]["totalMs"], 469, grey, "prepare   ·   14 × 70 = 980   /   time 字段 960")
    label(30, 536, "循环与收尾")
    interval = clips["keydown"]["totalMs"]
    for i in range(0, hold["len"], interval):
        bar(i, min(i+interval-3, hold["len"]), 531, green, "keydown" if i else "keydown   ·   420")
    bar(hold["len"], hold["len"]+clips["keydownend"]["totalMs"], 531, grey, "keydownend   ·   280")
    label(30, 589, "●  出箭", blue)
    label(148, 589, "●  首次命中或分行反馈", amber)
    label(390, 589, "下方三行独立于常规射击。按住 1 秒的样例采用 OpenMS 控制器与 20 ms 步长。", grey, size=14)
    label(30, 614, "飞龙采用待核的动作释放方案。这里未叠加 ball.delay。图层长度、伤害期限与输入锁分别计时。", grey, size=14)
    return "\n".join([*out, "</g>", "</svg>", ""])


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--source-root", type=Path, default=ROOT, help="Checkout with full WZ, parser and references")
    args.add_argument("--write", action="store_true")
    root = args.parse_args()
    refs = root.source_root/".work/references"
    sites = check_references(refs)
    data, levels, frames, mobs = inspect(root.source_root/"source-assets/cms079",
                                         root.source_root/"projects/world-travel/.work/source-build/parser")
    sample = dict(**data, mobs=mobs, flightFactor062=flight_factor(sites))
    experiments = subprocess.check_output(["node", str(HERE/"probe.mjs"), str(refs/"openms")],
                                          input=as_json(sample).encode("utf8"))
    probe = json.loads(experiments)
    outputs = {"timeline.svg": timing_chart(data, probe),
               "boundaries.csv": as_csv(probe.pop("boundaries")), "cms079.json": as_json(data), "levels.csv": as_csv(levels), "frames.csv": as_csv(frames),
               "mobs.csv": as_csv(mobs), "gms062.csv": as_csv(sites), "experiments.json": as_json(probe)}
    for filename, content in outputs.items():
        path = HERE/filename
        if root.write:
            path.write_text(content, encoding="utf8", newline="\n")
        require(path.read_text(encoding="utf8") == content, "Evidence differs: "+filename)
    print(f"Checked {len(outputs)} files, {len(levels)} levels, {len(frames)} canvases, {len(mobs)} mob rows, "
          f"{len(sites)} GMS instructions and headless module assertions.")


if __name__ == "__main__":
    main()
