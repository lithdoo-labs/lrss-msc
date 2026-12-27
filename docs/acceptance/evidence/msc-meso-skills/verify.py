"""S1-S6. Re-read only the approved asset set. Run deterministic reference probes in memory."""
import argparse
import csv
import hashlib
import io
import json
import re
import subprocess
import sys
from contextlib import ExitStack
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(ROOT / "projects/shared/avatar-presets"))
from extract_presets import body_frames, cms, digest, fixed_source, load, properties, require
from extract_mages import audio, tree

REFS = load(HERE.parent / "msc-drops/cms079.json")["references"]
IDS = ["4211003", "4211006"]


def git(folder, *args):
    return subprocess.check_output(["git", "-C", folder, *args], text=True).strip()


def material(parser):
    pins = load(ROOT / "projects/world-travel/scripts/source-build/reviewed-pins.json")["parser"]
    require(git(parser, "rev-parse", "HEAD") == pins["revision"], "parser revision")
    for file, sha in pins["files"].items():
        require(digest((parser / file).read_bytes()) == sha, file)
    cms.load_dependencies(parser)
    evidence = dict(archives={}, parser=pins["revision"], references=REFS, skills={})
    hashes = evidence["archives"]
    csv_text = io.StringIO()
    rows = csv.writer(csv_text, lineterminator="\n")
    rows.writerow(["id", "path", "frame", "startMs", "endMs", "width", "height", "originX", "originY",
                   "alpha0", "alpha1", "extra", "rgbaSha256"])
    with ExitStack() as stack:
        book = fixed_source(stack, "Skill", hashes)["421.img"].parse().get("skill")
        sounds = fixed_source(stack, "Sound", hashes)["Skill.img"].parse()
        strings = fixed_source(stack, "String", hashes)["Skill.img"].parse()
        ch = fixed_source(stack, "Character", hashes)
        weapon = "Weapon/01332027.img"
        evidence["weapon"] = dict(path="Character.wz/" + weapon + "/info/attackSpeed",
                                  speed=properties(ch[weapon].parse().get("info"))["attackSpeed"])
        evidence["body"] = body_frames(ch["00002000.img"].parse(), ["alert4", "prone2"])
        codec = cms.Codec(None, ["Sound"])
        for key in IDS:
            skill = book.get(key)
            levels = tree(skill.get("level"))
            texts = tree(strings.get(key))
            refs = {n.name: audio(codec, n, None) for n in sounds.get(key).children()}
            meta = {n.name: tree(n) for n in skill.children() if n.name in ("action", "req")}
            rec = dict(root="Skill.wz/421.img/skill/" + key, keys=[c.name for c in skill.children()],
                       text="String.wz/Skill.img/" + key, name=texts["name"], description=texts["desc"],
                       metadata=meta, rankText={k: texts[v["hs"]] for k, v in levels.items()},
                       levels=levels, sounds=refs, clips={})
            evidence["skills"][key] = rec

            def sequence(path, nodes, metadata):
                elapsed = 0
                for idx, node in enumerate(nodes):
                    require(not cms.is_uol(node), path)
                    if not path.startswith("icon"):
                        require(str(idx) == node.name, path)
                    img = cms.decode_scaled_canvas(node, cms.decode_canvas).convert("RGBA")
                    props = properties(node)
                    delay = props.get("delay")
                    extra = {k: v for k, v in props.items() if k not in ("delay", "origin", "a0", "a1")}
                    rows.writerow([key, path, idx, elapsed if delay else None, elapsed + delay if delay else None,
                                   *img.size, *props.get("origin", (None, None)), props.get("a0"), props.get("a1"),
                                   json.dumps(extra) if extra else "", digest(img.tobytes())])
                    elapsed += delay or 0
                rec["clips"][path] = dict(count=len(nodes), durationMs=elapsed or None, properties=metadata)

            def frames(path, parent):
                seq = [n for n in parent.children() if n.name.isdigit()]
                meta = {n.name: tree(n) for n in parent.children() if not n.name.isdigit()}
                sequence(path, seq, meta)

            for name in ("icon", "iconMouseOver", "iconDisabled"):
                sequence(name, [skill.get(name)], {})
            frames("effect", skill.get("effect"))
            if skill.get("hit"):
                for part in skill.get("hit").children():
                    frames("hit/" + part.name, part)
    return evidence, csv_text.getvalue()


def check062(folder):
    # Keep only addresses, not a copy of the other project. Review semantics in the report.
    markers = {
        '132': ['004c98d8', '004c9942', '004ca467', '004ca495', '004cb1ce'],
        '172': ['005cbfb5', '005cbfbc'],
        '175': ['005d544c', '005d5508', '005d552b', '005d5532'],
        '19b': ['0066ee66', '0066eed4', '0066ef3b', '0066ef92', '0066efe2'],
        '1ee': ['007b990d', '007b9943', '007bba4f', '007bba78', '007bbc18', '007bbcd5',
                '007bbd40', '007bbe75', '007bbeb6', '007bbec4', '007bbedf', '007bbf7c', '007bc1f9'],
    }
    for chunk, locations in markers.items():
        text = (folder / ("src/lifted/msmain/chunk_00" + chunk + ".c")).read_text(encoding="utf8")
        for location in locations:
            require("/* " + location + " " in text, "missing 062 address " + location)


def tidy(value):
    body = json.dumps(value, ensure_ascii=False, indent=2)
    def compact(match):
        text = match[0]
        return json.dumps(json.loads(text), ensure_ascii=False) if len(text) < 350 else text
    rendered = re.sub(r'\{\n[^{}\[\]]+?\}|\[\n[^{}\[\]]+?\]', compact, body)
    require(json.loads(rendered) == json.loads(body), "JSON formatting")
    return rendered + "\n"


