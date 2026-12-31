"""Read only the Travel navigation regions and their shared CMS079 markers."""
import base64
import json
import sys
from contextlib import closing
from hashlib import file_digest
from io import BytesIO
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/wz_fsdb"))
import convert_cms as cms
from canvas_scale import decode_scaled_canvas


def required(root, path):
    node = root.get(path)
    if node is None:
        raise ValueError(f"Missing {root.name}/{path}")
    return node


def numbered(root):
    return sorted(root.children(), key=lambda child: int(child.name))


def canvas(root, path):
    node = required(root, path)
    if not isinstance(node, cms.WzCanvasProperty) or not node.has_pixels():
        raise ValueError(f"Missing canvas {root.name}/{path}")
    image = decode_scaled_canvas(node, cms.decode_canvas, region=cms.REGION).convert("RGBA")
    data = BytesIO()
    image.save(data, format="PNG")
    return dict(width=image.width, height=image.height, origin=required(node, "origin").value,
                png=base64.b64encode(data.getvalue()).decode("ascii"))


def region(root):
    spots = []
    for node in numbered(required(root, "MapList")):
        spots.append(dict(id=node.name, type=required(node, "type").value,
                          position=required(node, "spot").value,
                          mapNo=[int(n.value) if isinstance(n.value, str) and n.value.isdecimal() else n.value
                                 for n in numbered(required(node, "mapNo"))]))
    return dict(background=canvas(root, "BaseImg/0"), spots=spots)


def map_names(wz, ids):
    names = {}
    with closing(cms.open_package(wz, "String.wz")) as package:
        strings = dict(package.root.walk_images())["Map.img"].parse()
        for group in strings.children():
            for entry in group.children():
                if entry.name.isdecimal() and int(entry.name) in ids:
                    key = entry.name.zfill(9)
                    name = required(entry, "mapName").value.strip()
                    if names.setdefault(key, name) != name:
                        raise ValueError(f"Ambiguous scene name {key}")
    return names


def extract(parser, wz, out, region_ids):
    cms.load_dependencies(parser)
    manifest = json.loads((wz / "manifest.json").read_text(encoding="utf8"))
    if manifest["dataset"] != "CMS079":
        raise ValueError("Expected CMS079 archives")
    for filename in ("Map.wz", "String.wz"):
        archive, = (item for item in manifest["archives"] if item["path"] == filename)
        with (wz / filename).open("rb") as stream:
            if file_digest(stream, "sha256").hexdigest() != archive["sha256"]:
                raise ValueError(f"Unexpected archive {filename}")

    with closing(cms.open_package(wz, "Map.wz")) as package:
        images = dict(package.root.walk_images())
        maps = {key: images[f"WorldMap/{key}.img"].parse() for key in region_ids}
        regions = {key: region(root) for key, root in maps.items()}
        tower = dict(title=required(maps["WorldMap030"], "MapList/32/title").value,
                     link=required(maps["WorldMap030"], "MapLink/0/link/linkMap").value,
                     parent=required(maps["WorldMap031"], "info/parentMap").value)
        if "WorldMap010" in maps:
            for i, child in enumerate(("WorldMap011", "WorldMap012")):
                if (required(maps["WorldMap010"], f"MapLink/{i}/link/linkMap").value != child
                        or required(maps[child], "info/parentMap").value != "WorldMap010"):
                    raise ValueError("Unexpected Victoria link " + child)
        helper = required(images["MapHelper.img"].parse(), "worldMap")
        icons = [canvas(helper, f"mapImage/{i}") for i in range(4)]
        markers = [dict(canvas(helper, f"curPos/{i}"), delayMs=required(helper, f"curPos/{i}/delay").value)
                   for i in range(4)]

    # Keep all four independent marker frames until their images are compared.
    ids = {i for r in regions.values() for spot in r["spots"] for i in spot["mapNo"]}
    source = dict(regions=regions, mapImage=icons, curPos=markers, tower=tower,
                  names=map_names(wz, ids))
    (out / "world-map.json").write_bytes(json.dumps(source, separators=(",", ":")).encode("utf8"))


if __name__ == "__main__":
    extract(*map(Path, sys.argv[1:4]), sys.argv[4:])
