"""Build the Helios and Eos Tower corridors in a fresh FSDB."""
import argparse
import hashlib
import io
import json
import shutil
import sys
import import_mob_content as mob
from pathlib import Path

import convert_cms as cms
import import_adventure_field as field
from audit_helios import EAST, WEST, GAME, WZ, require, rows
from import_helios_reactor import export
from canvas_scale import decode_scaled_canvas


def save(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8", newline="\n")


def export_life(root, wz_dir, dest, maps, corridor, *, towns=(), prairie=(), factory=()):
    archives = json.loads((wz_dir / "manifest.json").read_text(encoding="utf8"))["archives"]
    for entry in archives:
        if entry["path"] in ("Npc.wz", "String.wz"):
            with (wz_dir / entry["path"]).open("rb") as stream:
                require(hashlib.file_digest(stream, "sha256").hexdigest() == entry["sha256"], entry["path"])
    npcs = cms.open_package(wz_dir, "Npc.wz")
    strings = cms.open_package(wz_dir, "String.wz")
    try:
        images = dict(npcs.root.walk_images())
        names = dict(strings.root.walk_images())["Npc.img"].parse()
        actors = {}
        factory_ids = set()
        factory_count = 0
        prairie_ids = set()
        prairie_count = 0
        west_ids = set()
        west_count = 0
        for mid in corridor:
            life = maps[f"Map/Map{str(mid)[0]}/{mid}.img"].parse().get("life")
            mobs, people = [], []
            for i, (source, row) in enumerate(zip(life.children() if life else [], rows(life))):
                if row["type"] == "m":
                    mobs.append(dict(sourceIndex=i, **row))
                else:
                    require(row["type"] == "n", "unexpected life type")
                    people.append(dict(sourceOrder=i, sourceIndex=source.name, fields=row))
            if mid in factory and mobs:
                factory_ids.update(m["id"] for m in mobs)
                factory_count += len(mobs)
                mob.write_rows(dest / "[group]mob.Placement" / f"map.{mid}.jsonl", mobs)
            elif mid in prairie and mobs:
                prairie_ids.update(m["id"] for m in mobs)
                prairie_count += len(mobs)
                mob.write_rows(dest / "[group]mob.Placement" / f"map.{mid}.jsonl", mobs)
            elif mid in towns:
                require(not mobs, f"unexpected M10.1 monster in {mid}")
            if mid in WEST and mobs:
                west_ids.update(m["id"] for m in mobs)
                west_count += len(mobs)
                mob.write_rows(dest / "[group]mob.Placement" / f"map.{mid}.jsonl", mobs)
            if mobs and mid in EAST:
                require(all(m["id"] == "3210208" for m in mobs), "unreviewed east monster")
                (dest / "[group]mob.Placement" / f"map.{mid}.jsonl").write_text(
                    "".join(json.dumps(m, separators=(",", ":")) + "\n" for m in mobs), encoding="utf8", newline="\n")
            templates = []
            for tid in sorted({p["fields"]["id"] for p in people}):
                npc = images[tid + ".img"].parse()
                link = npc.get("info/link")
                target = str(link.value) if link else tid
                frames = []
                for f in images[target + ".img"].parse().get("stand").children():
                    if not f.name.isdecimal():
                        continue
                    node, status = cms.resolve_uol(f)
                    require(status == "ok" and isinstance(node, cms.WzCanvasProperty), tid)
                    bitmap = decode_scaled_canvas(node, cms.decode_canvas, region=cms.REGION).convert("RGBA")
                    buf = io.BytesIO()
                    bitmap.save(buf, format="PNG")
                    key = f"npc/{tid}/stand/{int(f.name)}"
                    png = dest / "[resource]Npc" / (key + ".png")
                    png.parent.mkdir(parents=True, exist_ok=True)
                    png.write_bytes(buf.getvalue())
                    delay = node.get("delay")
                    frames.append(dict(resource=dict(namespace="resource.Npc", key=key,
                                                      contentVersion="sha256:" + hashlib.sha256(buf.getvalue()).hexdigest()),
                                       width=bitmap.width, height=bitmap.height, origin=node.get("origin").value,
                                       sourceDelay=delay.value if delay else None,
                                       sourcePath=f"Npc.wz:{tid}.img/stand/{f.name}",
                                       resolvedPath=f"{target}.img/stand/{node.name}"))
                def selected(obj, keys):
                    return {k: obj.get(k).value for k in keys if obj and obj.get(k)}
                nameset = selected(names.get(str(int(tid))), ("name", "func"))
                info = selected(npc.get("info"), ("hideName", "MapleTV", "MapleTVmsgX", "MapleTVmsgY",
                                                  "MapleTVadX", "MapleTVadY", "float"))
                templates.append(dict(templateId=tid, name=nameset, info=info, stand=frames))
            actors[str(mid)] = dict(placements=people, templates=templates)
        save(root / "npc.json", actors)
        if west_ids:
            require(west_count == 771 and len(west_ids) == 14, "unexpected western placements")
            export_west_mobs(wz_dir, dest, west_ids, dict(strings.root.walk_images())["Mob.img"].parse())
        if factory:
            from import_factory import export_factory
            require(factory_count == 721, "unexpected M10.3 monster count")
            export_factory(wz_dir, dest, factory_ids, dict(strings.root.walk_images())["Mob.img"].parse(), maps, factory)
        if prairie:
            from import_prairie import export_prairie
            require(prairie_count == 464, "unexpected M10.2 monster count")
            export_prairie(wz_dir, dest, prairie_ids, dict(strings.root.walk_images())["Mob.img"].parse(), maps, prairie)
    finally:
        npcs.close()
        strings.close()


def export_attack(root, dest):
    """The sole ordinary attack in the 14 western monster templates."""
    info = root.get("attack1/info")
    properties = {c.name: mob.property_value(c) for c in info.children() if c.name not in ("ball", "hit")}
    require(properties == dict(range=dict(sp=[-25, -28], r=290), type=2, conMP=1,
                               attackAfter=1080, magic=1), "unexpected 3230103 attack properties")
    clips = {}
    for name, delays in (("ball", [100, 100, 100]), ("hit", [130, 200])):
        items = list(info.get(name).children())
        require([f.name for f in items] == list(map(str, range(len(delays)))), name)
        frames = []
        for canvas, delay in zip(items, delays):
            key = f"mob/3230103/attack1/{name}/{canvas.name}"
            require(isinstance(canvas, cms.WzCanvasProperty), key)
            props = {c.name: mob.property_value(c) for c in canvas.children()}
            require(props["delay"] == delay and len(props["origin"]) == 2, key)
            path = dest / "[resource]Mob" / (key + ".png")
            path.parent.mkdir(parents=True, exist_ok=True)
            with cms.decode_canvas(canvas, region=cms.REGION) as image:
                image.save(path, format="PNG", compress_level=1)
            frames.append(dict(frame=canvas.name, width=canvas.width, height=canvas.height,
                               resource=key, properties=props))
        clips[name] = frames
    save(dest / "[group]mob.Attack/mob.3230103.jsonl",
         dict(properties=properties, clips=clips, sourceSha256=mob.EXPECTED_MOB_SHA256))


def export_west_mobs(wz_dir, dest, ids, names):
    """Stage west actors independently of the pinned M8 combat import."""
    require(mob.digest(wz_dir / "Mob.wz") == mob.EXPECTED_MOB_SHA256, "unreviewed Mob.wz")
    archive = cms.open_package(wz_dir, "Mob.wz")
    try:
        images = dict(archive.root.walk_images())
        total = 0
        for tid in sorted(ids):
            root = images[tid + ".img"].parse()
            info = mob.property_value(root.get("info"))
            name = names.get(f"{tid}/name").value
            require(name and "link" not in info, f"unknown western template {tid}")
            actions = [item for item in root.children() if item.name != "info"]
            require("skill" not in info and not any(a.name.startswith("skill") for a in actions), tid)
            require([a.name for a in actions if a.name.startswith("attack")] ==
                    (["attack1"] if tid == "3230103" else []), tid)
            if tid == "3230103":
                export_attack(root, dest)
            frames = []
            for action in actions:
                numbered = [f for f in action.children() if f.name.isdecimal()]
                for frame in sorted(numbered, key=lambda f: int(f.name)):
                    canvas, status = cms.resolve_uol(frame)
                    key = f"mob/{tid}/{action.name}/{frame.name}"
                    require(status == "ok" and isinstance(canvas, cms.WzCanvasProperty), key)
                    props = {c.name: mob.property_value(c) for c in canvas.children()}
                    lt, rb = props.get("lt"), props.get("rb")
                    rect = lt and rb and lt[0] < rb[0] and lt[1] < rb[1]
                    require(len(props["origin"]) == 2 and (rect or action.name in ("regen", "die1")), key)
                    target = dest / "[resource]Mob" / (key + ".png")
                    require(not target.exists(), f"duplicate sprite {key}")
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with cms.decode_canvas(canvas, region=cms.REGION) as image:
                        require(image.size == (canvas.width, canvas.height), key)
                        image.save(target, format="PNG", compress_level=1)
                    frames.append(dict(action=action.name, frame=frame.name, width=canvas.width,
                                       height=canvas.height, resource=key, properties=props,
                                       bodyRectStatus="source" if rect else "source-absent"))
            total += len(frames)
            mob.write_rows(dest / "[group]mob.ActionFrame" / f"mob.{tid}.jsonl", frames)
            mob.write_json(dest / "[struct]mob.Mob" / f"mob.{tid}.json",
                           dict(mobId=tid, name=name, artworkId=tid, linkChain=[tid], info=info,
                                actions=[a.name for a in actions], missingGameplayBodyRects=0,
                                gameplayBodyRectStatus="source-complete"))
        require(total == 345, "unexpected western animation count")
    finally:
        archive.close()


def export_hangar(wz_root, dest, maps):
    """Initial state only. No hit transitions, timers, drops or portal scripts."""
    placements = rows(maps["Map/Map2/221000200.img"].parse().get("reactor"))
    require(len(placements) == 9 and all(p["id"] == "2212004" for p in placements), "hangar reactors")
    archive = cms.open_package(wz_root, "Reactor.wz")
    try:
        root = dict(archive.root.walk_images())["2212004.img"].parse()
        node, status = cms.resolve_uol(root.get("0/0"))
        require(status == "ok" and isinstance(node, cms.WzCanvasProperty), "hangar initial state")
        key = "reactor.2212004.0.0"
        png = dest / "[resource]Map" / (key + ".png")
        with decode_scaled_canvas(node, cms.decode_canvas, region=cms.REGION) as image:
            image.save(png, format="PNG")
            sprite = dict(path="0/0", key=key, width=image.width, height=image.height,
                          origin=node.get("origin").value, sha256=hashlib.sha256(png.read_bytes()).hexdigest())
        save(dest / "[struct]map.Reactor/reactor.2212004.json",
             dict(formatVersion=1, templateId="2212004", frames=[sprite], states=[dict(frame=0, transitions=[])],
                  placements=[dict(mapId="221000200", index=i, **p) for i, p in enumerate(placements)]))
    finally:
        archive.close()


def build(out, fields, wz_root=WZ, game=GAME, west=False, m10=0):
    dest = out / "content/[FSDB]adventure"
    shutil.copytree(game / "content/[FSDB]adventure", dest)
    if west:
        from import_mob_successors import export_successors
        from import_mob_area_buff import export_area_buff
        from import_mob_visual_slots import export_visual_slots
        export_successors(wz_root, out)
        export_area_buff(wz_root, out)
        export_visual_slots(wz_root, out)
    export(wz_root, dest)
    wz = cms.open_package(wz_root, "Map.wz")
    try:
        corridor = EAST + WEST if west else EAST
        factory = []
        towns = []
        prairie = []
        if m10:
            require(west, "M10 requires both M9 corridors")
            manifest = Path(__file__).resolve().parents[1] / "m10/maps.json"
            batches = json.loads(manifest.read_text(encoding="utf8"))
            towns = list(map(int, batches["1"]))
            require(len(towns) == len(set(towns)) == 21, "M10.1 map count")
            corridor = [*corridor, *towns]
            export_hangar(wz_root, dest, dict(wz.root.walk_images()))
            if m10 >= 2:
                prairie = list(map(int, batches["2"]))
                require(len(prairie) == len(set(prairie)) == 21, "M10.2 map count")
                corridor.extend(prairie)
            if m10 >= 3:
                factory = list(map(int, batches["3"]))
                require(len(factory) == len(set(factory)) == 25, "M10.3 map count")
                corridor.extend(factory)
            if m10 >= 4:
                from import_deep import DEEP, export_region
                require(len(DEEP) == len(set(DEEP)) == 24, "M10.4 map count")
                corridor.extend(map(int, DEEP))
                export_region(wz_root, dest, dict(wz.root.walk_images()))
        ids = {str(mid) for mid in corridor}
        export_life(out, wz_root, dest, dict(wz.root.walk_images()), corridor, towns=towns, prairie=prairie, factory=factory)
        if fields is None:
            fields = out / "cms/[FSDB]cms"
            store = cms.Store(fields, roundtrip=False)
            cms.convert_map_package(store, wz, "phase1", ids)
            cms.emit_metadata(store)
            require(not store.errors and not store.collisions, "CMS map conversion failed")
        ids_file = out / ("corridor.txt" if west else "east.txt")
        ids_file.write_text("".join(f"{mid}\n" for mid in corridor), encoding="utf8", newline="\n")
        field.DEST = dest
        sys.argv = ["import_adventure_field", "--source", str(fields), "--maps-file", str(ids_file), "--keep-existing"]
        field.main()
    finally:
        wz.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parser-root", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--converted-maps", type=Path, help="Reuse a local Map.wz conversion during development")
    parser.add_argument("--west", "--west-preview", action="store_true", help="Include the complete western corridor")
    parser.add_argument("--wz-root", type=Path, default=WZ)
    parser.add_argument("--game-root", type=Path, default=GAME)
    parser.add_argument("--m10", type=int, choices=(0, 1, 2, 3, 4), default=0)
    args = parser.parse_args()
    cms.load_dependencies(args.parser_root)
    build(args.out, args.converted_maps, args.wz_root, args.game_root, args.west, args.m10)
    if args.west:
        (args.out / "east.txt").write_text("".join(f"{mid}\n" for mid in EAST), encoding="utf8", newline="\n")
        ids = args.out / "west.txt"
        ids.write_text("".join(f"{mid}\n" for mid in WEST), encoding="utf8", newline="\n")
