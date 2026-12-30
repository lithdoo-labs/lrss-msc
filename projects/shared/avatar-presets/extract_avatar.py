"""Build a private, Avatar FSDB from the selected CMS079 records."""
import hashlib
import json
from pathlib import Path

from PIL import Image

import build_adventure_fsdb as avatar
import convert_cms as cms
from audit_helios import require

CONFIG = Path(__file__).resolve().parent / "dragon-knight/initial-avatar.json"
FOLDERS = {
    "head": "", "body": "", "hair": "Hair/", "face": "Face/",
    "weapon": "Weapon/", "cap": "Cap/", "cape": "Cape/", "coat": "Coat/", "glove": "Glove/",
    "longcoat": "Longcoat/", "shield": "Shield/", "ring": "Ring/",
    "pants": "Pants/", "shoes": "Shoes/", "faceAcc": "Accessory/", "eyeAcc": "Accessory/", "earAcc": "Accessory/",
}


SUPPLEMENTS = Path(__file__).resolve().parents[3] / "source-assets/avatar-supplements"
# String.wz identifies these as transparent. The cape uses an anomalous Cp slot.
TRANSPARENT = {("cape", 1102039): "Cp", ("eyeAcc", 1022079): "Ay", ("earAcc", 1032024): "Ae"}


def check_links(value, path):
    if isinstance(value, dict):
        require(not (value.get("uol") or "_inlink" in value or "_outlink" in value or "decodeError" in value),
                f"unresolved avatar reference {path}")
        for name, child in value.items():
            yield from check_links(child, f"{path}/{name}")
        if "resource" in value:
            yield value
        elif "canvasScale" in value:
            raise ValueError(f"missing canvas {path}")


def supplement(store, kind, stem):
    item = json.loads((SUPPLEMENTS / "manifest.json").read_text(encoding="utf8")).get(stem)
    require(item and item["slot"] == kind, f"unregistered missing {kind} {stem}")
    files = item["files"]
    root = SUPPLEMENTS / stem
    require(isinstance(files, dict) and files, f"incomplete supplement {stem}")
    require(root.resolve().parent == SUPPLEMENTS.resolve(), f"invalid supplement directory {stem}")

    def verified(name):
        path = (root / name).resolve()
        require(path.is_relative_to(root.resolve()) and name in files, f"invalid reference {stem}/{name}")
        require(hashlib.sha256(path.read_bytes()).hexdigest() == files[name], f"changed {stem}/{name}")
        return path

    data = json.loads(verified("look.json").read_text(encoding="utf8"))
    refs = {}
    for canvas in check_links(data, stem):
        key = canvas["resource"]
        require(all(cms.valid_segment(p) for p in key.split("/")), f"invalid resource {key}")
        if key not in refs:
            with Image.open(verified(key + ".png")) as src:
                require(src.format == "PNG", key)
                image = src.convert("RGBA")
                name = store.write_png(["Look", stem, *key.split("/")], image,
                                       hashlib.sha256(image.tobytes()).hexdigest())
                refs[key] = (name, image.size)
        canvas["resource"], size = refs[key]
        require(size == (canvas["width"], canvas["height"]), f"invalid image dimensions {key}")
    require(refs and set(files) == {"look.json", *(k + ".png" for k in refs)}, f"unreferenced files in {stem}")
    require({"stand1", "walk1", "jump"} <= data.keys(), f"incomplete actions for {stem}")
    return data


