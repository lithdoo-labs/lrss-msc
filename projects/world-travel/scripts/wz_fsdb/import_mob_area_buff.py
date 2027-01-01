"""Extract the original 3000002 slot zero and its 111/1 visuals."""
import hashlib
import json

import convert_cms as cms
from audit_helios import require
from import_mob_content import property_value
from import_mob_successors import export_frames


def export_area_buff(wz_root, out):
    pins = json.loads((wz_root / "manifest.json").read_bytes())["archives"]
    for name in ("Mob.wz", "Skill.wz"):
        with (wz_root / name).open("rb") as f:
            digest = hashlib.file_digest(f, "sha256").hexdigest()
        require(digest == next(r["sha256"] for r in pins if r["path"] == name), name + " digest")
    mob = cms.open_package(wz_root, "Mob.wz")
    try:
        root = dict(mob.root.walk_images())["3000002.img"].parse()
        slot = property_value(root.get("info/skill/0"))
        require(slot == {"skill": 111, "level": 1, "action": 1, "effectAfter": 0}, "3000002 slot zero")
    finally:
        mob.close()
    archive = cms.open_package(wz_root, "Skill.wz")
    try:
        level = dict(archive.root.walk_images())["MobSkill.img"].parse().get("111/level/1")
        branches = ("effect", "mob", "mob0")
        data = {"fields": {c.name: property_value(c) for c in level.children() if c.name not in branches}}
        for name in branches:
            node = level.child(name)
            data[name] = export_frames(out / "mob-area-buff", "111/1", name, node, skill=True)
            data[name + "Meta"] = {c.name: property_value(c) for c in node.children() if not c.name.isdigit()}
        (out / "mob-area-buff.json").write_text(json.dumps(data, separators=(",", ":")), encoding="utf8")
    finally:
        archive.close()
