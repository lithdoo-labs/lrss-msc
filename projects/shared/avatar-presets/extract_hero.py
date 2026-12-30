"""CMS079 Hero, two-handed axe. Export attack data and auxiliary visuals separately."""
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

RANKS = {"1001004": 20, "1001005": 20, "1111002": 30, "1120003": 30,
         "1111004": 30, "1111006": 30, "1100003": 30, "1121002": 30}
NORMAL = ("swingT1", "swingT2", "swingT3", "stabO1", "stabO2")
FINAL = ("swingTF", "stabOF")
TILE = 16


def pack_page(out, images, paths, name, width):
    # The ten levels of each finisher share many small regions. Retain every
    # original RGBA byte, including colour in otherwise transparent pixels.
    tiles, frames = {}, {}
    for path in paths:
        with Image.open(out / (path + ".png")) as frame:
            pieces = frames[path] = []
            for y in range(0, frame.height, TILE):
                for x in range(0, frame.width, TILE):
                    tile = frame.crop((x, y, x + TILE, y + TILE))
                    bounds = tile.getbbox(alpha_only=False)
                    if not bounds:
                        continue
                    tile = tile.crop(bounds)
                    key = (tile.size, tile.tobytes())
                    tiles.setdefault(key, tile)
                    pieces.append((key, x + bounds[0], y + bounds[1]))

    # Stable height ordering keeps adjacent full tiles together on each shelf.
    places = {}
    x = y = row = 0
    for key, tile in sorted(tiles.items(), key=lambda item: -item[1].height):
        if x + tile.width > width:
            x, y, row = 0, y + row, 0
        places[key] = (x, y, tile.width, tile.height)
        x += tile.width
        row = max(row, tile.height)
    require(0 < y + row <= 2048, name)
    atlas = Image.new("RGBA", (width, y + row))
    for key, tile in tiles.items():
        atlas.paste(tile, places[key][:2])
    dest = out / (name + ".png")
    dest.parent.mkdir(parents=True, exist_ok=True)
    atlas.save(dest)

    for path, tiles_used in frames.items():
        pieces = []
        for key, dx, dy in tiles_used:
            sx, sy, w, h = places[key]
            # Draw strips when contiguous in both the atlas and source frame.
            if pieces:
                px, py, pw, ph, tx, ty = pieces[-1]
                if (px + pw, py, ph, tx + pw, ty) == (sx, sy, h, dx, dy):
                    pieces[-1][2] += w
                    continue
            pieces.append([sx, sy, w, h, dx, dy])
        reconstructed = Image.new("RGBA", images[path]["size"])
        for sx, sy, w, h, dx, dy in pieces:
            reconstructed.paste(atlas.crop((sx, sy, sx + w, sy + h)), (dx, dy))
        require(digest(reconstructed.tobytes()) == images[path]["rgbaSha256"], path)
        images[path].update(page=name, pieces=pieces)


def pack_effects(out, images):
    # Coma and Panic each need their own page. Keep the two basic attacks
    # separate so that they never pull in an unrelated finisher texture.
    pages = [[], [], []]
    for path in images:
        owner, branch, *_ = path.split("/")
        if branch in ("finish", "effect", "hit"):
            index = 0 if owner == "1111006" else 2 if owner in ("1001004", "1001005") else 1
            pages[index].append(path)
    for index, paths in enumerate(pages):
        pack_page(out, images, paths, f"hero/atlas/{index}", 512 if index == 2 else 2048)


def extract(out):
    parts = load(PRESETS / "hero.json")
    hashes, skills, images = {}, {}, {}
    with ExitStack() as stack:
        books = fixed_source(stack, "Skill", hashes)
        names = fixed_source(stack, "String", hashes)["Skill.img"].parse()
        sounds = fixed_source(stack, "Sound", hashes)["Skill.img"].parse()
        looks = fixed_source(stack, "Character", hashes)
        weapon = looks[f"Weapon/{parts['weapon']:08d}.img"].parse()
        info = properties(weapon.get("info"))
        require((info["attack"], info["attackSpeed"], info["afterImage"], info["sfx"]) ==
                (5, 7, "axe", "swordS"), "unexpected two-handed axe")
        axe = looks["Afterimage/axe.img"].parse().get("0")
        codec = cms.Codec(None, ["Sound"])
        for key, rank in RANKS.items():
            node = books[key[:-4] + ".img"].parse().get("skill").get(key)
            levels = tree(node.get("level"))
            require(len(levels) == rank, key)
            data = {}
            for branch in node.children():
                if branch.name in ("icon", "effect", "special", "hit", "mob", "state", "finish"):
                    data[branch.name] = record(branch, key + "/" + branch.name, images, out)
            if "state" in data:
                # Static orbit sprites are addressed by index, as for Dawn Warrior.
                data["state"]["0"].setdefault("delay", 300)
            if "finish" in data:
                require(set(data["finish"]) == {str(i) for i in range(1, 11)}, key)
            if key in ("1001004", "1001005"):
                require(41 in tree(node.get("finalAttack").get("1100003")).values(), key)
            if key in ("1001004", "1100003"):
                # The basic attacks also occur in the Paladin preset. Give their
                # weapon-dependent trails distinct keys from the shared mace ones.
                actions = NORMAL if key == "1001004" else FINAL
                data["trail"] = {"axe": {a: record(axe.get(a), key + "/trail/axe/" + a, images, out)
                                         for a in actions}}
            cast = node
            voices = sounds.get(key)
            if key == "1100003":
                # The passive axe supplies the icon, level and actual impact.
                # The active sword equivalent supplies the missing buff cast and cues.
                require(not node.get("action") and not voices, key)
                cast = books["1110.img"].parse().get("skill").get("11101002")
                data["effect"] = record(cast.get("effect"), key + "/effect", images, out)
                voices = sounds.get("11101002")
            cues = {s.name: audio(codec, s, out / key / (s.name + ".mp3"))
                    for s in voices.children()} if voices else {}
            action = cast.get("action")
            skills[key] = dict(data=data, level=levels[str(rank)], rank=rank,
                               action=action.get("0").value if action else None,
                               name=names.get(key).get("name").value,
                               useSound=cues.get("Use"), hitSound=cues.get("Hit"),
                               resistSound=cues.get("Use1"))
        pack_effects(out, images)
        actions = [*NORMAL, *FINAL, "alert2", "alert4"]
        frames = body_frames(looks[f"{parts['body']:08d}.img"].parse(), actions, aliases=looks["00002000.img"].parse())
        for action in (*NORMAL, *FINAL, "alert"):
            for index in range(len(frames[action])):
                require(weapon.get(action).get(str(index)) is not None, action)
        with redirect_stdout(sys.stderr):
            extract_avatar(source.WZ, out, frames, parts)
        return dict(body=parts["body"], weaponId=parts["weapon"], speed=info["attackSpeed"], skills=skills, images=images,
                    actions=actions, bodyFrames=frames)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("parser", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--wz", type=Path, default=source.WZ)
    args = parser.parse_args()
    source.WZ = args.wz
    cms.load_dependencies(args.parser)
    print(json.dumps(extract(args.out), ensure_ascii=False))
