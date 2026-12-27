"""Isolated Boss Battle scene inputs. Only the clock admits a transition."""
import argparse
from contextlib import ExitStack
import hashlib
import json
import sys
from pathlib import Path

PRODUCT = Path(__file__).resolve().parents[1]
WZ = PRODUCT.parents[1] / "source-assets/cms079"
sys.path.insert(0, str(PRODUCT.parent / "world-travel/scripts/wz_fsdb"))
import convert_cms as cms
import import_adventure_field as field
from audit_helios import require, rows, verify_inputs
from build_helios_slice import export_life, save
from canvas_scale import decode_scaled_canvas
from extract_skills import fixed_source


def export_reactor(archive, dest, mid, placement):
    tid = placement["id"]
    root = dict(archive.root.walk_images())[tid + ".img"].parse()
    idle = root.get("0")
    frames = []
    states = [dict(frame=0, transitions=[])]
    clock = None
    if tid == "2201004":
        clock = json.loads((PRODUCT / "research/bosses/papulatus/field.json").read_text("utf8"))["clock"]

    def add(parent, label, count, reviewed=None):
        start = len(frames)
        for frame in parent.children():
            if not frame.name.isdecimal():
                continue
            require(int(frame.name) == len(frames) - start, "unordered reactor")
            node, status = cms.resolve_uol(frame)
            require(status == "ok" and isinstance(node, cms.WzCanvasProperty), tid)
            key = f"reactor.{tid}.{label}.{frame.name}"
            path = dest / "[resource]Map" / (key + ".png")
            with decode_scaled_canvas(node, cms.decode_canvas, region=cms.REGION) as image:
                image.save(path, format="PNG")
                delay = node.get("delay")
                data = dict(key=key, width=image.width, height=image.height, origin=node.get("origin").value,
                            delay=delay.value if delay else None, sha256=hashlib.sha256(path.read_bytes()).hexdigest())
                if reviewed:
                    ref = reviewed[frame.name]
                    require(hashlib.sha256(image.convert("RGBA").tobytes()).hexdigest() == ref["canvas"]["rgba"]
                            and data["delay"] == ref.get("delay") and list(data["origin"]) == ref["origin"], key)
                frames.append(data)
        require(len(frames) - start == count, "unexpected reactor clip")
        return list(range(start, len(frames)))

    add(idle, "0", {"2111001": 1, "2201004": 7}[tid], clock and clock["0"])
    if clock:
        hit = add(idle.get("hit"), "0.hit", 8, clock["0"]["hit"])
        terminal, = add(root.get("1"), "1", 1, clock["1"])
        states[0]["transitions"].append(dict(to=1, frames=hit))
        states.append(dict(frame=terminal, transitions=[]))
    return dict(formatVersion=1, templateId=tid, frames=frames, states=states,
                placements=[dict(index=0, mapId=mid, **placement)])


def enemy_ship(images, root, dest):
    obj = {p.name: p.value for p in root.get("shipObj").children()}
    require(obj["shipKind"] == 1 and obj["shipObj"] == "Map/Obj/vehicle/ship/ossyria/97", "unexpected ship")
    frame = images["Obj/vehicle.img"].parse().get("ship").get("ossyria").get("97").get("0")
    with decode_scaled_canvas(frame, cms.decode_canvas, region=cms.REGION) as image:
        image.save(dest / "enemy.png")
        return dict(**obj, origin=frame.get("origin").value, width=image.width, height=image.height)


def extract(out):
    routes = json.loads((PRODUCT / "content/routes.json").read_text(encoding="utf8"))
    ids = [route["mapId"] for route in routes]
    require(set(ids) == {"200090010", "280030000", "220080001", "230040420"}, "unexpected map set")
    hashes = verify_inputs(WZ)
    dest = out / "content/[FSDB]adventure"
    dest.mkdir(parents=True)
    maps = cms.open_package(WZ, "Map.wz")
    reactors = cms.open_package(WZ, "Reactor.wz")
    try:
        images = dict(maps.root.walk_images())
        store = cms.Store(out / "cms/[FSDB]cms", roundtrip=False)
        cms.convert_map_package(store, maps, "phase1", set(ids))
        cms.emit_metadata(store)
        require(not store.errors and not store.collisions, "CMS map conversion failed")
        field.SOURCE, field.DEST = out / "cms/[FSDB]cms", dest
        field.import_maps(ids)
        export_life(out, WZ, dest, images, [int(mid) for mid in ids])
        audit = {}
        for route in routes:
            mid = route["mapId"]
            root = images[f"Map/Map2/{mid}.img"].parse()
            portals = rows(root.get("portal"))
            door, = [p for p in portals if p["pn"] == route["portal"]]
            require(door["pt"] in (1, 2), "unexpected exit type")
            # Display a normal portal at each selected exit in this private projection only.
            path = dest / "[group]map.Portal" / f"map.{mid}.jsonl"
            data = field.load_jsonl(path)
            exit_row, = [row for row in data if row["pn"] == door["pn"]]
            exit_row["pt"] = 2
            field.dump_jsonl(path, data)
            placements = rows(root.get("reactor"))
            reactor = None
            if placements:
                placement, = placements
                reactor = export_reactor(reactors, dest, mid, placement)
            audit[mid] = dict(exit=door, reactor=reactor, life=rows(root.get("life")),
                              shipObj=enemy_ship(images, root, out) if mid == "200090010" else None)
        music = {}
        with ExitStack() as stack:
            sounds = fixed_source(stack, "Sound", hashes)
            codec = cms.Codec(None, ["Sound"])
            for mid in ["910000000", *ids]:
                root = images[f"Map/Map{mid[0]}/{mid}.img"].parse()
                key = root.get("info").get("bgm").value
                # The ship encounter starts immediately. Boats.js overrides the sailing BGM.
                if mid == "200090010":
                    require(key == "Bgm04/UponTheSky", "unexpected sailing BGM")
                    key = "Bgm04/ArabPirate"
                book, track = key.split("/")
                song, status = cms.resolve_uol(sounds[book + ".img"].parse().get(track))
                require(status == "ok", key)
                data = codec.sound_bytes(song)
                require(codec.sound_ext(data) == "mp3" and len(data) == song.value, key)
                (out / (mid + ".mp3")).write_bytes(data)
                music[mid] = key
        save(out / "source.json", dict(hashes=hashes, maps=audit, music=music))
    finally:
        maps.close()
        reactors.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parser-root", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    cms.load_dependencies(args.parser_root)
    extract(args.out)
