"""Build the Adventurer crossbow loadout from the pinned CMS079 archives."""
import argparse
import json
import sys
from contextlib import ExitStack, redirect_stdout
from pathlib import Path

from PIL import Image

import extract_presets as source
from extract_avatar import extract_avatar
from extract_mages import audio, tree
from extract_presets import PRESETS, body_frames, cms, digest, fixed_source, load, properties, record, require

ERUPTION, ICE_ARROW, PHOENIX, PIERCE = "3211004", "3211003", "3221005", "3221001"


def phoenix(node, images, out):
    # Only the ten reviewed attack frames may refer to another pose.
    result = {}
    for pose in node.children():
        path = PHOENIX + "/summon/" + pose.name
        if pose.name != "attack1":
            result[pose.name] = record(pose, path, images, out)
            continue
        frames = result[pose.name] = {}
        for row in pose.children():
            index = row.name
            if index.isdecimal() and index != "5":
                target = str(min(int(index), 10 - int(index)))
                require(cms.is_uol(row) and row.value == "../die/" + target, path)
                row, status = cms.resolve_uol(row)
                require(status == "ok" and isinstance(row, cms.WzCanvasProperty), path)
            frames[index] = record(row, path + "/" + index, images, out)
    return result


def strips(frames, vertical):
    # Sort by the fixed dimension. A new strip starts before a large size
    # change, so the decoded padding never exceeds 15% of the source pixels.
    pages = []
    for (size, checksum), paths in sorted(frames.items(), key=lambda item: -item[0][0][not vertical]):
        width, height = size
        require(0 < max(size) <= 1024, paths[0])
        if vertical:
            width, height = height, width
        if (not pages or length + width > 1024 or
                (length + width) * thickness * 100 > (area + width * height) * 115):
            length, thickness, area = 0, height, 0
            row = []
            pages.append(row)
        row.append((paths, checksum, (0, length) if vertical else (length, 0)))
        length += width
        area += width * height
    return pages


def pack_sheets(images, out):
    # Each clip keeps its resource prefix. Repeated pixels (including the
    # Phoenix redirects) share a crop while retaining per-frame metadata.
    clips = {}
    for path, entry in images.items():
        if not path.endswith("/icon"):
            key = tuple(entry["size"]), entry["rgbaSha256"]
            clips.setdefault(path.rsplit("/", 1)[0], {}).setdefault(key, []).append(path)

    def bounds(row):
        return tuple(max(at[i] + images[paths[0]]["size"][i] for paths, _, at in row) for i in (0, 1))

    def cost(pages):
        return len(pages), sum(w*h for w, h in map(bounds, pages))

    for clip, frames in clips.items():
        if len(frames) == 1:
            continue
        pages = min((strips(frames, vertical) for vertical in (False, True)), key=cost)
        for index, row in enumerate(pages):
            name = f"{clip}/sheet{index}"
            page = Image.new("RGBA", bounds(row))
            for paths, _, at in row:
                with Image.open(out / (paths[0] + ".png")) as frame:
                    page.paste(frame, at)
            dest = out / (name + ".png")
            page.save(dest)
            with Image.open(dest) as saved:
                for paths, checksum, (x, y) in row:
                    w, h = images[paths[0]]["size"]
                    require(digest(saved.crop((x, y, x+w, y+h)).tobytes()) == checksum, paths[0])
                    for path in paths:
                        images[path].update(sheet=name, sourceX=x, sourceY=y,
                                            pageWidth=page.width, pageHeight=page.height)


def extract(out, pack=False):
    parts = load(PRESETS / "marksman.json")
    hashes, images, skills = {}, {}, {}
    with ExitStack() as stack:
        source.export_key_down_bar(stack, out, hashes, "KeyDownBar")
        book, strings, sound, char, items = (fixed_source(stack, name, hashes)
                                             for name in ("Skill", "String", "Sound", "Character", "Item"))
        labels = strings["Skill.img"].parse()
        voices = sound["Skill.img"].parse()
        codec = cms.Codec(None, ["Sound"])
        # The cosmetic cover has poses but no combat stats. Keep the equipped crossbow's timing and sound.
        weapon_id = 1462050 if parts["weapon"] == 1702014 else parts["weapon"]
        info = properties(char[f"Weapon/{weapon_id:08d}.img"].parse().get("info"))
        require(info["attack"] == 4 and info["sfx"] == "cBow" and info["afterImage"] == "crossBow",
                "crossbow required")
        after = char["Afterimage/crossBow.img"].parse().get("0")
        area = {pose: {key: after.get(pose).get(key).value for key in ("lt", "rb")}
                for pose in ("swingT1", "stabT1", "proneStab")}
        actions = ["shoot2", *area, "alert2", "dash"]
        frames = body_frames(char[f"{parts['body']:08d}.img"].parse(), actions)
        eye = book["300.img"].parse().get("skill").get("3000002")
        reach = 300 + eye.get("level").get("8").get("range").value
        for key in (ERUPTION, ICE_ARROW, PHOENIX, PIERCE):
            node = book[key[:-4] + ".img"].parse().get("skill").get(key)
            if key == PHOENIX:
                require(node.get("action").get("0").value == "alert2", key)
            else:
                require(node.get("weapon").value == weapon_id // 10000 % 100 == 46, key)
            data = {}
            for branch in ("icon", "effect", "effect0", "ball", "special", "hit", "prepare", "keydown", "tile"):
                if node.get(branch):
                    data[branch] = record(node.get(branch), key + "/" + branch, images, out)
            if key == PHOENIX:
                data["summon"] = phoenix(node.get("summon"), images, out)
                require(voices.get(key).get("Summon").value == "../3211005/Summon" and
                        voices.get(key).get("Use").value == "../3121006/Use", "unexpected Phoenix sound links")
            if key == ICE_ARROW:
                require("ball" not in data, key)
                bolt = items["Consume/0206.img"].parse().get("02061000").get("bullet")
                data["ball"] = record(bolt, key + "/ball", images, out)
            sound_set = {s.name: audio(codec, s, out / key / (s.name + ".mp3"))
                         for s in voices.get(key).children()}
            skills[key] = dict(name=labels.get(key).get("name").value, data=data, rank=30,
                               level=tree(node.get("level").get("30")), useSound=sound_set.pop("Use"),
                               hitSound=sound_set.pop("Hit", None), extraSounds=sound_set)
        weapon = sound["Weapon.img"].parse().get(info["sfx"])
        clips = {k: audio(codec, weapon.get(k), out / (k + ".mp3")) for k in ("Attack", "Attack2")}
        if pack:
            pack_sheets(images, out)
        with redirect_stdout(sys.stderr):
            extract_avatar(source.WZ, out, frames, parts)
        return dict(body=parts["body"], weaponId=parts["weapon"], speed=info["attackSpeed"], area=area,
                    reach=reach, skills=skills, images=images, actions=actions, bodyFrames=frames,
                    weaponSounds=clips, weaponSfx=info["sfx"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("parser", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--wz", type=Path, default=source.WZ)
    parser.add_argument("--pack-sheets", action="store_true")
    args = parser.parse_args()
    source.WZ = args.wz
    cms.load_dependencies(args.parser)
    print(json.dumps(extract(args.out, args.pack_sheets), ensure_ascii=False))
