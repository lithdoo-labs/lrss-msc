"""Check local CMS079 metadata, GMS062 controller disassembly and OpenMS constants. No binary execution."""
from collections import Counter
from contextlib import ExitStack
import re
from struct import unpack
from subprocess import check_output

from probe import ROOT, cms, digest, fixed_source, load, require, child, prop, indexed


def check_references():
    sources = ROOT / ".work/references"
    gms = sources / "maplestory-v62-decomp"
    openms = sources / "openms"
    for repo, rev in ((gms, "e7e4ca75337fbb9581127614f7de8b6bfa83e4be"),
                      (openms, "07994de02756356e3e025e3aca9e79433898d2c8")):
        require(check_output(["git", "-C", repo, "rev-parse", "HEAD"], text=True).strip() == rev, repo.name)
    op = {}
    for n in ("102", "104", "172", "173", "176", "1fc", "1fd", "1fe", "23b"):
        text = (gms / f"src/lifted/msmain/chunk_00{n}.c").read_text(encoding="utf-8")
        for addr, instruction in re.findall(r"/\* ([\da-f]{8}) (.*?) \*/", text):
            op[int(addr, 16)] = instruction

    def at(expected, *addresses):
        for a in addresses:
            require(op[a] == expected, f"{a:08x} expected {expected}, got {op[a]}")

    at("push 0x78", 0x40a970)
    at("push 0x47d", 0x40b0b1)
    at("cmp esi, dword ptr [edi + 0xc]", 0x40b115)
    at("cmp esi, dword ptr [edi + 0x10]", 0x40b11a)
    at("je 0x40b127", 0x40b118, 0x40b11d)
    at("call 0x41164c", 0x40b122)
    at("call 0x41385f", 0x41164d)
    at("mov dword ptr [esi + 0x10], eax", 0x413898)
    at("lea ecx, [esi + 0x250]", 0x7f73f2, 0x7f8054, 0x7f81ec, 0x7f8646, 0x7f8689, 0x7f8a98, 0x7f8bf5)
    at("lea edi, [esi + 0x2ac]", 0x7f82e2)
    at("lea edi, [esi + 0x250]", 0x7f878e)
    at("mov ecx, edi", 0x7f82e8, 0x7f830c, 0x7f8794, 0x7f87b2, 0x7f87d6)
    at("call 0x4133f0", 0x7f73f8, 0x7f805a, 0x7f81f2, 0x7f82f0, 0x7f8314, 0x7f864c, 0x7f868f,
       0x7f8796, 0x7f87ba, 0x7f87de, 0x7f8a9e, 0x7f8bfe)
    at("push 3", 0x7f8651, 0x5ce9fa)
    at("push 5", 0x7f879b)
    at("push 0x14", 0x7f865c)
    at("lea eax, [esi + 0x474]", 0x7f865f)
    at("call 0x87a060", 0x7f8666)
    at("call 0x7f8828", 0x7f8672)
    at("call 0x7f1fec", 0x7f87a8)
    at("jmp 0x7f881d", 0x7f8677, 0x7f87ad)
    at("dec dword ptr [esi + 0x478]", 0x7f881d)
    at("push 0x666", 0x5da5d5)
    at("lea edx, [eax + 0x17c]", 0x5da615)
    at("mov dword ptr [ecx + 0x184], eax", 0x5da628)
    at("push dword ptr [eax + 0x184]", 0x5ce8d7)
    at("push 0xa", 0x5ce9e6)
    at("idiv ecx", 0x5ce9ea, 0x5ce9fd)
    at("cmp eax, 0x28", 0x5cea01)
    at("mov ecx, dword ptr [ebx + 0x480]", 0x5c979e)
    at("mov dword ptr [ebx + 0x488], ecx", 0x5c97ad)
    at("mov dword ptr [ebx + 0x48c], eax", 0x5c97b3)
    # These qwords occur as decoded instructions in the lifted data region.
    encodings = {"add byte ptr [eax], al": "0000", "adc al, 0x40": "1440",
                 "xor esi, dword ptr [ebx]": "3333", "sar dword ptr [edi], cl": "d33f",
                 "clc": "f8", "aas": "3f"}
    for use, addr, value in ((0x7f1f28, 0x8ecb30, 5), (0x7f2ef8, 0x8ed700, .3), (0x7f2f2d, 0x8ed708, 1.5)):
        at(f"fmul qword ptr [{addr:#x}]", use)
        blob = b""
        while len(blob) < 8:
            blob += bytes.fromhex(encodings[op[addr + len(blob)]])
        require(unpack("<d", blob)[0] == value, hex(addr))
    print("062 reverse endpoints, stream addresses, target gates, position updates and multipliers 5, .3, 1.5")
    combat = openms / "client/src/combat"
    for filename, needles in (
        ("mob-movement-metadata.js", ("!mob.template.info.noFlip", "info.flySpeed ?? 0", "Math.max(0, 100 + speed)")),
        ("offline-mob-flight.js", ("TARGET_BAND = 10", "speedLimit * 0.3", "velocity < target ? 0.5 : 1",
                                   "flightRandom(goals, 0) % 60)", "flightRandom(goals, 0) % 60000")),
        ("offline-mobs.js", ('mob.actions.regen ? "regen"', "mob.x = mob.spawnX", "function stepMobAggro"))):
        text = (combat / filename).read_text(encoding="utf-8")
        require(all(s in text for s in needles), filename)
    print("OpenMS movement selection, noFlip, two flight ranges, lease and respawn references")


