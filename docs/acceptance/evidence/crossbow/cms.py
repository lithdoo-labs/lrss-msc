"""Recompute the CMS079 crossbow tables. Only --write updates files beside this script."""
import argparse
import array
import csv
import io
import json
import subprocess
import sys
from contextlib import ExitStack
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
TRAVEL = ROOT / "projects/world-travel"
sys.path.insert(0, str(ROOT / "projects/shared/avatar-presets"))
import extract_presets as source
from extract_presets import body_frames, cms, digest, fixed_source, load, properties, require
from extract_mages import audio, tree

NAMES = {"3211004": "升龙弩", "3211003": "寒冰箭", "3221005": "冰凤凰", "3221001": "穿透箭"}
CONTROLS = {"3201005": "穿透箭", "3210001": "贯穿箭", "3111004": "箭雨", "3000002": "远程箭"}
LEVEL_FIELDS = "mpCon damage mobCount attackCount bulletCount range time pad x lt rb".split()
POSES = "stand2 walk2 alert2 dash shoot2 shootF swingT1 stabT1 proneStab prone jump fly ladder rope sit".split()


def as_csv(rows):
    buf = io.StringIO()
    out = csv.DictWriter(buf, fieldnames=list(rows[0]), lineterminator="\n")
    out.writeheader()
    out.writerows(rows)
    return buf.getvalue()


def source_path(leaf):
    # Retain the resolved property path inside the image as well as the raw UOL.
    parts = []
    while leaf is not None and getattr(leaf, "name", None):
        parts.append(leaf.name)
        if leaf.name.endswith(".img"):
            break
        leaf = leaf.parent
    return "/".join(reversed(parts))


def measure(codec, leaf):
    node, status = cms.resolve_uol(leaf)
    require(status == "ok", leaf.name)
    result = audio(codec, leaf, None)
    result["source"] = source_path(node)
    if cms.is_uol(leaf):
        result["link"] = leaf.value
    # Same mono 10 ms energy windows as the bow study. The nominal duration
    # and waveform offsets are independent of cast and damage clocks.
    pcm = subprocess.check_output(["ffmpeg", "-v", "error", "-f", "mp3", "-i", "pipe:0",
                                   "-ac", "1", "-ar", "24000", "-f", "s16le", "pipe:1"],
                                  input=codec.sound_bytes(node))
    samples = array.array("h", pcm)
    if sys.byteorder != "little":
        samples.byteswap()
    energy = [sum(x*x for x in samples[i:i+240]) for i in range(0, len(samples)-239, 240)]
    peak = max(energy)
    require(peak > 0, "silent cue")
    active = [i*10 for i, e in enumerate(energy) if 1000*e >= peak]
    result["relativeMinus30dB"] = dict(firstWindowMs=active[0], peakWindowMs=energy.index(peak)*10,
                                       lastWindowMs=active[-1])
    return result


