"""CMS079 ship encounter. Keep unencoded frame delays absent and preserve linked frames."""
import argparse
import json
from contextlib import ExitStack
from pathlib import Path

from extract_skills import cms, digest, fixed_source, properties, require
from canvas_scale import decode_scaled_canvas

TEMPLATE = "8150000"
ACTIONS = {"fly": 4, "stand": 4, "attack1": 8, "attack2": 5, "hit1": 1, "die1": 10}


def clip(parent, key, dest, template=TEMPLATE, *, indices=None, prefix=None):
    frames = []
    prefix = prefix or f"mob/{template}/{key}"
    for child in parent.children():
        if not child.name.isdecimal():
            continue
        expected = len(frames) if indices is None else indices[len(frames)]
        require(int(child.name) == expected, f"{template}/{key}/{child.name} expected {expected}")
        node, status = cms.resolve_uol(child)
        require(status == "ok" and isinstance(node, cms.WzCanvasProperty), key)
        path = f"{prefix}/{child.name}"
        target = dest / (path + ".png")
        target.parent.mkdir(parents=True, exist_ok=True)
        with decode_scaled_canvas(node, cms.decode_canvas, region=cms.REGION) as image:
            image.save(target, format="PNG")
            frame = dict(key=path, width=image.width, height=image.height,
                         sha256=digest(target.read_bytes()), rgba=digest(image.convert("RGBA").tobytes()))
        frame.update(properties(node))
        if node.get("rect"):
            frame["rect"] = [properties(row) for row in node.get("rect").children()]
        if cms.is_uol(child):
            frame["link"] = child.value
        frames.append(frame)
    require(frames, key)
    return frames


def extract(parser, out):
    cms.load_dependencies(parser)
    hashes, actions, attacks, audio = {}, {}, {}, {}
    with ExitStack() as stack:
        mob = fixed_source(stack, "Mob", hashes)[TEMPLATE + ".img"].parse()
        sound_images = fixed_source(stack, "Sound", hashes)
        sounds = sound_images["Mob.img"].parse().get(TEMPLATE)
        info = properties(mob.get("info"))
        require(info["boss"] == 1 and info["maxHP"] == 100000 and info["maxMP"] == 500, TEMPLATE)
        require({a.name for a in mob.children()} == set(ACTIONS) | {"info"}, "unexpected actions")
        dest = out / "content/[FSDB]adventure/[resource]Mob"
        for name, count in ACTIONS.items():
            action = mob.get(name)
            frames = clip(action, name, dest)
            require(len(frames) == count and all(f["delay"] > 0 for f in frames), name)
            actions[name] = frames
            spec = action.get("info")
            if spec:
                attack = properties(spec)
                attack["range"] = properties(spec.get("range"))
                for track in ("hit", "ball", "effect"):
                    if spec.get(track):
                        if track == "hit":
                            require(not any(spec.get(track).get(key) for key in ("attach", "attachfacing")),
                                    "ship hit feedback expects an unattached clip")
                        attack[track] = clip(spec.get(track), name + "/" + track, dest)
                attacks[name] = attack
        codec = cms.Codec(None, ["Sound"])
        for child in sounds.children():
            source, status = cms.resolve_uol(child)
            require(status == "ok", child.name)
            data = codec.sound_bytes(source)
            require(codec.sound_ext(data) == "mp3" and len(data) == source.value, child.name)
            require(child.name in ("Attack1", "Attack2", "CharDam1", "CharDam2", "Damage", "Die"), child.name)
            (out / (child.name + ".mp3")).write_bytes(data)
            audio[child.name] = dict(durationMs=source.length_ms, bytes=len(data), sha256=digest(data))
        require(len(audio) == 6, "sound set")
    return dict(templateId=TEMPLATE, archives=hashes, info=info, actions=actions, attacks=attacks, audio=audio)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parser-root", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    print(json.dumps(extract(args.parser_root, args.out), ensure_ascii=False, separators=(",", ":")))
