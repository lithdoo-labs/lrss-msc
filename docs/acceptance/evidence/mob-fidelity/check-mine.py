"""Read two Papulatus mine templates and one field. No installation or asset writes."""
import json
import os
import subprocess
from contextlib import ExitStack
from io import BytesIO
from pathlib import Path

from probe import ROOT, HERE, cms, digest, fixed_source, indexed, load, prop, require


def clip(root, action):
    frames = []
    for i, frame in enumerate(indexed(root.child(action))):
        require(isinstance(frame, cms.WzCanvasProperty), action)
        with cms.decode_canvas(frame, region=cms.REGION) as image:
            png = BytesIO()
            image.save(png, format="PNG", compress_level=1)
            rgba = digest(image.convert("RGBA").tobytes())
        resource = dict(namespace="resource.Mob", key=f"mob/8500004/{action}/{i}",
                        contentVersion="sha256:" + digest(png.getvalue()))
        frames.append(dict(resource=resource, width=frame.width, height=frame.height,
                           origin=prop(frame, "origin"), durationMs=prop(frame, "delay")))
        if action == "jump":
            reference = load(ROOT / "projects/boss-battle/research/bosses/papulatus/skills.json")
            source = reference["summons"]["8500004"]["mob"]["jump"]["0"]
            require(rgba == source["canvas"]["rgba"], "unexpected jump frame")
    return dict(sourceFacing="left", frames=frames,
                playback=dict(mode="freeze-first" if any(f["durationMs"] is None for f in frames) else "loop"))


def main():
    parser = Path(os.environ.get("WZ_PYTHON_CHECKOUT", ROOT / ".work/tools/wz-python")).resolve()
    pins = load(ROOT / "projects/world-travel/scripts/source-build/reviewed-pins.json")["parser"]
    for filename, expected in pins["files"].items():
        require(digest((parser / filename).read_bytes()) == expected, filename)
    cms.load_dependencies(parser)
    with ExitStack() as stack:
        hashes = {}
        mobs = fixed_source(stack, "Mob", hashes)
        maps = fixed_source(stack, "Map", hashes)
        big = mobs["8500004.img"].parse()
        small = mobs["8500003.img"].parse()
        require(small.child("jump") is None and small.child("move") is None, "unexpected small mine movement")
        require(all(m.get("info/link") is None for m in (big, small)), "unreviewed mine artwork")
        actions = {action: clip(big, action) for action in ("move", "jump")}
        jump = big.get("jump/0")
        require(jump.child("delay") is None and jump.child("rect") is None, "unexpected jump metadata")
        body = {k: prop(jump, k) for k in ("lt", "rb", "head")}
        physics = maps["Physics.img"].parse()
        params = {k: prop(physics, k) for k in ("walkSpeed", "jumpSpeed", "gravityAcc", "fallSpeed")}
        field = maps["Map/Map2/220080001.img"].parse()
        bounds = {k.lower(): prop(field.child("info"), "VR" + k) for k in ("Left", "Top", "Right", "Bottom")}
        segments = []
        for layer in field.child("foothold").children():
            for platform in layer.children():
                for s in platform.children():
                    values = {k: prop(s, k) for k in ("x1", "y1", "x2", "y2", "prev", "next")}
                    segments.append(dict(layer=int(layer.name), platform=int(platform.name), id=int(s.name), **values))
    print(hashes, flush=True)
    data = dict(actions=actions, body=body, params=params, bounds=bounds, segments=segments)
    subprocess.run(["node", str(HERE / "check-mine.mjs")], input=json.dumps(data), text=True, check=True)


if __name__ == "__main__":
    main()