def check_cms(stack):
    parser = ROOT / ".work/tools/wz-python"
    for name, sha in load(ROOT / "projects/world-travel/scripts/source-build/reviewed-pins.json")["parser"]["files"].items():
        require(digest((parser / name).read_bytes()) == sha, name)
    cms.load_dependencies(parser)
    hashes = {}
    mobs = fixed_source(stack, "Mob", hashes)
    maps = fixed_source(stack, "Map", hashes)

    def node(t, name="info"):
        return child(mobs[t + ".img"].parse(), name)

    def delays(t, name):
        return [prop(f, "delay") for f in indexed(node(t, name))]

    for active, passive in (("4230105", "4230122"), ("4130102", "4130104")):
        require(str(prop(node(passive), "link")) == active, passive)
        require(prop(node(active), "firstAttack") == 1 and prop(node(passive), "firstAttack") is None, active)
        require(prop(node(active, "stand"), "zigzag") == 1, active)
        require(delays(active, "regen") == [130] * 5 + [200], active)
    require(prop(node("8140555"), "noFlip") == 1, "noFlip")
    for t in ("4130103", "6300001", "6300002"):
        art = str(prop(node(t), "link") or t)
        require(len(delays(art, "skill1")) == 10 and not indexed(child(node(t), "skill")), t)
    slots = indexed(child(node("6300000"), "skill"))
    require([(prop(k, "skill"), prop(k, "level")) for k in slots] == [(100, 1), (102, 1)], "linked artwork")
    require(delays("4240000", "stand") == [200, 150, 200, 150, 500] + [None] * 8, "stand")
    require(delays("2130103", "move") == [None] * 3, "move")
    require(delays("4230300", "chase") == [90] * 6, "chase")
    require([sum(delays(t, "regen")) for t in ("2230103", "2230104")] == [600, 900], "regen")
    require(delays("3000005", "jump") == [None] and node("3230305", "jump") is None, "jump")
    require(prop(node("8500002"), "flySpeed") is None and prop(node("7130020"), "flySpeed") == 0, "flySpeed")
    require(all(node(t, "fly") is not None for t in ("8500002", "7130020")), "fly")
    field_ids = """
    100040105 100040106 103000102 103000103 103000104 105050400 105060000
    221020500 221020600 221021100 221021400 221021500 221022400 221022500 221022600 221022700
    221023200 221023300 221023500 221023600 221040100 221040200 221040300 230010000 230010001
    230010100 230010200 230010300 230020000 230020100 230020200 230020300 230030000 230030100 230040410
    """.split()
    free_ids = "5300100 2300100 3230308 3230304 3230303 3210206 3230307 4230117 4230200 4230201 3230104 2230109 2230107 4230107".split()
    totals = Counter()
    for map_id in field_ids:
        field = maps["Map/Map" + map_id[0] + "/" + map_id + ".img"].parse()
        info = child(field, "info")
        require(prop(info, "drag") is None, map_id)
        for m in indexed(child(field, "life")):
            if prop(m, "type") != "m" or str(prop(m, "id")) not in free_ids:
                continue
            mode = "water" if prop(info, "swim") else "air"
            x, a, b = (prop(m, k) for k in ("x", "rx0", "rx1"))
            require(a < b and a <= x <= b, map_id)
            totals[mode, x in (a, b)] += 1
    require(totals == {("air", False): 486, ("water", False): 154, ("air", True): 10, ("water", True): 3}, "rx")
    print("079 metadata, 35 fields and 653 spawn points", totals)


if __name__ == "__main__":
    check_references()
    with ExitStack() as stack:
        check_cms(stack)
