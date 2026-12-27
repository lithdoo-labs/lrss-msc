"""Recheck read-only evidence. No client, renderer or product runtime is launched."""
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
from chart import trajectory_svg

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
WT = ROOT / "projects/world-travel"
sys.path.insert(0, str(ROOT / "projects/shared/avatar-presets"))
from extract_presets import cms, digest, fixed_source, load, properties, require
from extract_mages import audio

PINS = {
    "maplestory-v62-decomp": "e7e4ca75337fbb9581127614f7de8b6bfa83e4be",
    "openms": "07994de02756356e3e025e3aca9e79433898d2c8",
}


def git(path, *args):
    return subprocess.check_output(["git", "-C", str(path), *args], text=True).strip()


def sources(parser):
    pins = load(WT / "scripts/source-build/reviewed-pins.json")["parser"]
    require(git(parser, "rev-parse", "HEAD") == pins["revision"], "parser revision")
    for name, sha in pins["files"].items():
        require(digest((parser / name).read_bytes()) == sha, name)
    result = dict(references=PINS, parser=pins["revision"], checkedParserFiles=len(pins["files"]),
                  ledger={}, archives={}, items=[], sounds=[])
    with (WT / "research/source-of-truth/evidence.csv").open(encoding="utf-8-sig") as src:
        for row in csv.DictReader(src):
            if row["evidence_id"] in ("EV-82", "EV-85"):
                name = row["source_file"]
                value = digest((WT / name).read_bytes().replace(b"\r\n", b"\n"))
                require(value == row["source_sha256"], name)
                result["ledger"][row["evidence_id"]] = dict(path=name, sha256=value)
    require(len(result["ledger"]) == 2, "ledger")
    cms.load_dependencies(parser)
    with ExitStack() as stack:
        raw = fixed_source(stack, "Item", result["archives"])["Special/0900.img"].parse()
        for idx in range(4):
            code = str(9000000 + idx).zfill(8)
            rows = []
            icon = raw.get(code).get("iconRaw")
            require([c.name for c in icon.children()] == list("0123"), code)
            for c in icon.children():
                require(not cms.is_uol(c), code + "/" + c.name)
                im = cms.decode_scaled_canvas(c, cms.decode_canvas).convert("RGBA")
                values = properties(c)
                require(im.size == (c.width, c.height) and set(values) == {"origin"}, c.name)
                rows.append(dict(frame=int(c.name), width=c.width, height=c.height, origin=values["origin"],
                                 delay=values.get("delay"), alphaRange=im.getchannel("A").getextrema(),
                                 rgbaSha256=digest(im.tobytes())))
            result["items"].append(dict(path="Item.wz/Special/0900.img/" + code + "/iconRaw", frames=rows))
        game = fixed_source(stack, "Sound", result["archives"])["Game.img"].parse()
        codec = cms.Codec(None, ["Sound"])
        for key in ("DropItem", "PickUpItem"):
            sound = game.get(key)
            require(not cms.is_uol(sound), key)
            result["sounds"].append(dict(path="Sound.wz/Game.img/" + key, bytes=sound.value,
                                         **audio(codec, sound, None)))
    return result


def annotate_samples(raw_csv, data):
    """Keep reference observations separate from the proposed 079 art projection."""
    items = dict(zip(("copper", "gold", "note", "bag"), data["items"], strict=True))
    delays = {"copper": [80]*4, "gold": [80]*4, "note": [200]*4, "bag": [4000,120,120,120]}
    output = io.StringIO()
    reader = csv.DictReader(raw_csv.splitlines())
    fields = ["item", "estFrame", "estOriginX", "estOriginY", "estLeft", "estTop", "estKey"]
    writer = csv.DictWriter(output, fieldnames=reader.fieldnames + fields, lineterminator="\n")
    writer.writeheader()
    for row in reader:
        case = row["case"].split("-")[0]
        item = "copper" if case == "pickup" else case
        row["item"] = items[item]["path"].split("/")[-2]
        if row["visible"] == "1":
            # First visible at 30 ms. Both pickup fixtures acknowledge at 1320 ms.
            clock = int(row["ms"]) + (1320 if case == "pickup" else 0) - 30
            offset = clock % sum(delays[item])
            for index, duration in enumerate(delays[item]):
                if offset < duration:
                    break
                offset -= duration
            frame = items[item]["frames"][index]
            row.update(estFrame=index, estOriginX=frame["origin"][0], estOriginY=frame["origin"][1],
                       estLeft=int(row["x"])-frame["width"]//2,
                       estTop=int(row["centerY"])-frame["height"]//2,
                       estKey=-0x40000000 + 29999 + 10*(3000*0 - 1))
        writer.writerow(row)
    return output.getvalue()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--references", type=Path, default=ROOT / ".work/references")
    cli.add_argument("--parser", type=Path, default=ROOT / ".work/tools/wz-python")
    cli.add_argument("--write", action="store_true", help="refresh only this folder's research files")
    args = cli.parse_args()
    for name, sha in PINS.items():
        folder = args.references / name
        require(git(folder, "rev-parse", "HEAD") == sha and not git(folder, "status", "--porcelain"), name)
    data = sources(args.parser.resolve())
    report = json.loads(subprocess.check_output(
        ["node", str(HERE / "sample-openms.mjs"), str((args.references / "openms").resolve())],
        encoding="utf8"))
    report["csv"] = annotate_samples(report["csv"], data)
    for name, obj in [("cms079.json", data), ("comparisons.json", report["comparisons"]),
                      ("motion.csv", report["csv"]), ("motion.svg", trajectory_svg(report["csv"]))]:
        body = obj if isinstance(obj, str) else json.dumps(obj, indent=2, ensure_ascii=False) + "\n"
        if not isinstance(obj, str):
            body = re.sub(r'\[\s*[^\[\]{}]+?\s*\]', lambda m: json.dumps(json.loads(m[0])), body)
        dest = HERE / name
        if args.write:
            dest.write_text(body, encoding="utf8", newline="\n")
        else:
            require(dest.read_text(encoding="utf8") == body, "evidence changed: " + name)
        print(name, len(body.splitlines()), "lines", hashlib.sha256(body.encode()).hexdigest())


if __name__ == "__main__":
    main()