def extract_avatar(wz, out, additional_actions=(), parts=None):
    if parts is None:
        parts = json.loads(CONFIG.read_text(encoding="utf8"))
    require({"head", "body", "hair", "face", "weapon"} <= parts.keys() <= FOLDERS.keys(),
            "missing or unknown avatar slot")
    require(not ("longcoat" in parts and ("pants" in parts or "coat" in parts)), "conflicting clothing")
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
    looks, transparent = {}, {}
    name_tag = None
    try:
        images = dict(source.root.walk_images())
        for kind, item in parts.items():
            folder = FOLDERS[kind]
            require(type(item) is int and 0 < item < 100000000, f"invalid {kind} ID")
            stem = f"{item:08d}"
            path = f"{folder}{stem}.img"
            if path in images:
                cms.convert_tree(store, images[path], "Look", stem, ["Look", stem], source="Character.wz/" + path)
                data = avatar.load_json(avatar.SOURCE / "[struct]Look" / (stem + ".json"))
            else:
                data = supplement(store, kind, stem)
            if kind == "ring":
                # Name-tag rings style a nameplate, not the animated body.
                info = data["info"]
                require(set(data) == {"info"} and info["islot"] == info["vslot"] == "Ri"
                        and type(info.get("nameTag")) is int, f"unsupported ring {stem}")
                name_tag = {"ring": item, "style": info["nameTag"]}
                continue
            if kind == "coat" and item in (1042080, 1042082, 1042125):
                # These CMS079 Coat records claim the pants slot despite having only shirt layers.
                info = data["info"]
                require(info["islot"] == info["vslot"] == "MaPn", f"unexpected coat slots for {stem}")
                data = {**data, "info": {**info, "islot": "Ma", "vslot": "Ma"}}
            if (kind, item) in TRANSPARENT:
                require(set(data) == {"info"} and data["info"]["islot"] == TRANSPARENT[kind, item],
                        f"unexpected transparent item {stem}")
                transparent[kind] = item
                continue
            if kind == "weapon" and item == 1702004:
                # Cash cover. Both mage branches have the same frames and only stance 1.
                require(data["37"] == data["38"], "divergent mage weapon actions")
                require({"stand1", "walk1"} <= data["37"].keys() and
                        not {"stand2", "walk2"} & data["37"].keys(), "ambiguous mage weapon stance")
                data = {"info": {**data["info"], "stand": 1, "walk": 1}, **data["37"]}
            if kind == "weapon" and item in (1702155, 1702014):
                # Cash weapons group their poses by the underlying weapon class.
                group, stance = ("37", 1) if item == 1702155 else ("46", 2)
                poses = data[group]
                require(data["info"]["cash"] == 1 and {f"stand{stance}", f"walk{stance}"} <= poses.keys(),
                        f"unexpected weapon cover {stem}")
                data = {"info": {**data["info"], "stand": stance, "walk": stance}, **poses}
            if kind == "weapon" and item in (1462050, 1702014) and "dash" in additional_actions:
                # Piercing Arrow's dash aliases walk1/0. The crossbow only has walk2.
                require("walk1" not in data and "0" in data["walk2"], "unexpected crossbow stance")
                data = {**data, "walk1": {"0": data["walk2"]["0"]}}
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
        actions = {"info", "default", "hit"} if kind in ("face", "faceAcc") else movement
        selected = {k: v for k, v in data.items() if k in actions}
        if kind == "body" and isinstance(additional_actions, dict):
            # Only import redirects. Every target must be drawn from the selected skin.
            for action, frames in additional_actions.items():
                if action in selected:
                    continue
                require(frames and all(str(f.get("frame")) in selected.get(f.get("action"), {}) for f in frames),
                        f"missing {stem} pose for {action}")
                selected[action] = {str(i): frame for i, frame in enumerate(frames)}
        # Some original items contain dangling links in unrelated actions (e.g. 1082210/heal).
        # Never silently lose a canvas used by a playable pose.
        list(check_links(selected, stem))
        avatar.convert_one(dest, stem, selected, branch, kind, order)
        key = f"avatar.{branch}.{kind}.{stem}"
        require((dest / "[struct]avatar.Part" / (key + ".json")).is_file(), f"no frames for {key}")
        keys.append(key)
    avatar.write_order(dest, order, avatar.load_json(avatar.SOURCE / "[struct]SMap/smap.json"))
    result = dict(parts=parts, keys=keys, hashes=hashes)
    if transparent:
        result["transparent"] = transparent
    if name_tag:
        result["nameTag"] = name_tag
    (out / "avatar.json").write_text(json.dumps(result), encoding="utf8")
    return weapon
