"""Recheck the Hero roster and comparable tracks. Does not export game assets."""
import argparse
import csv
import io
import json
import sys
from contextlib import ExitStack
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
WT = ROOT / "projects/world-travel"
sys.path.insert(0, str(ROOT / "projects/shared/avatar-presets"))
import extract_presets as source
from extract_presets import cms, digest, fixed_source, load, properties, require
from extract_mages import tree

JOBS = {"100": 6, "110": 8, "111": 9, "112": 10}
PEERS = "11111001 11110005 11111002 11111003 11111004 11101004 11111006 1321003".split()
AXES = "1412010 1412026 1412033 1412034".split()


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True)


def tracks(node):
    """Digest relative frame paths, RGBA, placement and playback metadata together."""
    frames = []

    def visit(ref, path):
        item, status = cms.resolve_uol(ref)
        require(status == "ok", path)
        if isinstance(item, cms.WzCanvasProperty):
            rgba = cms.decode_scaled_canvas(item, cms.decode_canvas).convert("RGBA")
            row = [path, rgba.size, digest(rgba.tobytes()), properties(item)]
            frames.append(row)
            return row
        children = list(item.children())
        return {p.name: visit(p, path + "/" + p.name) for p in children} if children else item.value

    signature = digest(encode(visit(node, "")).encode())
    return {"frames": len(frames), "sha256": signature}


def measure(stack, base):
    parser = base / "projects/world-travel/.work/source-build/parser"
    pin = load(WT / "scripts/source-build/reviewed-pins.json")["parser"]
    for name, expected in pin["files"].items():
        require(digest((parser / name).read_bytes()) == expected, name)
    assets = base / "source-assets/cms079"
    require(load(assets / "manifest.json") == load(ROOT / "source-assets/cms079/manifest.json"), "079 manifest")
    source.WZ = assets
    cms.load_dependencies(parser)
    hashes = {}
    strings, book, char, snd = [fixed_source(stack, name, hashes)
                                for name in ("String", "Skill", "Character", "Sound")]
    names = strings["Skill.img"].parse()
    sounds = snd["Skill.img"].parse()
    with (WT / "research/result/task057-string-data.csv").open(encoding="utf8", newline="") as f:
        index = {r[1]: r[2:4] for r in csv.reader(f) if r and r[0] == "Skill"}

    def skill(key):
        return book[key[:-4] + ".img"].parse().get("skill").get(key)

    roster = []
    for job, count in JOBS.items():
        ids = sorted(c.name for c in book[job + ".img"].parse().get("skill").children())
        require(len(ids) == count, job)
        missing = sorted(k for k in index if k[:-4] == job and k not in ids)
        require(missing == (["1121009"] if job == "112" else []), job + " strings")
        roster.extend(ids)
    require(not skill("1121009") and not sounds.get("1121009"), "Hero Axe")
    report = {"archives": hashes, "parser": pin["revision"], "stringOnly": {"1121009": index["1121009"]},
              "tracks": {}, "axes": {}}
    rows = []
    for key in roster + PEERS:
        root = skill(key)
        text = properties(names.get(key))
        require(index[key] == [text["name"], text.get("desc", "").replace("\n", r"\n")], key)
        levels = tree(root.get("level"))
        require(set(map(int, levels)) == set(range(1, len(levels)+1)), key)
        top = levels[str(len(levels))]
        rows.append({"job": key[:-4], "id": key, "name": text["name"], "rank": len(levels),
                     "actions": encode(tree(root.get("action"))) if root.get("action") else "",
                     "req": encode(tree(root.get("req"))) if root.get("req") else "",
                     "level": encode(top), "maxText": text.get(top.get("hs"), "").replace("\n", r"\n"),
                     "description": index[key][1]})
        if key in ("1111004", "1111006", "11111002", "11111003"):
            require(sorted(int(t.name) for t in root.get("finish").children()) == list(range(1,11)), key)
        if key in ("1111002", "1120003", "1111004", "1111006", "1121008", "1121006",
                   "11111001", "11110005", "11111002", "11111003", "11111004", "1321003"):
            entry = report["tracks"][key] = {k: tracks(root.get(k))
                for k in ("finish", "effect", "effect0", "state", "hit", "mob") if root.get(k)}
            audio = sounds.get(key)
            codec = cms.Codec(None, ["Sound"])
            entry["sounds"] = {s.name: digest(codec.sound_bytes(cms.resolve_uol(s)[0]))
                               for s in audio.children()} if audio else {}

    # Compare entire tracks including playback metadata. Equal media does not
    # imply equal level fields, target limits or eligibility in either product.
    pairs = {"1111002": "11111001", "1120003": "11110005", "1111004": "11111002",
             "1111006": "11111003", "1121008": "11111004", "1121006": "1321003"}
    for hero, other in pairs.items():
        require(report["tracks"][hero] == report["tracks"][other], hero + " vs " + other)
    report["matchingTracks"] = pairs
    weapon_names = strings["Eqp.img"].parse().get("Eqp").get("Weapon")
    actions = source.body_frames(char["00002000.img"].parse(), ["brandish2", "rush2", "alert4"])
    report["actions"] = actions
    for key in AXES:
        item = char["Weapon/0" + key + ".img"].parse()
        info = properties(item.get("info"))
        require(info["afterImage"] == "axe", key)
        for action in ["stand2", "walk2", "swingT1", "swingT2", "swingT3", "swingTF", "stabO1", "stabO2", "stabOF", "alert"]:
            require(item.get(action) is not None, key + " " + action)
        for frames in actions.values():
            for frame in frames:
                if "action" in frame:
                    require(item.get(frame["action"]).get(str(frame["frame"])) is not None, key)
        report["axes"][key] = {"name": properties(weapon_names.get(key))["name"],
                              **{k: info[k] for k in ("reqLevel", "attackSpeed", "afterImage", "stand", "walk")}}
    return rows, report


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--sources", type=Path, default=ROOT)
    cli.add_argument("--write", action="store_true")
    args = cli.parse_args()
    with ExitStack() as stack:
        rows, report = measure(stack, args.sources.resolve())
    out = io.StringIO()
    writer = csv.DictWriter(out, list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    for filename, text in [("skills.csv", out.getvalue()),
                           ("cms079.json", json.dumps(report, ensure_ascii=False, indent=2) + "\n")]:
        path = HERE / filename
        if args.write:
            path.write_text(text, encoding="utf8", newline="\n")
        require(path.read_text(encoding="utf8") == text, filename)
        print(filename, digest(text.encode()))


if __name__ == "__main__":
    main()
