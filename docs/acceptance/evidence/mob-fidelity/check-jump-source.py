"""Inspect CMS079 attack flags and compare WT's small admission table with the archive."""
import json
import os
import re
import subprocess
from collections import Counter
from contextlib import ExitStack
from pathlib import Path

from probe import ROOT, HERE, cms, digest, fixed_source, inspect, load, require


def main():
    parser = Path(os.environ.get("WZ_PYTHON_CHECKOUT", ROOT / ".work/tools/wz-python")).resolve()
    pins = load(ROOT / "projects/world-travel/scripts/source-build/reviewed-pins.json")["parser"]
    for filename, expected in pins["files"].items():
        require(digest((parser / filename).read_bytes()) == expected, filename)
    cms.load_dependencies(parser)
    with ExitStack() as stack:
        archive = {}
        images = fixed_source(stack, "Mob", archive)
        rows = {name[:-4]: inspect(images, name[:-4]) for name in sorted(images)
                if re.fullmatch(r"\d{7}\.img", name)}
    print(archive)
    attacks = [(tid, action, props) for tid, row in rows.items() for action, props in row["attacks"].items()]
    marked = [(tid, action, props) for tid, action, props in attacks if props["jumpAttack"] == 1]
    print("Templates, attacks, marked:", len(rows), len(attacks), len(marked))
    print("By artwork/action:", len({(rows[tid]['art'], k) for tid, k, _ in attacks}),
          len({(rows[tid]['art'], k) for tid, k, _ in marked}))
    print("Type, tremble, jump clip:", Counter((p["type"], p["tremble"], bool(rows[tid]["jump"]))
          for tid, _, p in marked))
    print("Type 0 rb.y == 0:", Counter(p["range"][1][1] == 0 for _, _, p in marked if p["type"] == 0))
    print("Flag vs tremble:", Counter((p["jumpAttack"], p["tremble"]) for _, _, p in attacks))
    print("Explicit zero:", [(tid, k) for tid, k, p in attacks if p["jumpAttack"] == 0])
    for tid in ["9400705", "8200012", "8800009", "8800010"]:
        print(tid, rows[tid]["attacks"])
    products = load(HERE / "products-v2.json")
    ids = set(products["wt505"]["ids"])
    linked = {child for tid in ids for child in rows[tid]["revive"]}
    adopted = {}
    for tid, action, props in marked:
        if tid not in ids | linked:
            continue
        require(action == "attack1" and props["type"] == 0, f"{tid}/{action}: check adoption")
        lt, rb = props["range"]
        adopted[tid] = [rows[tid]["art"], props["attackAfter"], *lt, *rb]
    published = subprocess.run(["node", "--input-type=module", "-e",
        "import {groundAttackSources} from './projects/world-travel/systems/adventure-map/combat/mob/ground-attack.mjs';"
        "process.stdout.write(JSON.stringify(groundAttackSources))"],
        cwd=ROOT, check=True, capture_output=True)
    require(adopted == json.loads(published.stdout), "WT ground attack table differs from the archive")
    print("WT attack1/type 0 rows matched:", adopted)


if __name__ == "__main__":
    main()
