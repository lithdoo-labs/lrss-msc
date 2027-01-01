"""Cross-decode the admitted 079 BB attack and birth canvases using pinned OpenMS."""
from contextlib import ExitStack
from pathlib import Path
import base64
import json
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "projects/boss-battle/scripts"))
from extract_skills import WZ, cms, digest, fixed_source, require

OPENMS = ROOT / ".work/references/openms"
PIN = "07994de02756356e3e025e3aca9e79433898d2c8"
NODE = """
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {decodeCanvas} from './client/src/assets/canvas.js';
for (const {key,rgba,data,...info} of JSON.parse(readFileSync(0,'utf8'))) {
  const image=decodeCanvas({...info,data:Buffer.from(data,'base64')});
  if (createHash('sha256').update(image.rgba).digest('hex')!==rgba) throw Error('Pixel mismatch '+key);
}
"""


def inspect(branch, key, source, rows):
    for child in branch.children():
        if not child.name.isdecimal():
            continue
        frame, status = cms.resolve_uol(child)
        require(status == "ok", key)
        path = key + "/" + child.name
        if not isinstance(frame, cms.WzCanvasProperty):
            inspect(frame, path, source, rows)
            continue
        source.seek(frame._png_offset)
        data = source.read(frame._png_length)
        with cms.decode_canvas(frame, region=cms.REGION) as image:
            rgba = digest(image.convert("RGBA").tobytes())
            if frame.width == frame.height == 1:
                require(image.convert("RGBA").getpixel((0, 0)) == (0, 0, 0, 17), path)
        rows.append(dict(key=path, width=frame.width, height=frame.height, format=frame.format,
                         scale=frame.format2, rgba=rgba, data=base64.b64encode(data).decode("ascii")))


def main():
    current = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=OPENMS, text=True).strip()
    require(current == PIN, "Use the pinned OpenMS tree")
    cms.load_dependencies(ROOT / "projects/world-travel/.work/source-build/parser")
    rows, hashes = [], {}
    with ExitStack() as stack:
        mobs = fixed_source(stack, "Mob", hashes)
        source = stack.enter_context((WZ / "Mob.wz").open("rb"))
        for tid in [8800000, 8800001, 8800002, 8800005, 8800006]:
            template = mobs[str(tid) + ".img"].parse()
            for action in (["attack1", "attack2"] if tid < 8800003 else
                           ["attack1"] if tid == 8800005 else ["attack2"]):
                info = template.get(action).get("info")
                for name in (["effect0"] if tid < 8800003 else
                             ["effect"] if tid == 8800005 else ["effect", "effect0"]):
                    inspect(info.get(name), f"{tid}/{action}/info/{name}", source, rows)
        births = fixed_source(stack, "Effect", hashes)["Summon.img"].parse()
        source = stack.enter_context((WZ / "Effect.wz").open("rb"))
        for key in ("1", "5"):
            inspect(births.get(key), "Summon/" + key, source, rows)
    # OpenMS accepts the ordinary zlib payloads directly. The first core uses
    # a different 079 container. Verify its decoded frames against core two.
    direct = [r for r in rows if base64.b64decode(r["data"])[:2] == b"\x78\x9c"]
    require((len(rows), len(direct)) == (143, 113), "unexpected frame coverage")
    by_key = {r["key"]: r["rgba"] for r in direct}
    for row in rows:
        other = row["key"].replace("8800000/", "8800001/")
        require(row["rgba"] == by_key[other], row["key"])
    subprocess.run(["node", "--input-type=module", "-e", NODE], cwd=OPENMS,
                   input=json.dumps(direct).encode("ascii"), check=True)
    print(hashes)
    print(len(rows), "frames matched,", len(direct), "direct,", len(set(by_key.values())), "unique RGBA hashes")
    print("ordered digest", digest("".join(row["rgba"] for row in rows).encode("ascii")))


if __name__ == "__main__":
    main()
