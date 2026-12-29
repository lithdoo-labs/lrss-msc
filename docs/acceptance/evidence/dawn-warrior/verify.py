"""Offline Dawn Warrior measurements. Reads a pinned checkout, writes only adjacent reports with --write."""
import argparse
import array
import csv
import io
import json
import re
import subprocess
import sys
from contextlib import ExitStack
from itertools import product
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
TRAVEL = ROOT / "projects/world-travel"
RESULT = TRAVEL / "research/result"
sys.path.insert(0, str(ROOT / "projects/shared/avatar-presets"))
import extract_presets as source
from extract_presets import body_frames, cms, digest, fixed_source, load, properties, require
from extract_mages import audio, tree

REFS = {"maplestory-v62-decomp": "e7e4ca75337fbb9581127614f7de8b6bfa83e4be",
        "openms": "07994de02756356e3e025e3aca9e79433898d2c8"}
# String audit row, expected localized name, rank. Rush is a negative control.
SKILLS = {"11001002": (22243, "强力攻击", 20), "11001003": (22244, "群体攻击", 20),
          "11101004": (22251, "灵魂之刃", 30), "11101005": (22252, "灵魂迅移", 10),
          "11111001": (22255, "斗气集中", 20), "11111002": (22256, "恐慌", 20),
          "11111004": (22258, "轻舞飞扬", 30), "11110005": (22259, "进阶斗气", 20),
          "11111006": (22260, "灵魂突刺", 30),
          "1111008": (21875, "虎咆哮", 30)}  # Crusader skill borrowed for the inactive X slot
CONTROLS = "1001004 1001005 1111002 1111003 1111004 1120003 1121008".split()


