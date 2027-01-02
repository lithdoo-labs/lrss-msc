"""Reconcile all Victoria regions with CMS079, without publishing fields.

By default compare the checked-in static review tables. Use --write to
regenerate them. Door matching here is only by source ID and exact target name.
"""
import argparse
import csv
import hashlib
import io
import json
import sys
from collections import defaultdict, deque
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/wz_fsdb"))
import convert_cms as cms

# fields, mobs, NPCs, reactors, cross, same, >512, split backgrounds, automatic
EXPECTED = [
    (11, 0, 76, 0, 22, 25, 0, 6, 0),
    (37, 1662, 167, 38, 76, 70, 6, 3, 0),
    (93, 2750, 102, 22, 252, 57, 1, 9, 29),
    (31, 1052, 7, 70, 62, 0, 9, 6, 1),
    (42, 1510, 46, 0, 102, 4, 15, 0, 22),
    (20, 237, 51, 96, 36, 23, 1, 0, 0),
]
EXCLUDED = {100000201, 101000003, 101000301, 104000004,
            105040401, 105040402, 105050500, 193000000}


def check(value, expected, label):
    if value != expected:
        raise ValueError(f"{label}: expected {expected}, found {value}")


def children(node, key):
    group = node.get(key)
    return list(group.children()) if group is not None else []


def val(node, key, default=None):
    child = node.get(key)
    return child.value if child is not None else default


def paths(roots, links):
    queue = deque(roots)
    result = {i: [i] for i in roots}
    while queue:
        i = queue.popleft()
        for j in sorted(links[i]):
            if j not in result:
                result[j] = result[i] + [j]
                queue.append(j)
    return result


def read_scope(wz, geometry):
    data = json.loads(wz.joinpath("manifest.json").read_text("utf8"))
    check(data["dataset"], "CMS079", "dataset")
    for name in ("Map.wz", "String.wz"):
        record, = [a for a in data["archives"] if a["path"] == name]
        with (wz / name).open("rb") as stream:
            check(hashlib.file_digest(stream, "sha256").hexdigest(), record["sha256"], name)
    batches = json.loads(Path(__file__).with_name("maps.json").read_text("utf8"))
    check([len(batches[str(i)]) for i in range(1, len(batches) + 1)], [r[0] for r in EXPECTED], "batch sizes")
    stage = {int(mid): int(k) for k, ids in batches.items() for mid in ids}
    check(len(stage), sum(map(len, batches.values())), "unique fields")
    with closing(cms.open_package(wz, "String.wz")) as package:
        strings = dict(package.root.walk_images())["Map.img"].parse()
        names = {int(e.name): val(e, "mapName").strip() for g in strings.children()
                 for e in g.children() if e.name.isdecimal() and int(e.name) in stage}
    check(set(names), set(stage), "field names")
    stats, portals, places = {}, {}, defaultdict(list)
    with closing(cms.open_package(wz, "Map.wz")) as package:
        images = dict(package.root.walk_images())
        for region, count in (("010", 91), ("011", 10), ("012", 39)):
            world = images[f"WorldMap/WorldMap{region}.img"].parse()
            spots = children(world, "MapList")
            check(len(spots), count, region)
            for point in spots:
                # WorldMap010/14 stores 101020010 as a decimal string.
                ids = {int(p.value) for p in children(point, "mapNo")}
                if not ids.intersection(stage):
                    raise ValueError(f"Uncovered navigation point {region}/{point.name}")
                for i in ids:
                    places[i].append(f"{region}/{point.name}")
        check(set(places) - set(stage), EXCLUDED, "excluded fields")
        check(len(set(stage) - set(places)), 46, "door-only fields")
        for i in sorted(stage):
            scene = images[f"Map/Map{i//100000000}/{i}.img"].parse()
            life = children(scene, "life")
            mobs = [val(p, "id") for p in life if val(p, "type") == "m"]
            npcs = sum(val(p, "type") == "n" for p in life)
            floors = [(layer, platform, part) for layer in children(scene, "foothold")
                      for platform in layer.children() for part in platform.children()]
            ropes = children(scene, "ladderRope")
            if geometry:
                parts = [dict(layer=int(layer.name), platform=int(platform.name), id=int(part.name),
                              **{k: val(part, k) for k in ("x1", "y1", "x2", "y2", "prev", "next",
                                                          "force", "forbidFallDown")})
                         for layer, platform, part in floors]
                lines = [dict(id=int(r.name), sourceOrder=n,
                              **{k: val(r, k) for k in ("x", "y1", "y2", "page", "l", "uf")})
                         for n, r in enumerate(ropes)]
                print(json.dumps(dict(mapId=str(i), footholds=parts, ropes=lines), separators=(",", ":")))
            split = any(val(p, "bS") == "grassySoil" and val(p, "no") == 2
                        for p in children(scene, "back"))
            portals[i] = [{k: val(p, k) for k in ("pn", "pt", "x", "y", "tm", "tn", "script")}
                          | {"order": int(p.name)} for p in children(scene, "portal")]
            stats[i] = (len(mobs), npcs, len(children(scene, "reactor")), len(floors), len(ropes),
                        len(set(mobs)), len(portals[i]), int(split), val(scene, "info/bgm"),
                        " ".join(str(r.name) for r in ropes if val(r, "y1") > val(r, "y2")))
    return stage, names, places, stats, portals


