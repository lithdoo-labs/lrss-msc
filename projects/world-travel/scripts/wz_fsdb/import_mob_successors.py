"""Extract the four WT death branches alongside the approved map data."""
import argparse
import hashlib
import json
from pathlib import Path

import convert_cms as cms
from audit_helios import require
from import_mob_content import property_value


TARGETS = {
    "5100001": ["6300001"],
    "6130201": ["6130202"],
    "7130102": ["6300002", "6130102"],
    "8140555": ["7130020"] * 6,
}


def numeric(node):
    parts = [item for item in node.children() if item.name.isdigit()]
    parts.sort(key=lambda item: int(item.name))
    require([p.name for p in parts] == [str(i) for i in range(len(parts))], "successor slot gap")
    return parts


def export_successors(wz_root, out):
    pinned = json.loads((wz_root / "manifest.json").read_bytes())["archives"]
    for name in ("Mob.wz", "Skill.wz"):
        with (wz_root / name).open("rb") as source:
            actual = hashlib.file_digest(source, "sha256").hexdigest()
        require(actual == next(row["sha256"] for row in pinned if row["path"] == name), name + " digest")
    archive = cms.open_package(wz_root, "Mob.wz")
    try:
        images = dict(archive.root.walk_images())
        slots, death_delays, templates, artwork = {}, {}, {}, {}
        for parent, expected in TARGETS.items():
            root = images[parent + ".img"].parse()
            node = root.get("info/revive")
            slots[parent] = [str(slot.value).zfill(7) for slot in numeric(node)]
            require(slots[parent] == expected, parent + " revive slots changed")
            delays = []
            for part in numeric(root.child("die1")):
                frame, status = cms.resolve_uol(part)
                require(status == "ok" and isinstance(frame, cms.WzCanvasProperty), parent + " death frame")
                delay = frame.child("delay")
                require(delay is not None and delay.value > 0, parent + " death duration")
                delays.append(delay.value)
            require(delays, parent + " missing death frames")
            death_delays[parent] = delays
        for tid in sorted({target for row in slots.values() for target in row}):
            info = images[tid + ".img"].parse().get("info")
            props = {item.name: property_value(item) for item in info.children()
                     if item.name in ("speed", "flySpeed", "noFlip", "bodyAttack", "notAttack", "skill", "firstAttack")}
            require(info.child("revive") is None, "unreviewed nested successor")
            link = info.child("link")
            art = str(link.value).zfill(7) if link is not None else tid
            templates[tid] = {"artworkId": art, "info": props}
            if art in artwork:
                continue
            root = images[art + ".img"].parse()
            require(root.get("info/link") is None, "unreviewed nested art link")
            actions = [a.name for a in root.children() if a.name not in ("info", "skill1")]
            require(set(actions) <= {"move", "stand", "fly", "hit1", "die1", "attack1"}, "unexpected action")
            # 6300001/2 link to 6300000 for art only. Its skill1 is not theirs.
            if tid == "6130202":
                require(art == tid and props.get("skill") == {
                    "0": {"skill": 102, "action": 1, "level": 1, "effectAfter": 0}
                }, "unexpected successor skill")
                actions.append("skill1")
            frames = []
            for name in actions:
                frames.extend(export_frames(out / "mob-successors", art, name, root.child(name)))
            raw = artwork[art] = {"rows": frames}
            if "attack1" in actions:
                meta = root.get("attack1/info")
                hit = meta.child("hit")
                raw["attack"] = {
                    "properties": {c.name: property_value(c) for c in meta.children()
                                   if c.name in ("type", "attackAfter", "range", "jumpAttack", "magic")},
                    "meta": {"hit": {c.name: property_value(c) for c in hit.children() if not c.name.isdigit()}},
                    "clips": {"hit": export_frames(out / "mob-successors", art, "attack1/hit", hit)},
                }
    finally:
        archive.close()
    archive = cms.open_package(wz_root, "Skill.wz")
    try:
        level = dict(archive.root.walk_images())["MobSkill.img"].parse().get("102/level/1")
        buff = {"fields": {c.name: property_value(c) for c in level.children()
                           if c.name not in ("mob", "effect")}}
        for branch in ("effect", "mob"):
            node = level.child(branch)
            buff[branch] = export_frames(out / "mob-successors", "102/1", branch, node, skill=True)
            buff[branch + "Meta"] = {c.name: property_value(c) for c in node.children() if not c.name.isdigit()}
        output = {"slots": slots, "deathDelaysMs": death_delays, "templates": templates,
                  "artwork": artwork, "selfBuff": buff}
        (out / "mob-successors.json").write_text(json.dumps(output, separators=(",", ":")), encoding="utf8")
    finally:
        archive.close()


def export_frames(image_root, art, name, node, *, skill=False):
    frames = []
    for part in numeric(node):
        frame, status = cms.resolve_uol(part)
        require(status == "ok" and isinstance(frame, cms.WzCanvasProperty), "unresolved successor frame")
        props = {c.name: property_value(c) for c in frame.children()
                 if c.name in ("origin", "delay", "lt", "rb", "rect", "a0", "a1")}
        key = ("" if skill else "mob/") + f"{art}/{name}/{part.name}"
        target = image_root / (key + ".png")
        target.parent.mkdir(parents=True, exist_ok=True)
        with cms.decode_canvas(frame, region=cms.REGION) as image:
            require(image.size == (frame.width, frame.height), "successor image size")
            image.save(target, format="PNG", compress_level=1)
        frames.append(dict(action=name, frame=part.name, resource=key, properties=props,
                           width=frame.width, height=frame.height,
                           bodyRectStatus="source" if "lt" in props else "source-absent"))
    require(frames, f"missing frames {art}/{name}")
    return frames


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parser-root", type=Path, required=True)
    parser.add_argument("--wz-root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    cms.load_dependencies(args.parser_root.resolve())
    export_successors(args.wz_root, args.out)
