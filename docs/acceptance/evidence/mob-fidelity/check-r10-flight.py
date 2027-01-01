"""Compare CMS079 directory traversal with WT installed maps and first roaming rolls."""
import json
import subprocess
import sys
from contextlib import ExitStack
from pathlib import Path

from probe import ROOT, cms, digest, fixed_source, load, require, child


def verify_sources():
    refs = ROOT / ".work/references"
    gms, om = refs / "maplestory-v62-decomp", refs / "openms"
    for repo, rev in ((gms, "e7e4ca75337fbb9581127614f7de8b6bfa83e4be"),
                      (om, "07994de02756356e3e025e3aca9e79433898d2c8")):
        require(subprocess.check_output(["git", "-C", repo, "rev-parse", "HEAD"], text=True).strip() == rev,
                repo.name)
    for file, expected in (
        (gms / "src/c/pcom/FUN_50c0ac18.c", ["FUN_50c0b92b(pvVar1)", "FUN_50c0a6bf()"]),
        (gms / "src/c/pcom/FUN_50c0b027.c", ["FUN_50c0b723", "iVar1 + uVar5 * 8"]),
        (gms / "src/c/pcom/FUN_50c0bd32.c", ["uVar1 - 0xc", "FUN_50c0bdbc()"]),
        (gms / "src/lifted/msmain/chunk_00217.c", ["00860746 jne 0x86075a", "0086074b push -1",
          "0086074d lea ecx, [eax + 0x38]", "0086075d mov ecx, dword ptr [eax + 0x3c]", "00860762 push -1"]),
        (gms / "src/c/gmsv62/FUN_007f8875.c", ["iVar4 + 0x38", "iVar4 + 0x3c", "uVar6 % local_8"]),
        (om / "client/tools/physics-data.js", ["Object.entries(tree)", "Object.entries(groups)"]),
        (om / "client/src/combat/offline-mob-flight.js", ["groups.push(group)", "group.segments.push(segment)"]),
    ):
        text = file.read_text(encoding="utf-8")
        require(all(s in text for s in expected), file.name)


def directories():
    parser = ROOT / ".work/tools/wz-python"
    for name, sha in load(ROOT / "projects/world-travel/scripts/source-build/reviewed-pins.json")["parser"]["files"].items():
        require(digest((parser / name).read_bytes()) == sha, name)
    cms.load_dependencies(parser)
    ids = """
    100040105 100040106 103000102 103000103 103000104 105050400 105060000
    221020500 221020600 221021100 221021400 221021500 221022400 221022500 221022600 221022700
    221023200 221023300 221023500 221023600 221040100 221040200 221040300 230010000 230010001
    230010100 230010200 230010300 230020000 230020100 230020200 230020300 230030000 230030100
    230040410 230040000
    """.split()
    with ExitStack() as stack:
        maps = fixed_source(stack, "Map", {})
        return {mid: [(int(layer.name), int(group.name), int(segment.name))
                      for layer in child(maps[f"Map/Map{mid[0]}/{mid}.img"].parse(), "foothold").children()
                      for group in layer.children() for segment in group.children()]
                for mid in ids}


if __name__ == "__main__":
    verify_sources()
    subprocess.run(["node", Path(__file__).with_suffix(".mjs"), Path(sys.argv[1]).resolve()],
                   input=json.dumps(directories()), text=True, cwd=ROOT, check=True)