def timeline(data, frames, cases):
    """Candidate MSC schedule. Never promote its timing or layer choices to a recording."""
    table = io.StringIO()
    writer = csv.writer(table, lineterminator="\n")
    writer.writerow(["case", "source", "zero", "ms", "id", "event", "state", "x", "y", "layer",
                     "path", "frame", "originX", "originY", "alpha0", "alpha1", "sound", "decision"])
    art = list(csv.DictReader(io.StringIO(frames)))
    records = []
    effect = "B+398500"
    def emit(ms, who, event, state, xy, layer="", path="", f=None, sound="", decision=""):
        canvas = [f["frame"], f["originX"], f["originY"], f["alpha0"] or 255, f["alpha1"] or 255] if f else [""] * 5
        records.append([name, "MSC-estimate", "accepted-press", ms, who, event, state, *xy,
                        layer, path, *canvas, sound, decision])

    def clip(ms, who, key, xy, path, layer):
        for f in art:
            if f["id"] == key and f["path"] == path:
                emit(ms + int(f["startMs"]), who, "frame", "playing", xy, layer, path, f)
        end = data["skills"][key]["clips"][path]["durationMs"]
        emit(ms + end, who, "end", "finished", xy, layer, path)

    # Same fixtures as the proc trials. Stationary target M1. All successful amounts here are 1.
    for tag in ("assaulter", "all", "edges", "mixed", "miss", "lethal"):
        name = "proc-" + tag
        sample = cases["proc"][tag]
        at = 540 if tag == "assaulter" else 320
        rolls = iter(sample["rolls"])
        pos = (50, 120)
        winners = []
        for n, value in enumerate(sample["damage"], start=1):
            draw = next(rolls) if value > 0 else None
            succeeds = draw is not None and draw < data["skills"]["4211003"]["levels"]["20"]["prop"]
            emit(at, "M1/" + str(n), "check", "success" if succeeds else "none", pos,
                 decision="skip" if draw is None else str(draw))
            if succeeds:
                winners.append(n)
        require(len(winners) == len(sample["ground"]), "proc trace")
        for i, line in enumerate(winners):
            pile = "D" + str(i + 1)
            emit(at, pile, "create", "waiting", pos, decision="line " + str(line))
            for key, state in [("first", "launching"), ("land", "grounded")]:
                age = sample[key]
                on = at + ((age + 19) // 20) * 20
                emit(on, pile, key, state, (50, 108), "B+29989", "09000000",
                     sound="Game/DropItem" if key == "first" else "",
                     decision=("same-tick" if i else "start") if key == "first" else "eligible")

    # Use/Hit are annotated with authored clip time, not quantized render times.
    for name, key, end in [("enable", "4211003", 900), ("many", "4211006", 880)]:
        xy = (0, 120)
        emit(0, "actor", "admit", "buff-on" if key == "4211003" else "attack", xy,
             "actor", data["skills"][key]["metadata"]["action"]["0"], sound=key+"/Use", decision="start")
        clip(0, "actor", key, xy, "effect", "actor-after")
        emit(end, "actor", "unlock", "idle", xy)
    # Four different variants. Pile order and fixed points from the OpenMS probe.
    due = (655 // 20 + 1) * 20
    for i, (variant, x, y, _, _) in enumerate(cases["many"]["positions"]):
        pile = "D" + str(i + 1)
        emit(0, pile, "reserve", "locked", (x, y), "B+29989")
        emit(due, pile, "remove", "spent", (x, y), effect, variant, sound="4211006/Hit",
             decision="same-tick" if i else "start")
        clip(due, pile, "4211006", (x, y), variant, effect)
    for shot, x in zip(cases["many"]["resolved"], (40, 155, 220), strict=True):
        emit(620, "M" + str(shot["id"]), "damage", "one-contribution", (x, 110), decision="body center")
    name = "p20m1"
    group = cases["grouping"][-1]
    for idx, (value, offset) in enumerate(zip(group["lines"], group["offsetsMs"], strict=True)):
        emit(620 + offset, "M1", "number", str(value), (80, 110 - idx*30), "digits",
             decision="test anchor at body center, values 1..15")
    writer.writerows(sorted(records, key=lambda r: (r[0], r[3])))
    return table.getvalue()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--references", type=Path, default=ROOT / ".work/references")
    cli.add_argument("--parser", type=Path, default=ROOT / ".work/tools/wz-python")
    cli.add_argument("--write", action="store_true")
    args = cli.parse_args()
    for name, rev in REFS.items():
        folder = args.references / name
        require(git(folder, "rev-parse", "HEAD") == rev and not git(folder, "status", "--porcelain"), name)
    check062(args.references / "maplestory-v62-decomp")
    data, frames = material(args.parser.resolve())
    measurements = json.loads(subprocess.check_output(
        ["node", str(HERE / "probe.mjs"), str((args.references / "openms").resolve())],
        input=json.dumps(data), encoding="utf8"))
    files = {"cms079.json": tidy(data), "frames.csv": frames, "experiments.json": tidy(measurements["cases"]),
             "hits.csv": measurements["hits"], "selection.csv": measurements["selection"],
             "timeline.csv": timeline(data, frames, measurements["cases"])}
    for name, text in files.items():
        dest = HERE / name
        if args.write:
            dest.write_text(text, encoding="utf8", newline="\n")
        else:
            require(dest.read_text(encoding="utf8") == text, "evidence changed: " + name)
        print(name, len(text.splitlines()), "lines", hashlib.sha256(text.encode()).hexdigest())


if __name__ == "__main__":
    main()
