"""Read selected CMS079 Mob.wz metadata for a frozen set of product templates."""
import argparse
import os
import re
import sys
from collections import Counter
from contextlib import ExitStack
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(ROOT / "projects/shared/avatar-presets"))
from extract_presets import WZ, cms, digest, fixed_source, load, require


def child(node, key):
    found = node.child(key) if node is not None else None
    value, status = cms.resolve_uol(found)
    require(status == "ok", f"{key}: {status}")
    return value


def prop(node, key):
    found = child(node, key)
    return found.value if found is not None else None


def indexed(node):
    if node is None:
        return []
    keys = sorted((c.name for c in node.children() if c.name.isdigit()), key=int)
    return [child(node, k) for k in keys]


def movement_frames(root, action):
    return [(prop(f, "delay"), prop(f, "lt"), prop(f, "rb")) for f in indexed(child(root, action))]


def inspect(images, mob):
    # info/link selects artwork. Keep AI fields and revive slots on the original ID.
    root = images[mob + ".img"].parse()
    info = child(root, "info")
    art, seen = mob, set()
    while (link := prop(child(root, "info"), "link")) is not None:
        seen.add(art)
        art = str(link).zfill(7)
        require(art not in seen, f"{mob}: circular info/link")
        root = images[art + ".img"].parse()
    jump = child(root, "jump")
    frames = indexed(jump)
    require(jump is None or frames, f"{mob}: empty jump")
    require(all(isinstance(f, cms.WzCanvasProperty) for f in frames), f"{mob}: jump frame")
    attacks = {}
    for action in root.children():
        if re.fullmatch(r"attack\d+", action.name):
            meta = child(child(root, action.name), "info")
            values = {k: prop(meta, k) for k in ("type", "jumpAttack", "tremble", "attackAfter", "desease", "level")}
            if values["jumpAttack"] == 1:
                area = child(meta, "range")
                values["range"] = (prop(area, "lt"), prop(area, "rb"))
            attacks[action.name] = values
    chase = movement_frames(root, "chase")
    return dict(
        art=art,
        jump=tuple(prop(f, "delay") for f in frames),
        ground=child(root, "move") is not None and child(root, "fly") is None,
        jump_config=tuple(k.name for k in info.children() if "jump" in k.name.lower()),
        boxes=sum(child(f, "lt") is not None and child(f, "rb") is not None for f in frames),
        attacks=attacks,
        firstAttack=prop(info, "firstAttack") == 1,
        regen=child(root, "regen") is not None,
        chase=chase,
        move=movement_frames(root, "move") if chase else [],
        revive=[str(slot.value).zfill(7) for slot in indexed(child(info, "revive"))],
    )


def report(name, ids, rows):
    counts = Counter()
    for mob in ids:
        row = rows[mob]
        flagged = any(a["jumpAttack"] == 1 for a in row["attacks"].values())
        counts[bool(row["jump"]), flagged] += 1
    print(name, len(ids), "neither / jump only / jumpAttack only / both:",
          *(counts[key] for key in ((False, False), (True, False), (False, True), (True, True))))
    print("  jump delays (ms):", dict(Counter(rows[i]["jump"] for i in ids if rows[i]["jump"])))
    for key in ("firstAttack", "regen", "revive"):
        print(" ", key, {i: rows[i][key] for i in ids if rows[i][key]})
    for i in ids:
        if rows[i]["chase"]:
            print(" ", i, "move / chase (delay, lt, rb):", rows[i]["move"], rows[i]["chase"])
    for mob in ids:
        for action, meta in rows[mob]["attacks"].items():
            if meta["jumpAttack"] == 1 or meta["desease"] is not None:
                print(" ", mob, action, meta)
    successors = {target for i in ids for target in rows[i]["revive"]}
    print("  direct successors outside template set:", {i: rows[i]["art"] for i in sorted(successors - set(ids))})


