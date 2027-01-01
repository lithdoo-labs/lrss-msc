"""Read the four foothold lists in native Map.wz directory order, including walls."""
from contextlib import ExitStack
import json
import os
from pathlib import Path
from probe import ROOT, cms, digest, fixed_source, load, prop, require

parser = Path(os.environ.get("WZ_PYTHON_CHECKOUT", ROOT / ".work/tools/wz-python")).resolve()
for name, sha in load(ROOT / "projects/world-travel/scripts/source-build/reviewed-pins.json")["parser"]["files"].items():
    require(digest((parser / name).read_bytes()) == sha, name)
cms.load_dependencies(parser)
maps = {}
with ExitStack() as stack:
    images = fixed_source(stack, "Map", {})
    for mid, count in [("220070301", 64), ("220070400", 24), ("230040420", 43), ("280030000", 172)]:
        root = images["Map/Map2/" + mid + ".img"].parse()
        maps[mid] = [
            [int(h.name), *[prop(h, k) for k in ("x1", "y1", "x2", "y2")]]
            for layer in root.get("foothold").children()
            for group in layer.children()
            for h in group.children()
        ]
        require([s[0] for s in maps[mid]] == list(range(1, count + 1)), mid)
print(json.dumps(maps))