def inspect(wz, parser):
    pins = load(TRAVEL / "scripts/source-build/reviewed-pins.json")["parser"]
    for path, sha in pins["files"].items():
        require(digest((parser/path).read_bytes()) == sha, path)
    cms.load_dependencies(parser)
    require(load(wz / "manifest.json") == load(ROOT / "source-assets/cms079/manifest.json"), "wrong WZ manifest")
    source.WZ = wz
    data = dict(parserPin=pins["revision"], parserFilesChecked=len(pins["files"]),
                archives={}, skills={}, controls={})
    frames, levels = [], []

    def frame(path, index, item, start, body_delay=None):
        canvas, status = cms.resolve_uol(item)
        require(status == "ok" and isinstance(canvas, cms.WzCanvasProperty), path)
        props = properties(canvas)
        image = cms.decode_scaled_canvas(canvas, cms.decode_canvas).convert("RGBA")
        x, y = props.get("origin", [None, None])
        frames.append(dict(path=path, frame=index, startMs=start, delayMs=props.get("delay"),
                           bodyDelayMs=body_delay, width=image.width, height=image.height, originX=x, originY=y,
                           visible=bool(image.getchannel("A").getbbox()), z=props.get("z"),
                           mount=json.dumps(tree(canvas.get("map"))) if canvas.get("map") else None,
                           a0=props.get("a0"), a1=props.get("a1"), z0=props.get("z0"), z1=props.get("z1"),
                           link=item.value if cms.is_uol(item) else None, source=source_path(canvas),
                           rgbaSha256=digest(image.tobytes())))
        return props.get("delay")

    def sequence(path, node):
        elapsed = 0
        items = [v for v in node.children() if v.name.isdecimal()]
        require(items, path)
        for i, item in enumerate(items):
            require(str(i) == item.name, path)
            delay = frame(path, i, item, elapsed)
            # Never use a parent delay (e.g. ball/delay) as a frame duration.
            elapsed = elapsed + delay if elapsed is not None and delay is not None else None
        return dict(frames=len(items), totalMs=elapsed,
                    metadata={v.name: tree(v) for v in node.children() if not v.name.isdecimal()})

    def skill_clips(node, entry):
        clips = entry["clips"] = {}
        branches = {"special", "hit", "tile", "summon"}
        direct = {"effect", "effect0", "ball", "prepare", "keydown", "keydownend"}
        icons = {"icon", "iconMouseOver", "iconDisabled"}
        known = branches | direct | icons | {"weapon", "elemAttr", "invisible", "action", "level", "req"}
        for group in node.children():
            name = group.name
            require(name in known, f"unreviewed branch {node.name}/{name}")
            if name in icons:
                frame(node.name+"/"+name, 0, group, None)
            elif name in direct:
                clips[name] = sequence(node.name+"/"+name, group)
            elif name in branches:
                params = {}
                for child in group.children():
                    if name == "summon" or child.name.isdecimal():
                        key = name+"/"+child.name
                        clips[key] = sequence(node.name+"/"+key, child)
                    else:
                        params[child.name] = tree(child)
                if name != "summon":
                    entry[name+"Params"] = params

    with ExitStack() as stack:
        skill, string, char, items, sound = (
            fixed_source(stack, k, data["archives"]) for k in ("Skill", "String", "Character", "Item", "Sound"))
        labels, voice = string["Skill.img"].parse(), sound["Skill.img"].parse()
        data["jobBooks"] = {k: properties(labels.get(k))["bookName"] for k in ("300", "320", "321", "322")}
        historical = (TRAVEL / "research/result/task057-string-data.csv").read_text(encoding="utf8").splitlines()
        codec = cms.Codec(None, ["Sound"])
        for k, expected in (NAMES | CONTROLS).items():
            node = skill[k[:-4]+".img"].parse().get("skill").get(k)
            raw, label = properties(node), properties(labels.get(k))
            require(label["name"] == expected, k)
            ranks = [tree(rank) for rank in node.get("level").children()]
            entry = dict(name=label["name"], source=k[:-4]+".img/skill/"+k,
                         description=label["desc"], rank=len(ranks), last=ranks[-1],
                         tooltip=label[ranks[-1]["hs"]], fields=list(raw),
                         actions=list(properties(node.get("action")).values()) if node.get("action") else [],
                         weapon=raw.get("weapon"), elemAttr=raw.get("elemAttr"), invisible=raw.get("invisible"),
                         req=tree(node.get("req")) if node.get("req") else None)
            entry["csvLine"], = [i for i, line in enumerate(historical, 1)
                                 if line.startswith("Skill,"+k+","+expected+",")]
            if k in CONTROLS:
                if k == "3000002":
                    entry["range"] = [r["range"] for r in ranks]
                data["controls"][k] = entry
                continue
            require(len(ranks) == 30 and raw.get("weapon") == (None if k == "3221005" else 46), k)
            for i, rank in enumerate(ranks, 1):
                require(rank["hs"] == "h"+str(i) and set(rank) <= set(LEVEL_FIELDS + ["hs"]), k)
                levels.append(dict(skill=k, rank=i, **{key: rank.get(key) for key in LEVEL_FIELDS},
                                   text=label[rank["hs"]]))
            entry["sound"] = {v.name: measure(codec, v) for v in voice.get(k).children()}
            skill_clips(node, entry)
            data["skills"][k] = entry

        body = char["00002000.img"].parse()
        actions = data["actions"] = body_frames(body, POSES)
        wid = "1462050"
        weapon = char["Weapon/0"+wid+".img"].parse()
        info = properties(weapon.get("info"))
        fields = "attack attackSpeed afterImage sfx incPAD knockback reqLevel stand walk".split()
        data["weapon"] = dict(id=int(wid), name=string["Eqp.img"].parse().get("Eqp").get("Weapon").get(wid).get("name").value,
                              info={key: info[key] for key in fields}, fields=list(properties(weapon)))
        require(info["afterImage"] == "crossBow" and info["sfx"] == "cBow", wid)
        # The body clock belongs to the pose. A weapon layer can be absent
        # (e.g. dash redirects to walk1 while this crossbow provides walk2).
        for action, rows in actions.items():
            elapsed = 0
            for i, row in enumerate(rows):
                slot = body.get(action).get(str(i))
                for part in slot.children():
                    leaf, status = cms.resolve_uol(part)
                    require(status == "ok", part.name)
                    if isinstance(leaf, cms.WzCanvasProperty):
                        frame("00002000/"+action+"/"+part.name, i, part, elapsed, row.get("delay"))
                if weapon.get(action):
                    layer = weapon.get(action).get(str(i)).get("weapon")
                    frame(wid+"/"+action, i, layer, elapsed, row.get("delay"))
                elapsed += abs(row.get("delay", 0))

        after = char["Afterimage/crossBow.img"].parse()
        data["afterimage"] = {v.name: {act.name: dict(lt=properties(act).get("lt"), rb=properties(act).get("rb"),
                                                       frames=[int(c.name) for c in act.children() if c.name.isdecimal()])
                                         for act in v.children()} for v in after.children() if v.name.isdecimal()}
        for action in after.get("0").children():
            for group in action.children():
                if group.name.isdecimal():
                    sequence("crossBow/0/"+action.name+"/"+group.name, group)
        arrow = items["Consume/0206.img"].parse().get("02061000")
        data["ammunition"] = dict(id=2061000, name=string["Consume.img"].parse().get("2061000").get("name").value,
                                  info={k: properties(arrow.get("info")).get(k) for k in ("incPAD", "slotMax")},
                                  bullet=sequence("2061000/bullet", arrow.get("bullet")))
        sounds = sound["Weapon.img"].parse().get(info["sfx"])
        data["weaponSound"] = {v.name: measure(codec, v) for v in sounds.children()}
    return data, levels, frames


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-root", type=Path, default=ROOT,
                        help="Local checkout with CMS079 archives and the reviewed WZ parser")
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    data, levels, frames = inspect(args.source_root / "source-assets/cms079",
                                   args.source_root / "projects/world-travel/.work/source-build/parser")
    outputs = {"cms079.json": json.dumps(data, indent=2, ensure_ascii=False)+"\n",
               "frames.csv": as_csv(frames), "levels.csv": as_csv(levels)}
    for name, content in outputs.items():
        if args.write:
            (HERE/name).write_text(content, encoding="utf8", newline="\n")
        require((HERE/name).read_text(encoding="utf8") == content, "Evidence differs: "+name)
    print(f"Checked {len(outputs)} CMS079 tables, {len(levels)} levels, {len(frames)} canvases.")


if __name__ == "__main__":
    main()
