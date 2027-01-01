"""Inspect CMS079 movement coefficients, free and fixed mobs, and selected terrain."""
import csv
import os
from contextlib import ExitStack
from pathlib import Path

from probe import HERE, ROOT, child, cms, digest, fixed_source, inspect, load, prop, require


def main():
    parser = Path(os.environ.get("WZ_PYTHON_CHECKOUT", ROOT / ".work/tools/wz-python")).resolve()
    pins = load(ROOT / "projects/world-travel/scripts/source-build/reviewed-pins.json")["parser"]
    for filename, expected in pins["files"].items():
        require(digest((parser / filename).read_bytes()) == expected, filename)
    cms.load_dependencies(parser)
    with (HERE / "template-census.csv").open(encoding="utf-8-sig", newline="") as f:
        ids = [r["模板"].split("/")[-1] for r in csv.DictReader(f) if "free/" in r["WT运动及介质"]]
    require(len(ids) == 15, "Unexpected free template scope")
    with ExitStack() as stack:
        hashes = {}
        mobs = fixed_source(stack, "Mob", hashes)
        maps = fixed_source(stack, "Map", hashes)
        print(hashes)
        physics = maps["Physics.img"].parse()
        values = {key: prop(physics, key) for key in
                  ("flySpeed", "swimSpeed", "flyForce", "swimForce", "floatDrag1", "gravityAcc", "jumpSpeed")}
        print("motion", values)
        require(list(values.values()) == [200, 140, 120000, 120000, 100000, 2000, 555], "Motion data drift")
        fixed = ("4230105", "4230122", "4130102", "4130104", "2230108", "8140555", "2230103", "2230104")
        for tid in (*fixed, "2230102", "3230305"):
            row = inspect(mobs, tid)
            print(tid, "art", row["art"], "attacks", list(row["attacks"]),
                  "jump", row["jump"], "jump config", row["jump_config"])
            if tid in fixed:
                require(len(row["attacks"]) == int(tid not in fixed[-2:]), tid)
        for map_id in ("101030001", "230030100"):
            folder = "Map/Map" + map_id[0] + "/"
            field = maps[folder + map_id + ".img"].parse()
            info = child(field, "info")
            print(map_id, "field", {key: prop(info, key) for key in ("swim", "drag", "returnMap", "forcedReturn")})
        keys = set()
        for tid in ids:
            info = child(mobs[tid + ".img"].parse(), "info")
            keys.update(node.name for node in info.children())
            print(tid, "flySpeed", prop(info, "flySpeed"), "firstAttack", prop(info, "firstAttack"))
        print("all free info keys", sorted(keys))
        for map_id, slot, tid in [("221040300", "22", "4230117"), ("230030100", "17", "2230107")]:
            field = maps["Map/Map2/" + map_id + ".img"].parse()
            life = child(child(field, "life"), slot)
            require(str(prop(life, "id")) == tid, "Unexpected life identity")
            print(map_id, slot, {k.name: k.value for k in life.children()})
            segments = [(int(group.name), int(s.name), *(prop(s, k) for k in ("x1", "y1", "x2", "y2")))
                        for layer in child(field, "foothold").children()
                        for group in layer.children() for s in group.children()]
            print("groups", len({s[0] for s in segments}), "segments", len(segments),
                  "reversed or vertical", sum(s[2] >= s[4] for s in segments))


if __name__ == "__main__":
    main()
