"""Build a private, Avatar FSDB from the selected CMS079 records."""
import hashlib
import json
from pathlib import Path

import build_adventure_fsdb as avatar
import convert_cms as cms
from audit_helios import require

CONFIG = Path(__file__).resolve().parent / "dragon-knight/initial-avatar.json"
FOLDERS = {
    "head": "", "body": "", "hair": "Hair/", "face": "Face/",
    "weapon": "Weapon/", "cap": "Cap/", "cape": "Cape/", "coat": "Coat/", "glove": "Glove/",
    "pants": "Pants/", "shoes": "Shoes/", "eyeAcc": "Accessory/", "earAcc": "Accessory/",
}


def extract_avatar(wz, out, additional_actions=()):
    parts = json.loads(CONFIG.read_text(encoding="utf8"))
    require(parts.keys() == FOLDERS.keys(), "missing or unknown avatar slot")
    manifest = json.loads((wz / "manifest.json").read_text(encoding="utf8"))
    hashes = {}
    for name in ("Base.wz", "Character.wz"):
        entry, = [a for a in manifest["archives"] if a["path"] == name]
        with (wz / name).open("rb") as stream:
            hashes[name] = hashlib.file_digest(stream, "sha256").hexdigest()
        require(hashes[name] == entry["sha256"], f"CMS079 archive mismatch: {name}")

    avatar.SOURCE = out / "look/[FSDB]cms"
    dest = out / "content/[FSDB]adventure"
    store = cms.Store(avatar.SOURCE, roundtrip=False)
    base = cms.open_package(wz, "Base.wz")
    try:
        cms.convert_base(store, base)
    finally:
        base.close()
    order = avatar.DrawOrder(list(avatar.load_json(avatar.SOURCE / "[struct]ZMap/order.json")))
    avatar.write_metadata(dest)
    source = cms.open_package(wz, "Character.wz")
    looks = {}
    try:
        images = dict(source.root.walk_images())
        for kind, folder in FOLDERS.items():
            item = parts[kind]
            require(type(item) is int and 0 < item < 100000000, f"invalid {kind} ID")
            stem = f"{item:08d}"
            path = f"{folder}{stem}.img"
            cms.convert_tree(store, images[path], "Look", stem, ["Look", stem], source="Character.wz/" + path)
            data = avatar.load_json(avatar.SOURCE / "[struct]Look" / (stem + ".json"))
            branch, actual = avatar.KIND[data["info"]["islot"]]
            require(actual == kind, f"{path} is {actual}, expected {kind}")
            looks[kind] = (branch, stem, data)
    finally:
        source.close()
    require(not store.errors and not store.collisions, "avatar conversion incomplete")

    weapon = looks["weapon"][2]["info"]
    require(all(weapon.get(name) in (1, 2) for name in ("stand", "walk")), "unsupported weapon stance")
    movement = {"info", f"stand{weapon['stand']}", f"walk{weapon['walk']}", "jump", "fly", "rope", "ladder", "prone", "sit", "alert"}
    movement.update(additional_actions)
    keys = []
    for kind, (branch, stem, data) in looks.items():
        actions = {"info", "default", "hit"} if kind == "face" else movement
        avatar.convert_one(dest, stem, {k: v for k, v in data.items() if k in actions}, branch, kind, order)
        keys.append(f"avatar.{branch}.{kind}.{stem}")
    avatar.write_order(dest, order, avatar.load_json(avatar.SOURCE / "[struct]SMap/smap.json"))
    (out / "avatar.json").write_text(json.dumps(dict(parts=parts, keys=keys, hashes=hashes)), encoding="utf8")
