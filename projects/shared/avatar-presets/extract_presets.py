"""Read four combat skills and, for builds, the Travel loadout's menu icons."""
import argparse
import hashlib
import json
import os
import sys
from contextlib import ExitStack, redirect_stdout
from pathlib import Path

PRESETS = Path(__file__).resolve().parent
TRAVEL = PRESETS.parents[1] / "world-travel"
WZ = PRESETS.parents[2] / "source-assets/cms079"
if os.environ.get("CMS079_ROOT"):
    # Linked worktrees may only have pointers. Keep the worktree's own pins.
    archives = Path(os.environ["CMS079_ROOT"]).resolve()
    if json.loads((archives / "manifest.json").read_bytes()) != json.loads((WZ / "manifest.json").read_bytes()):
        raise ValueError("CMS079_ROOT does not match the reviewed CMS079 manifest")
    WZ = archives
sys.path.insert(0, str(TRAVEL / "scripts/wz_fsdb"))
import convert_cms as cms
from audit_helios import require


def digest(data):
    return hashlib.sha256(data).hexdigest()


def load(path):
    return json.loads(path.read_text(encoding="utf8"))


def fixed_source(stack, name, hashes):
    filename = name + ".wz"
    expected, = [a for a in load(WZ / "manifest.json")["archives"] if a["path"] == filename]
    with (WZ / filename).open("rb") as source:
        hashes[filename] = hashlib.file_digest(source, "sha256").hexdigest()
    require(hashes[filename] == expected["sha256"], f"CMS079 archive mismatch: {filename}")
    archive = cms.open_package(WZ, filename)
    stack.callback(archive.close)
    return dict(archive.root.walk_images())


def properties(node):
    return {child.name: child.value for child in node.children()}


def export_key_down_bar(stack, out, hashes, name):
    """Bake the 68 integer fills once. Bottom, 1px gauge columns, graduation."""
    from PIL import Image
    node = fixed_source(stack, "UI", hashes)["Basic.img"].parse().get(name)
    bar, gauge, ticks = (cms.decode_scaled_canvas(node.get(layer), cms.decode_canvas).convert("RGBA")
                         for layer in ("bar", "gauge", "graduation"))
    require(bar.size == ticks.size == (72, 12) and gauge.size == (1, 8), name)
    sheet = Image.new("RGBA", (72, 68 * 12))
    for row in range(68):
        bar.alpha_composite(gauge, (row + 2, 2))
        sheet.paste(Image.alpha_composite(bar, ticks), (0, row * 12))
    out.mkdir(parents=True, exist_ok=True)
    sheet.save(out / (name + ".png"))


def record(node, path, images, out):
    require(not cms.is_uol(node), f"unreviewed skill link at {path}")
    children = list(node.children())
    if isinstance(node, cms.WzCanvasProperty):
        image = cms.decode_scaled_canvas(node, cms.decode_canvas).convert("RGBA")
        require(image.size == (node.width, node.height), path)
        images[path] = dict(size=image.size, rgbaSha256=digest(image.tobytes()))
        if out:
            dest = out / (path + ".png")
            dest.parent.mkdir(parents=True, exist_ok=True)
            image.save(dest)
    elif not children:
        return node.value
    return {p.name: record(p, path + "/" + p.name, images, out) for p in children}


def body_frames(body, actions, *, aliases=None):
    # Follow aliases on the body. Emit each dependency once, even when several skills share it.
    result = {}
    pending = sorted(actions)
    while pending:
        action = pending.pop(0)
        if action in result:
            continue
        frames = result[action] = []
        pose = body.get(action)
        # Skin 2003 supplies its own canvases but omits the skill redirects defined on 2000.
        inherited = pose is None and aliases is not None
        if inherited:
            pose = aliases.get(action)
        require(pose is not None, f"missing body action {action}")
        for frame in pose.children():
            if not frame.name.isdecimal():
                continue
            row = {k: v for k, v in properties(frame).items() if k in ("delay", "action", "frame", "move", "face")}
            if isinstance(row.get("move"), tuple):
                # wzpy vectors are tuples. FSDB rows and JSON-loaded looks carry lists, and the
                # writer only keeps lists, so skill displacement such as Soul Blade's hop must
                # be normalized here or it is silently dropped from every preset.
                row["move"] = list(row["move"])
            require(not inherited or "action" in row, f"cannot inherit a body canvas for {action}")
            if "action" in row:
                target = row["action"]
                target_pose = body.get(target)
                require(target_pose is not None and target_pose.get(str(row["frame"])) is not None,
                        f"dangling {action} redirect")
                pending.append(target)
            require(int(frame.name) == len(frames), f"sparse {action}")
            frames.append(row)
        require(frames, f"missing {action}")
    return result


