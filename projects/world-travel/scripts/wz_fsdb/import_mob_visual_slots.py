"""Export CMS079 bodies and visuals for the eight remaining WT active slots."""
import argparse
import hashlib
import json
from pathlib import Path

import convert_cms as cms
from audit_helios import require
from import_mob_content import property_value
from import_mob_successors import export_frames, numeric


# Include the original second slot when checking a shared action, but export
# only the missing bindings. Earlier slots are not inferred from shared art.
SLOTS = {
    "3000001": [(110, 1), (123, 1)],
    "4230106": [(103, 1)],
    "5100004": [(124, 4)],
    "5120000": [(101, 2)],
    "6300000": [(100, 1), (102, 1)],
    "8150100": [(101, 2), (127, 3)],
    "9410051": [(101, 2), (127, 3)],
}


def export_visual_slots(wz_root, out):
    pins = json.loads((wz_root / "manifest.json").read_bytes())["archives"]
    for name in ("Mob.wz", "Skill.wz"):
        with (wz_root / name).open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        require(digest == next(row["sha256"] for row in pins if row["path"] == name), name + " digest")
    images_out = out / "mob-visual-slots"
    templates, levels = {}, {}
    archive = cms.open_package(wz_root, "Mob.wz")
    try:
        images = dict(archive.root.walk_images())
        for tid, expected in SLOTS.items():
            root = images[tid + ".img"].parse()
            require(root.get("info/link") is None, tid + " artwork link changed")
            slots = property_value(root.get("info/skill"))
            require(slots == {str(i): dict(skill=skill, level=level, action=1, effectAfter=0)
                              for i, (skill, level) in enumerate(expected)}, tid + " skill slots changed")
            body = export_frames(images_out, tid, "skill1", root.child("skill1"))
            for row, part in zip(body, numeric(root.child("skill1")), strict=True):
                frame, _ = cms.resolve_uol(part)
                require(frame.name.isdigit() and root.get("skill1/" + frame.name) is frame, tid + " foreign frame")
                row["resolvedFrame"] = frame.name
            slots = [slots[str(i)] for i in range(2 if tid == "6300000" else 1)]
            templates[tid] = {"body": body, "slots": slots}
    finally:
        archive.close()
    archive = cms.open_package(wz_root, "Skill.wz")
    try:
        root = dict(archive.root.walk_images())["MobSkill.img"].parse()
        wanted = {(s["skill"], s["level"]) for t in templates.values() for s in t["slots"]}
        for skill, level in sorted(wanted):
            key = f"{skill}/{level}"
            node = root.get(f"{skill}/level/{level}")
            branches = ("affected",) if skill == 124 else ("effect", "mob", "mob0") if skill == 110 else ("effect", "mob")
            fields = {c.name: property_value(c) for c in node.children() if c.name not in branches}
            clips = {}
            for name in branches:
                branch = node.child(name)
                meta = {c.name: property_value(c) for c in branch.children() if not c.name.isdigit()}
                frames = export_frames(images_out, key, name, branch, skill=True)
                clips[name] = {"meta": meta, "frames": frames}
            levels[key] = {"fields": fields, "clips": clips}
    finally:
        archive.close()
    data = {"templates": templates, "levels": levels}
    (out / "mob-visual-slots.json").write_text(json.dumps(data, separators=(",", ":")), encoding="utf8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wz-root", type=Path, required=True)
    parser.add_argument("--parser-root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    cms.load_dependencies(args.parser_root.resolve())
    export_visual_slots(args.wz_root, args.out)