def prepare_samples(images, out, jump_ids):
    """Minimal regional FSDB inputs for check-motion, without a full WT build."""
    from import_mob_content import write_json, write_rows
    from import_mob_successors import export_frames

    dest = out / "content/[FSDB]adventure"
    needed = {"2230103": "regen", "2230104": "regen", "8160000": None, "8170000": None}
    needed.update(dict.fromkeys(jump_ids, "jump"))
    for tid, action in sorted(needed.items()):
        root = images[tid + ".img"].parse()
        info = child(root, "info")
        require(prop(info, "link") is None, f"{tid}: unexpected art link")
        write_json(dest / "[struct]mob.Mob" / f"mob.{tid}.json", dict(
            mobId=tid, artworkId=tid, info={"firstAttack": prop(info, "firstAttack")},
            actions=[node.name for node in root.children() if node.name != "info"]))
        if action:
            frames = export_frames(dest / "[resource]Mob", tid, action, child(root, action))
            for frame in frames:
                delay = frame["properties"].get("delay")
                if isinstance(delay, str):
                    require(tid in ("0210100", "1210103") and delay.isdecimal(), tid)
                    frame["properties"]["delay"] = int(delay)
            write_rows(dest / "[group]mob.ActionFrame" / f"mob.{tid}.jsonl", frames)


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("products", nargs="?", type=Path, default=HERE / "products-v2.json")
    args.add_argument("--sample-out", type=Path, help="write local WT probe inputs in a new directory")
    opts = args.parse_args()
    groups = load(opts.products)
    parser = Path(os.environ.get("WZ_PYTHON_CHECKOUT", ROOT / ".work/tools/wz-python")).resolve()
    pins = load(ROOT / "projects/world-travel/scripts/source-build/reviewed-pins.json")["parser"]
    for filename, sha in pins["files"].items():
        require(digest((parser / filename).read_bytes()) == sha, filename)
    cms.load_dependencies(parser)
    archives = {}
    with ExitStack() as stack:
        images = fixed_source(stack, "Mob", archives)
        print(archives)
        ids = {i for group in groups.values() for i in group["ids"]}
        rows = {i: inspect(images, i) for i in sorted(ids)}
        wt = {i for name, group in groups.items() if name.startswith("wt") for i in group["ids"]}
        jump_ids = [i for i in sorted(wt) if rows[i]["jump"]]
        print("WT jump delays (raw):", Counter(rows[i]["jump"] for i in jump_ids))
        print("WT jump with move and no fly, one box:",
              sum(rows[i]["ground"] and rows[i]["boxes"] == 1 for i in jump_ids))
        print("WT info keys containing jump:", Counter(k for i in wt for k in rows[i]["jump_config"]))
        if opts.sample_out:
            opts.sample_out.mkdir(parents=True, exist_ok=False)
            prepare_samples(images, opts.sample_out, jump_ids)
        for i in sorted({s for row in rows.values() for s in row["revive"]} - ids):
            rows[i] = inspect(images, i)
        for name, group in groups.items():
            require(group["ids"] == sorted(set(group["ids"])), f"{name}: expected unique sorted IDs")
            report(name, group["ids"], rows)
        for i in ("3000005", "3230305", "5130104", "4130103", "8500003", "8500004", "8800009", "8800010"):
            if i in ids:
                print(i, "jump delays:", rows[i]["jump"], "frames with lt/rb:", rows[i]["boxes"])
        for i in ("4230105", "4230122", "4130102", "4130104"):
            if i in ids:
                print(i, "art:", rows[i]["art"], "firstAttack=1:", rows[i]["firstAttack"])
    if opts.sample_out:
        from import_mob_successors import export_successors
        from import_mob_area_buff import export_area_buff
        from import_mob_visual_slots import export_visual_slots
        export_successors(WZ, opts.sample_out)
        export_area_buff(WZ, opts.sample_out)
        export_visual_slots(WZ, opts.sample_out)


if __name__ == "__main__":
    main()