def travel_icons(books, names, out):
    config = load(TRAVEL / "content/skills.json")
    icons = {}
    for key in config["levels"]:
        require(key.isdecimal() and len(key) == 7, "invalid Travel skill id")
        node = books[key[:3] + ".img"].parse().get("skill").get(key).get("icon")
        canvas, status = cms.resolve_uol(node)
        require(status == "ok" and isinstance(canvas, cms.WzCanvasProperty), key)
        image = cms.decode_scaled_canvas(canvas, cms.decode_canvas).convert("RGBA")
        require(image.size == (32, 32), key)
        dest = out / key / "icon.png"
        dest.parent.mkdir(parents=True, exist_ok=True)
        image.save(dest)
        icons[key] = properties(names.get(key))["name"]
    (out / "travel-icons.json").write_text(json.dumps(icons, ensure_ascii=False), encoding="utf8")


def extract(parser, out=None):
    cms.load_dependencies(parser)
    bindings = load(PRESETS / "dragon-knight/skills.json")
    parts = load(PRESETS / "dragon-knight/initial-avatar.json")
    require(set(bindings.values()) == {"1311001", "1311003", "1311006", "1321003"}, "unexpected skill set")
    hashes, skills, images, actions = {}, {}, {}, set()
    with ExitStack() as stack:
        books = fixed_source(stack, "Skill", hashes)
        names = fixed_source(stack, "String", hashes)["Skill.img"].parse()
        sounds = fixed_source(stack, "Sound", hashes)["Skill.img"].parse()
        looks = fixed_source(stack, "Character", hashes)
        if out:
            travel_icons(books, names, out)
        codec = cms.Codec(None, ["Sound"])
        for button, key in bindings.items():
            book = key[:3] + ".img"
            root = books[book].parse().get("skill").get(key)
            data = record(root, key, images, out)
            text = properties(names.get(key))
            require(list(data["level"]) == [str(n) for n in range(1, 31)], key)
            actions.update(data.get("action", {}).values())
            for level in data["level"].values():
                require(text.get(level["hs"]), f"unresolved level text for {key}")
                if "action" in level:
                    actions.add(level["action"])
            audio = sounds.get(key).get("Use")
            source, status = cms.resolve_uol(audio)
            require(status == "ok", status)
            audio_bytes = codec.sound_bytes(source)
            require(codec.sound_ext(audio_bytes) == "mp3" and len(audio_bytes) == source.value, key)
            sound = dict(source=f"Skill.img/{source.parent.name}/{source.name}", durationMs=source.length_ms,
                         bytes=len(audio_bytes), sha256=digest(audio_bytes))
            if cms.is_uol(audio):
                sound["link"] = audio.value
            if out:
                (out / key / "Use.mp3").write_bytes(audio_bytes)
            skills[key] = dict(button=button, source=f"{book}/skill/{key}", text=text, data=data, useSound=sound)
        body = looks[f"{parts['body']:08d}.img"].parse()
        info = properties(looks[f"Weapon/{parts['weapon']:08d}.img"].parse().get("info"))
        weapon = {k: info[k] for k in ("attackSpeed", "afterImage", "attack", "stand", "walk")}
        return dict(archives=hashes, body=parts["body"], weaponId=parts["weapon"], weapon=weapon,
                    actions=sorted(actions), bodyFrames=body_frames(body, actions, aliases=looks["00002000.img"].parse()),
                    skills=skills, images=images)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parser-root", required=True, type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument('--wz-root', type=Path, default=WZ)
    args = parser.parse_args()
    WZ = args.wz_root
    evidence = extract(args.parser_root, args.out)
    if args.out:
        from extract_avatar import extract_avatar
        with redirect_stdout(sys.stderr):
            extract_avatar(WZ, args.out, evidence["bodyFrames"])
    print(json.dumps(evidence, ensure_ascii=False, separators=(",", ":")))