def as_csv(rows):
    out = io.StringIO()
    writer = csv.DictWriter(out, list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return out.getvalue()


def keys(node):
    return [n.name for n in node.children()] if node else []


def sound(codec, node):
    meta = audio(codec, node, None)
    raw = codec.sound_bytes(cms.resolve_uol(node)[0])
    pcm = subprocess.check_output(["ffmpeg", "-v", "error", "-f", "mp3", "-i", "pipe:0",
                                   "-ac", "1", "-ar", "24000", "-f", "s16le", "pipe:1"], input=raw)
    samples = array.array("h", pcm)
    if sys.byteorder != "little":
        samples.byteswap()
    energy = [sum(v*v for v in samples[i:i+240]) for i in range(0, len(samples)-239, 240)]
    peak = max(energy)
    require(peak > 0, "silent sample")
    active = [i*10 for i, v in enumerate(energy) if v*1000 >= peak]
    return dict(**meta, firstMinus30Ms=active[0], peakMs=10*energy.index(peak), lastMinus30Ms=active[-1])


def canvas(ref, skill, branch, index):
    node, status = cms.resolve_uol(ref)
    require(status == "ok" and isinstance(node, cms.WzCanvasProperty), branch)
    image = cms.decode_scaled_canvas(node, cms.decode_canvas).convert("RGBA")
    p = properties(node)
    x, y = p.get("origin", (None, None))
    bbox = image.getchannel("A").getbbox()
    color = ""
    if branch == "state":
        # Mean colour weighted by opacity. Compare the two skill books by hash as well.
        pixels = list(image.get_flattened_data() if hasattr(image, "get_flattened_data") else image.getdata())
        opacity = sum(px[3] for px in pixels)
        color = "".join(f"{sum(px[k]*px[3] for px in pixels)//opacity:02x}" for k in range(3))
    return dict(skill=skill, branch=branch, index=index, link=ref.value if ref is not node else "",
                width=image.width, height=image.height, originX=x, originY=y, delay=p.get("delay"),
                alphaBottom=bbox[3]-y if bbox and y is not None else None,
                z=p.get("z"), a0=p.get("a0"), a1=p.get("a1"), z0=p.get("z0"), z1=p.get("z1"),
                stateMeanRGB=color, rgbaSha256=digest(image.tobytes()))


def sequences(root, skill, frames):
    result = {}

    def collect(node, path):
        ids = sorted((int(i) for i in keys(node) if i.isdecimal()))
        require(ids and ids == list(range(ids[0], ids[-1]+1)), path)
        if not isinstance(cms.resolve_uol(node.get(str(ids[0])))[0], cms.WzCanvasProperty):
            for i in ids:
                collect(node.get(str(i)), f"{path}/{i}")
            return
        seq = [canvas(node.get(str(i)), skill, path, i) for i in ids]
        frames.extend(seq)
        delays = [row["delay"] for row in seq]
        result[path] = dict(count=len(seq), ms=sum(delays) if None not in delays else None,
                            **{c.name: c.value for c in node.children() if not c.name.isdecimal()})

    for name in keys(root):
        if name.startswith("icon"):
            frames.append(canvas(root.get(name), skill, name, ""))
        elif name in ("effect", "effect1", "state", "hit", "ball", "finish", "mob"):
            collect(root.get(name), name)
    return result


def inspect(parser, wz):
    pins = load(TRAVEL / "scripts/source-build/reviewed-pins.json")["parser"]
    for name, sha in pins["files"].items():
        require(digest((parser/name).read_bytes()) == sha, name)
    require(load(wz/"manifest.json") == load(source.WZ/"manifest.json"), "CMS079 manifest")
    source.WZ = wz
    cms.load_dependencies(parser)
    records = (RESULT/"task057-string-data.csv").read_text(encoding="utf8").splitlines()
    slots = list(csv.DictReader((RESULT/"map/MOTION-SLOT-NAMES.csv").read_text(encoding="utf8").splitlines()))
    data = dict(parserRevision=pins["revision"], checkedFiles=len(pins["files"]), archives={},
                skills={}, controls={}, weapons={}, sounds={})
    frames, levels, actions = [], [], set()
    with ExitStack() as stack:
        skill, char, string, snd = [fixed_source(stack, book, data["archives"])
                                    for book in ("Skill", "Character", "String", "Sound")]
        names = string["Skill.img"].parse()
        voices = snd["Skill.img"].parse()
        codec = cms.Codec(None, ["Sound"])
        for key in [*SKILLS, *CONTROLS]:
            book = key[:-4]+".img"
            node = skill[book].parse().get("skill").get(key)
            text = properties(names.get(key))
            by_rank = tree(node.get("level"))
            rank = max(map(int, by_rank))
            require(set(map(int, by_rank)) == set(range(1, rank+1)), key)
            info = dict(book=book, name=text["name"], rank=rank, level=by_rank[str(rank)],
                        fields=keys(node), sounds=keys(voices.get(key)))
            for prop in ("action", "req", "weapon", "weapon ", "finalAttack", "invisible"):
                if node.get(prop):
                    info[prop] = tree(node.get(prop))
            if key in CONTROLS:
                data["controls"][key] = info
                if key in ("1111002", "1120003"):
                    hashes = [canvas(n, key, "state", int(n.name))["rgbaSha256"]
                              for n in node.get("state").children()]
                    other = "11111001" if key == "1111002" else "11110005"
                    info["stateMatches"] = [a == b for a, b in zip(hashes, [
                        r["rgbaSha256"] for r in frames if r["skill"] == other and r["branch"] == "state"
                    ], strict=True)]
                continue
            line, expected, max_rank = SKILLS[key]
            require((text["name"], rank) == (expected, max_rank), key)
            require(next(csv.reader([records[line-1]]))[:3] == ["Skill", key, expected], f"String line {line}")
            info.update(line=line, desc=text.get("desc"), sequences=sequences(node, key, frames))
            actions.update(info.get("action", {}).values())
            for i in range(1, rank+1):
                level = by_rank[str(i)]
                row = dict(skill=key, rank=i)
                for k in ("hpCon", "mpCon", "damage", "mobCount", "attackCount", "range", "lt",
                          "rb", "prop", "time", "x", "hs", "58"):
                    row[k] = level.get(k)
                if key == "1111008" and i == 4:
                    require("prop" not in level and level["58"] == 38, "Shout rank 4 anomaly")
                else:
                    require("58" not in level, "unexpected numeric field")
                require(set(level) <= set(row), f"missing field {key} {set(level)-set(row)}")
                row["text"] = text[level["hs"]]
                levels.append(row)
            for name in info["sounds"]:
                data["sounds"][key+"/"+name] = sound(codec, voices.get(key).get(name))
            data["skills"][key] = info

        weapon_names = string["Eqp.img"].parse().get("Eqp").get("Weapon")
        for key in ("1402036", "1302059"):
            weapon = char[f"Weapon/0{key}.img"].parse()
            meta = properties(weapon.get("info"))
            trail = char["Afterimage/"+meta["afterImage"]+".img"].parse()
            spec = {k: meta[k] for k in ("attack", "attackSpeed", "stand", "walk", "afterImage",
                                        "sfx", "incPAD", "reqLevel", "reqJob")}
            spec.update(name=properties(weapon_names.get(key))["name"], actions=keys(weapon)[1:], boxes={})
            for action in keys(trail.get("0")):
                if not weapon.get(action):
                    continue
                actions.add(action)
                boxes = {}
                for n in filter(str.isdecimal, keys(trail)):
                    source_action, status = cms.resolve_uol(trail.get(n).get(action))
                    require(status == "ok", action)
                    raw = properties(source_action)
                    box = str((*raw["lt"], *raw["rb"]))
                    boxes.setdefault(box, []).append(int(n))
                spec["boxes"][action] = dict(byRect=boxes, frame=[int(i) for i in keys(trail.get("0").get(action))
                                                                  if i.isdecimal()])
            data["weapons"][key] = spec
        data["sounds"]["swordL/Attack"] = sound(codec, snd["Weapon.img"].parse().get("swordL").get("Attack"))
        data["body"] = body_frames(char["00002000.img"].parse(), actions)
        data["slots"] = {r["slot"]: r["motion_name"] for r in slots if r["motion_name"] in data["body"]}
    require([data["slots"][i] for i in ("48", "68", "69", "120", "121")] ==
            ["alert4", "brandish1", "brandish2", "blade", "souldriver"], "motion slots")
    shout = data["skills"]["1111008"]
    require(data["slots"]["47"] == shout["action"]["0"] == "alert3" and
            shout["sequences"]["mob"] == {"count": 3, "ms": 300, "pos": 2, "repeat": 1} and
            shout["sequences"]["effect"] == {"count": 17, "ms": 1496, "z": -1}, "Shout art")
    require([r["branch"] for r in frames if r["delay"] is None and not r["branch"].startswith("icon")]
            == ["hit/0", "state", "state"], "unreviewed missing delays")
    require(data["skills"]["11111006"]["sequences"]["hit/0"] ==
            {"count": 10, "ms": 900, "hitAfter": 270, "pos": 1}, "Soul Driver")
    require([r["alphaBottom"] for r in frames if r["skill"] == "11111006"
             and r["branch"] == "hit/0"][:4] == [-123, -53, -6, 6], "Soul Driver contact")
    require(all(all(data["controls"][key]["stateMatches"]) for key in ("1111002", "1120003")),
            "adventurer comparison")
    return data, frames, levels


# GMS 062 indexes are local pointers and digests, no lifted source is redistributed.
RANGES = {
    ("00194", "0065361e"): [(5377,5425,"skill + base/advanced"), (5426,5456,"normal cases"),
                             (5457,5511,"finisher cases")],
    ("0019b", "0066c1d7"): [(2638,2651,"count minus one"), (2683,2694,"two factors")],
    ("001e4", "00790b31"): [(1217,1222,"effect dispatch"), (1234,1274,"Brandish weapon split"),
                             (1289,1323,"finish 1..10")],
    ("001e6", "00798993"): [(969,984,"state minus one"), (1013,1016,"period"), (1150,1150,"offset"),
                             (1643,1651,"state index"), (1876,1892,"rotation"), (1936,1960,"tier"),
                             (2212,2216,"ten slots"), (2227,2257,"staggered exit"), (2323,2337,"centres"),
                             (2461,2467,"last five"), (2503,2507,"ten tests")],
    ("001ee", "007b9df7"): [(2376,2379,"finisher family"), (2393,2396,"melee"),
                             (2412,2420,"buff greater than one")],
    ("001e9", "007a71f1"): [(4336,4346,"Brandish actions"), (4362,4365,"action indices"),
                             (4754,4765,"Slash Blast dispatch"), (4783,4812,"range lookup"),
                             (4833,4854,"probe and grow"), (4859,4893,"second query"),
                             (4988,4999,"attack lead"), (5148,5174,"Shout and roar local branch"),
                             (5428,5454,"per-target base"),
                             (5671,5695,"Brandish two-handed"), (5733,5765,"line and target loop"),
                             (5805,5811,"Brandish one-handed")],
    ("001f3", "007cc26b"): [(532,540,"Shout and roar second branch"), (564,608,"distance and flag")],
    ("0010b", "0042dc18"): [(2545,2580,"conditional timed effect")],
    ("00172", "005cbf42"): [(5345,5369,"line offset"), (5452,5479,"first-row gate"),
                             (5509,5551,"time minus property 0x63d")],
    ("00172", "005ca3b4"): [(2574,2582,"position switch"), (2742,2745,"position 1")],
    ("001ee", "007ba26d"): [(2761,2762,"zero"), (2787,2794,"ranged argument")],
    ("001ea", "007a93ea"): [(741,775,"ray endpoints"), (1330,1362,"flight"),
                             (1596,1606,"per-target horizontal delay")],
}


def references(ref):
    for folder, commit in REFS.items():
        def git(*args):
            return subprocess.check_output(["git", "--no-optional-locks", "-C", str(ref/folder), *args])
        require(git("rev-parse", "HEAD").decode().strip() == commit and not git("status", "--porcelain"), folder)
    dec = ref/"maplestory-v62-decomp"
    progress = list(csv.DictReader((dec/"PROGRESS.csv").read_text(encoding="utf8").splitlines()))
    lookup = {r["addr"]: (n, r) for n, r in enumerate(progress, 2) if r["module"] == "GMSv62"}
    lifted = dec/"src/lifted/msmain"
    rows = []
    for (chunk, addr), groups in RANGES.items():
        pn, fn = lookup[addr]
        lines = (lifted/f"chunk_{chunk}.c").read_text(encoding="utf8").splitlines()
        for lo, hi, subject in groups:
            ops = [re.search(r"/\* ([\da-f]{8}) (.*?) \*/", raw) for raw in lines[lo-1:hi]]
            require(all(ops) and len(ops) == hi-lo+1, subject)
            for ins in ops:
                require(0 <= int(ins[1],16)-int(addr,16) < int(fn["size"]), ins[1])
            rows.append(dict(chunk=chunk, startLine=lo, endLine=hi, first=ops[0][1], last=ops[-1][1],
                             function=addr, progressLine=pn, status=fn["status"], subject=subject,
                             n=len(ops), sha256=digest("\n".join(op[0] for op in ops).encode())))
    ids = [*SKILLS, *CONTROLS]
    counts = dict.fromkeys(ids, 0)
    ids_by_value = {int(k): k for k in ids}
    token = re.compile(rb"\b(?:0x[a-f0-9]+|[0-9]{7,8})\b", re.I)
    # Scan only instruction comments; numeric literals in generated C duplicate the same instruction.
    chunks = sorted(lifted.glob("chunk_*.c"))
    pattern = re.compile(rb"/\* [\da-f]{8} (.*?) \*/")
    for file in chunks:
        for ins in pattern.findall(file.read_bytes()):
            for value in token.findall(ins):
                key = ids_by_value.get(int(value, 16 if value.lower().startswith(b"0x") else 10))
                if key:
                    counts[key] += 1
    require(not any(counts[k] for k in SKILLS if len(k) == 8) and
            counts["1111008"] == 2 and counts["1111002"] > 0, "062 coverage")
    atlas = {}
    for name, checks in {
        "WAVE14-COMBAT-DISPATCH-SRC.txt": {335: "-0x1c", 347: "-0x1840", 355: "-0x1844",
            413: "0077393c", 657: "00a9634c", 661: "0xffffff74) + 0x46", 663: "-0xbe8",
            698: "-0xd10", 850: "-0xbcc", 1213: "-0xfac", 1223: "0069960d"},
        "MASS-READING-30FNS.txt": {1382: "0069960d", 1470: "0x1c", 1483: "00a98a5e", 1484: "0x24"}
    }.items():
        body = (RESULT/"atlas"/name).read_text(encoding="utf8")
        for line, token in checks.items():
            require(token in body.splitlines()[line-1], f"{name} {line}")
        atlas[name] = dict(sha256LF=digest(body.encode()), lines=list(checks))
    return dict(commits=REFS, chunks062=len(chunks), operandMatches062=counts, atlas079=atlas), rows


def timings(data):
    rows = []
    for action, frames in data["body"].items():
        if action == "alert":
            continue
        raw = [f["delay"] for f in frames]
        total = sum(map(abs, raw))
        lead = sum(max(0, -v) for v in raw) if any(v < 0 for v in raw) else total-abs(raw[-1])
        for speed in ([6] if action == "alert4" else [5, 6]):
            scaled = [abs(v)*(10+speed)//16 for v in raw]
            safe = [max(1, v) for v in scaled]
            release = sum(safe)*lead//total
            rows.append(dict(action=action, speed=speed, raw=" ".join(map(str, raw)), lead=lead,
                             scaled=" ".join(map(str, scaled)), clamped=scaled != safe,
                             releaseRatioMs=release, lockMs=sum(safe), firstTickMs=(release+19)//20*20))
    return rows


def schedule(data, times):
    # Hypotheses in milliseconds, on the unboosted two-handed sword. Independent from the game.
    times = {r["action"]:r for r in times if r["speed"] == 6}
    rows = []
    for key, action in [("11001002","swingT1"), ("11001003","swingT1"), ("11101004","blade"),
                        ("11111004","brandish2"), ("11111006","souldriver"), ("11111002","swingT1"),
                        ("11111001","alert4"), ("1111008","alert3")]:
        level = data["skills"][key]["level"]
        t = times[action]
        release = t["releaseRatioMs"]
        for d in (1, -1):
            def emit(kind, at, j=None, i=None, dx=None, dy=None, cue=None):
                rows.append(dict(skill=key, action=action, direction=d, event=kind, ms=at,
                                 tick20=(at+19)//20*20, target0=j, line0=i, x=dx*d if dx is not None else None,
                                 y=dy, numberDy=-15-30*i if i is not None else None, cue=cue))
            emit("accept", 0, cue="Use")
            emit("unlock", t["lockMs"])
            if key == "11111001":
                emit("on,0", 0)
                continue
            emit("release", release)
            if action == "blade":
                emit("launch", release, dx=70, dy=-28)
                emit("end", release+(level["range"]-70)*3//2, dx=level["range"], dy=-28)
            for j in range(level.get("mobCount", 1)):
                x = [90,130,170,230,290][j] if action == "blade" else None
                offset = (x-70)*3//2 if x else min(70*j,280)
                if action == "souldriver":
                    advance = data["skills"][key]["sequences"]["hit/0"]["hitAfter"]
                    emit("hit-pre-roll?", release+offset-advance, j)
                for i in range(level.get("attackCount", 1)):
                    extra = [80,440][i] if action == "brandish2" else 120*i
                    hit = action != "souldriver" or i == 0
                    cue = ("Hit" if "Hit" in data["skills"][key]["sounds"] else "mob.Damage?") if hit else None
                    event = "number" if action == "souldriver" else "number+hit"
                    emit(event, release+offset+extra, j, i, x, -28 if x else None, cue)
    def pick(key, event, j):
        return [r["ms"] for r in rows if r["direction"] == 1 and r["target0"] == j
                and r["skill"] == key and r["event"].startswith(event)]
    require(pick("11111004","number",0) == [320,680], "Brandish")
    require(pick("11111006","hit-pre-roll",0) == [1330], "Soul Driver pre-roll")
    require(pick("11111006","number",0) == [1600,1720,1840,1960], "Soul Driver first")
    require(pick("11111006","number",7) == [1880,2000,2120,2240], "Soul Driver")
    require(pick("11101004","end",None) == [915], "Soul Blade")
    require(pick("1111008","number",5) == [1280] and pick("1111008","release",None) == [1000], "Shout")
    return sorted(rows, key=lambda r:(r["skill"],-r["direction"],r["ms"]))


def factors(data):
    # 062 case ordering is inferred. 079 skill books use a different rank ceiling.
    base = data["skills"]["11111001"]["level"]["damage"]
    adv = data["skills"]["11110005"]["level"]["damage"]
    panic = data["skills"]["11111002"]["level"]["damage"]
    normal = [0,5,10,15,20,24,28,32,36,40]
    finisher = [0,30,80,150,230,250,270,290,305,320]
    return [dict(orbs=n, internal=n+1, basicOnly=100 if n == 0 else base+normal[n-1] if n <= 5 else None,
                 proposedNormal=adv+normal[n-1] if n else 100,
                 proposedPanic=adv+finisher[n-1] if n else None,
                 panicFrom100=panic*(adv+finisher[n-1])//100 if n else None)
            for n in range(11)]


def capacity(timeline):
    """Stress the proposed deadlines. Count pending rows from release, visible rows from display."""
    plans = {}
    for key in SKILLS:
        events = [e for e in timeline if e["direction"] == 1 and e["skill"] == key]
        due = [e["tick20"] for e in events if e["event"].startswith("number")]
        if not due:
            continue
        clock = {e["event"]:e["tick20"] for e in events}
        plans[key] = (clock["unlock"], clock["release"], due)
        if clock.get("unlock") == 800:  # Ordinary sword actions may also use stabO1 or stabO2.
            plans[key+"-stab"] = (800, clock["release"]-100, [d-100 for d in due])
    # Even ignoring toggle cost and admitting every input, rows from attack 1 expire
    # before attack 4 could publish. No action cancellation or speed change here.
    shortest = min(p[0] for p in plans.values())
    earliest = min(p[1] for p in plans.values())
    require(all(max(rows)+1000 <= lock+2*shortest+earliest for lock,_,rows in plans.values()),
            "increase overlap search depth")
    samples = []
    for keys in product(plans, repeat=3):
        rows, releases, start = [], [], 0
        for key in keys:
            lock, release, offsets = plans[key]
            releases.append(start+release)
            rows.extend((start+release, start+d, start+d+1000) for d in offsets)
            start += lock
        def peak(index):
            starts = sorted({row[index] for row in rows})
            count, neg_time = max((sum(r[index] <= t < r[2] for r in rows), -t) for t in starts)
            return count, -neg_time
        allocated, at = peak(0)
        visible, when = peak(1)
        # Check skill eligibility under the requested persistent toggle. Start in any
        # valid state. All targets are present. No intervening toggle, dispel or reset.
        modes = {"off", "empty", "charged"}
        for variant in keys:
            key = variant.split("-")[0]
            if key in ("1111008", "11001002", "11001003"):
                modes &= {"off"}
            elif key == "11111002":
                modes = {"off"} if "charged" in modes else set()
            else:
                require(key in ("11111006", "11111004", "11101004"), "unclassified action")
                modes = {"charged"} if modes - {"off"} else set()
        samples.append(dict(sequence=" ".join(keys), consecutive=bool(modes), releaseTicks=" ".join(map(str,releases)),
                            reserved=allocated, reservedAt=at, visible=visible, visibleAt=when))
    require(len(samples) == 1000, "sword and ordinary actions")
    require(sum(row["consecutive"] for row in samples) == 250, "consecutive sequences")
    require(max(r["reserved"] for r in samples if r["consecutive"]) == 42 and
            max(r["visible"] for r in samples if r["consecutive"]) == 38, "reachable peak")
    return sorted(samples, key=lambda r:(-r["reserved"],-r["visible"],r["sequence"]))


def chart(events, data):
    """A labelled timing diagram. Only generated geometry, no original sprite or recording."""
    rows = [e for e in events if e["direction"] == 1]
    def clock(key, kind, target=None):
        return [e["ms"] for e in rows if e["skill"] == key and e["event"].startswith(kind)
                and e["target0"] == target]
    ink, grid, flight, hit, number = "#192f47", "#dce5eb", "#2266a5", "#a94321", "#006b60"
    drawing = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="600" viewBox="0 0 1120 600" role="img">',
        '<title>双手剑速度 6 的候选出手、特效与伤害数字时序</title>',
        '<desc>上半图从受理起计，灵魂之刃一枚剑气抵达五个目标，轻舞飞扬按三目标分两行。'
        '下半图从 1200 毫秒开始放大，突刺首个目标的落剑在 1330 毫秒预播，四行从 1600 毫秒开始。</desc>',
        '<rect width="1120" height="600" rx="12" fill="#fff"/>',
        '<g font-family="Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="15" fill="#192f47">'
    ]
    def line(x, y, x2, y2, colour, width):
        drawing.append(f'<path d="M{x} {y} L{x2} {y2}" stroke="{colour}" stroke-width="{width}" />')
    def label(x, y, body, anchor="start", size=15, colour=ink, weight=400):
        drawing.append(f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-size="{size}" '
                       f'font-weight="{weight}" fill="{colour}">{body}</text>')
    def dot(x,y):
        drawing.append(f'<circle cx="{x}" cy="{y}" r="6" fill="{number}" stroke="#fff" stroke-width="2"/>')
    def scale(lo, hi, top, bottom):
        def x(t):
            return round(174+(t-lo)*880/(hi-lo), 1)
        for t in range(lo,hi+1,200):
            line(x(t),top,x(t),bottom,grid,1)
            label(x(t),top-9,t,"middle",14)
        return x
    def mark(t, y):
        dot(x(t),y)
        label(x(t),y-13,t,"middle",14,number)
    label(28,38,"双手剑速度 6   /   候选时间表",size=22,weight=700)
    for x0,colour,body in [(476,grid,"动作锁"),(612,flight,"剑气飞行"),(760,hit,"落剑特效"),(914,number,"伤害数字")]:
        if colour == number:
            dot(x0+14,32)
        else:
            line(x0,32,x0+28,32,colour,8)
        label(x0+38,37,body)
    label(28,78,"受理后 ms")
    x = scale(0,1200,87,297)
    blade, brandish, driver = "11101004","11111004","11111006"
    for k,y in [(blade,126),(brandish,184),(brandish,231),(brandish,278)]:
        line(x(0),y,x(clock(k,"unlock")[0]),y,grid,12)
        release = clock(k,"release")[0]
        line(x(release),y-9,x(release),y+9,ink,2)
    label(28,131,"灵魂之刃")
    start,end = clock(blade,"launch")[0],clock(blade,"end")[0]
    line(x(start),126,x(end),126,flight,6)
    label(x(start)-8,110,f"{start} 发射","end",14,flight)
    label(x(end)+10,131,f"{end} 消失",size=14,colour=flight)
    for j in range(5):
        mark(clock(blade,"number",j)[0],126)
    label(x(clock(brandish,"release")[0])-8,171,"240 出手","end",14)
    for j,y in enumerate((184,231,278)):
        label(28,y+5,f"轻舞飞扬   第 {j+1} 名")
        for t in clock(brandish,"number",j):
            mark(t,y)
    line(28,318,1092,318,grid,1)
    label(28,354,"灵魂突刺   /   仅展示 1200 ms 以后",size=20,weight=700)
    label(1092,354,"1600 ms 出手，1601 ms 动作结束","end")
    x = scale(1200,2600,397,557)
    label(28,388,"受理后 ms")
    line(x(1600),397,x(1600),557,grid,3)
    for j,y,title in [(0,431,"第 1 名"),(1,486,"第 2 名"),(7,541,"第 5 至 8 名")]:
        t = clock(driver,"hit-pre-roll",j)[0]
        label(28,y+5,title)
        line(x(t),y,x(t+data["skills"][driver]["sequences"]["hit/0"]["ms"]),y,hit,5)
        label(x(t),y-13,t,"middle",14,hit)
        for n in clock(driver,"number",j):
            mark(n,y)
    label(28,584,"各技能单独起算。落剑提前 270 ms 的样例假定第一行正伤。数值为推算，尚待同版录像验证。",size=14)
    return "\n".join([*drawing,"</g>","</svg>",""])


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--sources", type=Path, default=ROOT,
                     help="checkout containing source-assets, reviewed parser and .work/references")
    cli.add_argument("--write", action="store_true")
    args = cli.parse_args()
    base = args.sources.resolve()
    ref = base/".work/references"
    audit, index = references(ref)
    data, frames, levels = inspect(base/"projects/world-travel/.work/source-build/parser",
                                   base/"source-assets/cms079")
    times = timings(data)
    timeline = schedule(data,times)
    experiments = json.loads(subprocess.check_output(["node", str(HERE/"probe.mjs"), str(ref/"openms")],
                                input=json.dumps(data), encoding="utf8", cwd=ROOT))
    controls = json.loads(subprocess.check_output(["node", str(HERE/"controls.mjs")],
                              input=json.dumps(dict(data=data,times=times)), encoding="utf8", cwd=ROOT))

    def pretty(obj):
        return json.dumps(obj, ensure_ascii=False, indent=2)+"\n"

    results = {"cms079.json":pretty(data), "frames.csv":as_csv(frames), "levels.csv":as_csv(levels),
               "sources.json":pretty(audit), "gms062.csv":as_csv(index), "experiments.json":pretty(experiments),
               "actions.csv":as_csv(times), "timeline.csv":as_csv(timeline), "factors.csv":as_csv(factors(data)),
               "capacity.csv":as_csv(capacity(timeline)), "timing.svg":chart(timeline,data),
               "controls.json":pretty(controls)}
    for name, body in results.items():
        file = HERE/name
        if args.write:
            file.write_text(body, encoding="utf8", newline="\n")
        else:
            require(file.read_text(encoding="utf8") == body, name)
        print(name, len(body.splitlines()), digest(body.encode()))


if __name__ == "__main__":
    main()
