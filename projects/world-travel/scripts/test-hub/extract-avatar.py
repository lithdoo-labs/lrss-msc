"""Build the Travel player's private appearance tables from the pinned WZ archives."""
import json
import sys
from contextlib import ExitStack
from hashlib import file_digest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/wz_fsdb"))
import build_adventure_fsdb as avatar
import convert_cms as cms

FOLDERS = {
    "head": "", "body": "", "hair": "Hair/", "face": "Face/",
    "weapon": "Weapon/", "cap": "Cap/", "cape": "Cape/", "glove": "Glove/",
    "longcoat": "Longcoat/", "shoes": "Shoes/", "faceAcc": "Accessory/", "eyeAcc": "Accessory/",
}
ACTIONS = {"info", "stand1", "walk1", "jump", "fly", "rope", "ladder", "prone", "sit", "alert",
           "dragonstrike", "swingP2", "swingOF", "swingT2", "swingTF",
           "somersault", "straight", "swingPF", "stabT2", "stabO1",
           "backspin", "doubleupper", "dash", "screw", "eburster", "eorb", "wave",
           "shoot2", "stabO2", "swingO2", "swingO3"}


def extract(parser, wz, out):
    cms.load_dependencies(parser)
    parts = json.loads((ROOT / "content/initial-avatar.json").read_text(encoding="utf8"))
    if parts.keys() != FOLDERS.keys():
        raise ValueError("Unexpected World Travel avatar slots")
    manifest = json.loads((wz / "manifest.json").read_text(encoding="utf8"))
    hashes = {a["path"]: a["sha256"] for a in manifest["archives"]}
    avatar.SOURCE = out / "look/[FSDB]cms"
    dest = out / "content/[FSDB]adventure"
    store = cms.Store(avatar.SOURCE, roundtrip=False)
    keys, transparent = [], {}
    with ExitStack() as stack:
        def archive(name):
            with (wz / name).open("rb") as stream:
                if file_digest(stream, "sha256").hexdigest() != hashes[name]:
                    raise ValueError("Unexpected archive " + name)
            package = cms.open_package(wz, name)
            stack.callback(package.close)
            return package

        cms.convert_base(store, archive("Base.wz"))
        order = avatar.DrawOrder(list(avatar.load_json(avatar.SOURCE / "[struct]ZMap/order.json")))
        avatar.write_metadata(dest)
        images = dict(archive("Character.wz").root.walk_images())
        for slot, folder in FOLDERS.items():
            item = parts[slot]
            if type(item) is not int or not 0 < item < 100000000:
                raise ValueError(f"Invalid {slot} ID")
            stem = f"{item:08d}"
            path = f"{folder}{stem}.img"
            if path not in images:
                raise ValueError(f"Missing {slot} in Character.wz: {path}")
            cms.convert_tree(store, images[path], "Look", stem, ["Look", stem], source="Character.wz/" + path)
            data = avatar.load_json(avatar.SOURCE / "[struct]Look" / (stem + ".json"))
            branch, kind = avatar.KIND[data["info"]["islot"]]
            if kind != slot:
                raise ValueError(f"{path} is {kind}, expected {slot}")
            if slot == "weapon" and item == 1702190:
                # Transparent knuckle. CMS079 has an empty category 48 and no visible frames.
                if list(images[path].parse().get("48").children()):
                    raise ValueError("Unexpected visible frames for transparent knuckle")
                transparent[slot] = item
                continue
            actions = {"info", "default", "hit"} if slot in ("face", "faceAcc") else ACTIONS
            avatar.convert_one(dest, stem, {k: v for k, v in data.items() if k in actions}, branch, kind, order)
            keys.append(f"avatar.{branch}.{kind}.{stem}")
    if store.errors or store.collisions:
        raise ValueError(f"Avatar conversion failed: {store.errors[:2]}, {store.collisions[:2]}")
    avatar.write_order(dest, order, avatar.load_json(avatar.SOURCE / "[struct]SMap/smap.json"))
    (out / "avatar.json").write_text(json.dumps(dict(parts=parts, keys=keys,
        transparent=transparent)), encoding="utf8")


if __name__ == "__main__":
    extract(*map(Path, sys.argv[1:]))