def tables(wz, geometry):
    stage, names, places, stats, portals = read_scope(wz, geometry)
    doors, missing = [], set()
    for i in sorted(stage):
        for p in portals[i]:
            j = p["tm"]
            if p["pt"] not in (1, 2, 3, 10) or p["script"] or j == 999999999:
                continue
            if j not in stage:
                raise ValueError(f"Unexpected fixed exit {i}/{p['pn']} -> {j}")
            targets = [q for q in portals[j] if q["pn"] == p["tn"]]
            if not targets:
                missing.add((i, p["pn"], j, p["tn"]))
            elif len(targets) > 1:
                raise ValueError(f"Ambiguous exit {i}/{p['pn']} -> {j}/{p['tn']}")
            doors.append((max(stage[i], stage[j]), i, j, p, targets[0] if targets else None))
    check(missing, {(101010103, f"goSleepy{k}", 105040300, "jumpSP") for k in range(12)}, "missing targets")
    check(len(doors), 729, "all fixed doors")
    fields = [["批次", "ID", "地图名", "导航页/点位", "本批固定门路径示例", "怪物", "NPC", "机关", "地形段",
               "绳梯", "怪物模板", "门总记录", "超宽背景", "BGM", "反向绳梯序号", "未执行脚本"]]
    header = ["批次", "来源ID", "来源名", "来源序号", "门名", "类型", "X", "Y", "目标ID", "目标名",
              "目标门", "目标序号", "目标X", "目标Y", "重开旧入口", "源数据核对"]
    cross, same = [header], [header]
    forward, reverse = defaultdict(set), defaultdict(set)
    for k, expected in enumerate(EXPECTED, 1):
        ids = sorted(i for i in stage if stage[i] == k)
        new = [d for d in doors if d[0] == k]
        for _, i, j, p, q in new:
            if q:
                forward[i].add(j)
                reverse[j].add(i)
            target = (q["order"], q["x"], q["y"]) if q else ("", "", "")
            (same if i == j else cross).append([k, i, names[i], p["order"], p["pn"], p["pt"],
                p["x"], p["y"], j, names[j], p["tn"], *target, int(stage[i] < k),
                "目标唯一，待验证落地" if q else "目标缺失，保持关闭"])
        roots = [100000000] if k < 6 else [100000000, 110000000, 120000000, 101000400]
        reach = paths(roots, forward)
        opened = {i for i in stage if stage[i] <= k}
        check(set(reach), opened, f"M11.{k} reachability")
        check(set(paths(roots, reverse)), opened, f"M11.{k} return")
        for i in ids:
            scripts = sorted({p["script"] for p in portals[i] if p["script"]})
            fields.append([k, i, names[i], " ".join(places[i]), " → ".join(map(str, reach[i])),
                           *stats[i], " ".join(scripts)])
        local = sum(i == j for _, i, j, p, q in new)
        check((len(ids), *(sum(stats[i][n] for i in ids) for n in range(3)),
               len(new) - local, local, sum(stats[i][3] > 512 for i in ids),
               sum(stats[i][7] for i in ids), sum(p["pt"] == 3 for _, i, j, p, q in new)),
              expected, f"M11.{k} placement and portal counts")
    check([max(row[n] for row in stats.values()) for n in (0, 1, 3, 4, 5, 6)],
          [120, 44, 1531, 74, 12, 55], "source maxima")
    return {"ORDINARY-MAPS": fields, "PORTAL-PROBES": cross, "SAME-MAP-PORTALS": same}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--wz-root", type=Path, default=ROOT.parents[1] / "source-assets/cms079")
    parser.add_argument("--parser-root", type=Path, default=ROOT / ".work/source-build/parser")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--geometry", action="store_true", help="Emit isolated collision inputs as JSON lines")
    args = parser.parse_args()
    cms.load_dependencies(args.parser_root)
    for name, rows in tables(args.wz_root, args.geometry).items():
        path = ROOT / "design/references" / f"M11-{name}.csv"
        buf = io.StringIO()
        csv.writer(buf, lineterminator="\n").writerows(rows)
        if args.write:
            path.write_bytes(buf.getvalue().encode("utf8"))
        elif path.read_text("utf8") != buf.getvalue():
            raise ValueError(f"Review table drift: {path.name}")
        if not args.geometry:
            print(path.name, len(rows) - 1)
