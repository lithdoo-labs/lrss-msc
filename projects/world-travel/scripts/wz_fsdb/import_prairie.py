"""M10.2 source export. Keep combat and initial reactor art separate from M8/M9."""
import hashlib
import json
from pathlib import Path

import convert_cms as cms
import import_mob_content as mob
from audit_helios import require, rows
from canvas_scale import decode_scaled_canvas


def canvas(node, dest, namespace, key):
    resolved, status = cms.resolve_uol(node)
    require(status == "ok" and isinstance(resolved, cms.WzCanvasProperty), key)
    target = dest / ("[resource]" + namespace) / (key + ".png")
    target.parent.mkdir(parents=True, exist_ok=True)
    with decode_scaled_canvas(resolved, cms.decode_canvas, region=cms.REGION) as image:
        image.save(target, format="PNG", compress_level=1)
        return dict(resource=key, frame=node.name, width=image.width, height=image.height,
                    properties={p.name: mob.property_value(p) for p in resolved.children()})


def attacks(root, tid, dest):
    info = root.get("attack1/info")
    if not info:
        return None
    clips, props, meta = {}, {}, {}
    for child in info.children():
        kind = child.name
        if kind not in ("hit", "effect", "ball"):
            props[kind] = mob.property_value(child)
            continue
        clips[kind] = []
        meta[kind] = {}
        for frame in child.children():
            if not frame.name.isdecimal():
                meta[kind][frame.name] = mob.property_value(frame)
                continue
            if tid == "4240000" and kind == "effect":
                # Three authored particle variants, each with four frames.
                require(len(frame.children()) == 4, "commander effect")
                for part in frame.children():
                    index = 4 * int(frame.name) + int(part.name)
                    row = canvas(part, dest, "Mob", f"mob/{tid}/attack1/effect/{index}")
                    clips[kind].append({**row, "frame": str(index), "variant": frame.name})
                continue
            resolved, status = cms.resolve_uol(frame)
            require(status == "ok", kind)
            key = f"mob/{tid}/attack1/{kind}/{resolved.name}"
            clips[kind].append(canvas(frame, dest, "Mob", key))
    require(props["type"] in (0, 2), tid)
    return dict(properties=props, clips=clips, meta=meta)


def export_body(root, tid, dest, info, names):
    artwork = str(info.get("link", tid))
    actions = [n.name for n in root.children() if n.name != "info"]
    frames = []
    for action in actions:
        for f in root.get(action).children():
            if not f.name.isdecimal():
                continue
            row = canvas(f, dest, "Mob", f"mob/{artwork}/{action}/{f.name}")
            p = row["properties"]
            if tid in ("0210100", "1210103") and isinstance(p.get("delay"), str):
                require(p["delay"].isdecimal(), row["resource"])
                p["delay"] = int(p["delay"])
            rect = "lt" in p and "rb" in p
            require(rect or action in ("die1", "regen"), row["resource"])
            frames.append(dict(action=action, **row, bodyRectStatus="source" if rect else "source-absent"))
    mob.write_rows(dest / "[group]mob.ActionFrame" / f"mob.{tid}.jsonl", frames)
    mob.write_json(dest / "[struct]mob.Mob" / f"mob.{tid}.json",
                   dict(mobId=tid, name=names.get(str(int(tid)) + "/name").value,
                        artworkId=str(info.get("link", tid)),
                        linkChain=[tid, str(info["link"])] if "link" in info else [tid],
                        info=info, actions=actions, missingGameplayBodyRects=0,
                        gameplayBodyRectStatus="source-complete"))
    return actions


def export_prairie(directory, dest, ids, names, maps, extra):
    require(ids == {"4130103", "4230109", "4230110", "4230116", "4230117", "4230118",
                    "4230119", "4230120", "4230121", "4240000", "5120100"}, "prairie template set")
    manifest = json.loads((directory / "manifest.json").read_bytes())["archives"]
    for entry in manifest:
        if entry["path"] in ("Mob.wz", "Skill.wz", "Effect.wz", "Reactor.wz"):
            with (directory / entry["path"]).open("rb") as stream:
                require(hashlib.file_digest(stream, "sha256").hexdigest() == entry["sha256"], entry["path"])
    archive = cms.open_package(directory, "Mob.wz")
    data = dict(attacks={}, reactors={})
    try:
        images = dict(archive.root.walk_images())
        # M9 already exported both tower residents, keep those exact bytes.
        for tid in sorted(ids - {"4230109", "4230110"}):
            root = images[tid + ".img"].parse()
            info = mob.property_value(root.get("info"))
            require("link" not in info and ("skill" in info) == (tid == "4240000"), tid)
            actions = export_body(root, tid, dest, info, names)
            if "attack1" in actions:
                data["attacks"][tid] = attacks(root, tid, dest)
    finally:
        archive.close()

    archive = cms.open_package(directory, "Skill.wz")
    try:
        data["summon"] = mob.property_value(dict(archive.root.walk_images())["MobSkill.img"].parse().get("200/level/27"))
        require(data["summon"] == {"interval": 30, "hp": 75, "limit": 3, "summonEffect": 6, "0": 4230116}, "200/27")
    finally:
        archive.close()
    archive = cms.open_package(directory, "Effect.wz")
    try:
        effect = dict(archive.root.walk_images())["Summon.img"].parse().get("6")
        data["birth"] = [canvas(f, dest, "MobSkill", "reference/Summon/6/" + f.name)
                         for f in effect.children() if f.name.isdecimal()]
        require([r["properties"]["delay"] for r in data["birth"]] == [100]*8, "summon visual")
    finally:
        archive.close()

    archive = cms.open_package(directory, "Reactor.wz")
    try:
        images = dict(archive.root.walk_images())
        for mid in extra:
            items = rows(maps[f"Map/Map2/{mid}.img"].parse().get("reactor"))
            if not items:
                continue
            tid = items[0]["id"]
            require(all(p["id"] == tid for p in items), mid)
            link = images[tid + ".img"].parse().get("info/link")
            art = str(link.value) if link else tid
            key = f"reactor.{art}.0.0"
            row = canvas(images[art + ".img"].parse().get("0/0"), dest, "Map", key)
            frame = dict(key=key, origin=row["properties"]["origin"], width=row["width"], height=row["height"],
                         sha256=mob.digest(dest / "[resource]Map" / (key + ".png")))
            data["reactors"][str(mid)] = dict(formatVersion=1, templateId=tid, frames=[frame],
                states=[dict(frame=0, transitions=[])],
                placements=[dict(mapId=str(mid), index=i, **p) for i, p in enumerate(items)])
    finally:
        archive.close()
    mob.write_json(dest.parents[1] / "prairie.json", data)
