"""Check linked retirement, action completion and interaction gates without running any client."""
import re
from contextlib import ExitStack
from subprocess import check_output

from probe import ROOT, child, cms, digest, fixed_source, indexed, load, prop, require


def verify():
    src = ROOT / ".work/references"
    gms, om = src / "maplestory-v62-decomp", src / "openms"
    for repo, rev in ((gms, "e7e4ca75337fbb9581127614f7de8b6bfa83e4be"),
                      (om, "07994de02756356e3e025e3aca9e79433898d2c8")):
        require(check_output(["git", "-C", repo, "rev-parse", "HEAD"], text=True).strip() == rev, repo.name)
    op = {}
    for n in (170, 171, 172, 175):
        raw = (gms / f"src/lifted/msmain/chunk_00{n}.c").read_text(encoding="utf-8")
        op.update(re.findall(r"/\* ([\da-f]{8}) (.*?) \*/", raw))
    for row in """
005c428c cmp edi, -3
005c428f je 0x5c47b7
005c47c0 call 0x4308f4
005c47c9 je 0x5c49c5
005c47e3 lea ecx, [edi + 0x3f0]
005c47eb call 0x55994b
005c47f0 push 1
005c47f2 lea edx, [ebx + 0x3d0]
005c47f9 mov dword ptr [eax], esi
005c4800 mov dword ptr [ebx + 0x3d8], eax
005d636b call 0x42452b
005d6370 movzx edi, al
005d63ee lea edx, [eax + 0x3c4]
005d63f4 mov ecx, edi
005d63fd mov dword ptr [ebx + 0x3cc], eax
005d5f51 add eax, 0x3c4
005d5f5c cmp eax, 1
005d5f64 jg 0x5d5f6d
005d5f66 call 0x5c4eb9
005d5f6d call 0x5c52ed
005c4f4f add ecx, 9
005c534f push 0xc
005c6e6c mov ecx, dword ptr [esi + 0x4c]
005c6e6f lea edx, [ebx + 0x368]
005c7630 lea ecx, [eax - 0x1e]
005c7695 or ecx, 0xffffffff
005c769c cmp dword ptr [ebx + 0x364], 0
005c76a3 jne 0x5c76d0
005c76ae mov dword ptr [ebx + 0x348], eax
005d5fde add eax, 0x340
005d5fe9 cmp eax, -1
005d5fee jg 0x5d6039
005d5ffc mov edi, dword ptr [eax + 0x3fc]
005d6027 call 0x4308f4
005d6032 call 0x5c549f
005d6037 jmp 0x5d6002
005c54b1 lea edx, [esi + 0x3d0]
005c54b7 xor ecx, ecx
005c54c4 mov dword ptr [esi + 0x3d8], eax
005d52fb lea eax, [esi + 0x3d0]
005d530b jne 0x5d5403
005d5b0f lea eax, [esi + 0x3d0]
005d5b1f jne 0x5d5c66
005cb584 lea eax, [ebx + 0x3d0]
005cb594 jne 0x5cbe66
""".strip().splitlines():
        addr, instruction = row.split(" ", 1)
        require(op.get(addr) == instruction, row)
    print("062 linked ID, flag, retirement branches, action tail, release and three eligibility checks")
    require("revive chains" in (om / "docs/server/remaining-work.md").read_text(encoding="utf-8"), "OpenMS scope")
    parser = ROOT / ".work/tools/wz-python"
    for name, sha in load(ROOT / "projects/world-travel/scripts/source-build/reviewed-pins.json")["parser"]["files"].items():
        require(digest((parser / name).read_bytes()) == sha, name)
    cms.load_dependencies(parser)
    with ExitStack() as stack:
        mobs = fixed_source(stack, "Mob", {})
        for tid, duration in (("5100001", 2470), ("6130201", 1005), ("7130102", 600),
                              ("8140555", 1010), ("6400004", 800)):
            parent = mobs[tid + ".img"].parse()
            slots = [str(n.value) for n in indexed(child(child(parent, "info"), "revive"))]
            delays = [prop(n, "delay") for n in indexed(child(parent, "die1"))]
            print(tid, slots, "079 ms", sum(delays), "MSC 20 ms step", (sum(delays)+19)//20*20)
            require(slots and sum(delays) == duration, tid)
            if tid == "6400004":
                require(slots == ["6300004", "6300004"], tid)


if __name__ == "__main__":
    verify()
