"""Read-only audit of Ice Shot's second effect0 canvas against the pinned v62 sources."""
import argparse
import csv
from pathlib import Path
import subprocess

HERE = Path(__file__).resolve().parent
REF = "e7e4ca75337fbb9581127614f7de8b6bfa83e4be"
SITES = {
    "msmain/chunk_0010b.c": {
        3892: "0042ea8d push 0x78",
        3896: "0042ea95 push 0x474",
        3936: "0042eb16 push 0x3b6",
        3974: "0042eb8b push 0x3b7",
        4012: "0042ec00 push 0x3b8",
        4054: "0042ec79 push 0x3b9",
        4138: "0042ed67 call 0x4250ac",
    },
    "msmain/chunk_00109.c": {
        1663: "0042510b call dword ptr [eax + 0x104]",
    },
    "gr2d/chunk_14102.c": {
        4640: "5040ad3e mov dword ptr [edx + 0x10], eax",
        4646: "5040ad4e mov dword ptr [edx + 0x14], eax",
        4654: "5040ad65 mov dword ptr [edx + 0x18], eax",
        4662: "5040ad7c mov dword ptr [ecx + 0x1c], eax",
        5571: "5040b6fe call dword ptr [ecx + 0x64]",
        5605: "5040b74d je 0x5040ba14",
        5632: "5040b790 call 0x5040b6cf",
        5672: "5040b803 je 0x5040b8a3",
        5732: "5040b8a3 cmp dword ptr [ebx + 0x48], esi",
        5736: "5040b8ad sub eax, dword ptr [ebp - 0x2c]",
        5739: "5040b8b3 sub ecx, edi",
        5744: "5040b8bc idiv ecx",
        5754: "5040b8e1 lea ebx, [edi - 0x64]",
        5758: "5040b8eb mov edi, 0xc8",
        5760: "5040b8f2 idiv ecx",
        5768: "5040b905 idiv edi",
        5791: "5040b92e call dword ptr [ebx + 0x90]",
        5827: "5040b99c imul eax, dword ptr [ebp + 8]",
        5828: "5040b9a0 push 0x64",
        5842: "5040b9be idiv esi",
        5858: "5040b9d5 call dword ptr [edx + 0x90]",
        6076: "5040bc6c imul eax, dword ptr [ebp - 0x14]",
        6079: "5040bc77 div ecx",
        6103: "5040bcbf mov dword ptr [ecx + 0x18], eax",
        6105: "5040bcc5 mov dword ptr [ecx + 0x1c], eax",
        6107: "5040bccb mov dword ptr [ecx + 0x20], eax",
        6109: "5040bcd1 mov dword ptr [ecx + 0x24], eax",
    },
    "gr2d/chunk_14103.c": {
        2728: "5040d824 sub eax, dword ptr [ebp - 0x20]",
        2731: "5040d82c jg 0x5040dcfc",
        2909: "5040da33 cmp dword ptr [eax + 0x18], -1",
        2949: "5040daaf mov eax, dword ptr [ebx + 0x34]",
        2950: "5040dab2 mov ecx, dword ptr [ecx + 0x18]",
        2968: "5040dad7 call dword ptr [edx + 0x90]",
        2994: "5040db28 cmp dword ptr [eax + 0x1c], -1",
        3010: "5040db5f mov eax, dword ptr [eax + 0x10]",
        3024: "5040db90 mov eax, dword ptr [ebx + 0x34]",
        3025: "5040db93 mov ecx, dword ptr [ecx + 0x1c]",
        3043: "5040dbb8 call dword ptr [edx + 0x90]",
        3098: "5040dc62 push dword ptr [esi + 0x20]",
        3101: "5040dc6b call 0x5040b72b",
        3113: "5040dc91 mov eax, dword ptr [esi + 0x10]",
        3120: "5040dca9 push dword ptr [esi + 0x24]",
        3123: "5040dcb2 call 0x5040b72b",
        3163: "5040dd3a mov eax, dword ptr [ebx + 0x34]",
        3168: "5040dd44 call dword ptr [ecx + 0x20]",
        3171: "5040dd50 mov eax, 0xff",
        3345: "5040df20 cmp dword ptr [ebx + 0x48], esi",
        3352: "5040df39 imul esi, dword ptr [ebp - 0x48]",
        3357: "5040df47 idiv ecx",
        3359: "5040df4f add eax, eax",
        3365: "5040df68 neg eax",
        3397: "5040dfdb call 0x5040d2cd",
    },
    "shape2d/chunk_14501.c": {
        7040: "51408034 call 0x5140806d",
    },
    "shape2d/chunk_14502.c": {
        534: "51408081 mov dword ptr [eax], 0x5140d8fc",
        606: "51408125 imul eax, dword ptr [ebp + 8]",
        610: "5140812e idiv edi",
        611: "51408130 add eax, dword ptr [esi]",
        614: "51408137 imul eax, dword ptr [ebp + 8]",
        616: "5140813c idiv edi",
        793: "514082de sub eax, dword ptr [ebp + 8]",
        796: "514082e5 sub eax, dword ptr [ebp - 4]",
        802: "514082f1 call 0x51407fe1",
    },
}

# Clip-local ms -> original left, mirrored left, top, width, height, alpha.
# 400 is the terminal parameter set, never an extra visible frame.
EXPECTED = {
    200: (-41, -34, -75, 75, 81, 212),
    201: (-41, -34, -75, 75, 81, 212),
    220: (-44, -39, -79, 82, 89, 198),
    250: (-50, -45, -85, 93, 101, 175),
    300: (-59, -53, -95, 112, 121, 138),
    350: (-68, -63, -105, 131, 141, 101),
    380: (-74, -68, -111, 142, 153, 79),
    399: (-77, -71, -114, 149, 161, 65),
    400: (-78, -71, -115, 150, 162, 64),
}


def check_reference(root):
    repo = root / ".work/references/maplestory-v62-decomp"

    def git(*args):
        return subprocess.check_output(["git", "--no-optional-locks", "-C", str(repo), *args],
                                       text=True, encoding="utf8").strip()

    if git("rev-parse", "HEAD") != REF or git("status", "--porcelain"):
        raise SystemExit(f"Need clean {REF} in {repo}")
    for name, sites in SITES.items():
        lines = (repo / "src/lifted" / name).read_text(encoding="utf8").splitlines()
        for line, op in sites.items():
            if line > len(lines) or f"/* {op} */" not in lines[line - 1]:
                raise SystemExit(f"{name}:{line} expected {op}")


def trunc_div(value, divisor):
    # Signed IDIV truncates toward zero, including negative position and alpha deltas.
    return value // divisor if value >= 0 else -((-value) // divisor)


def sample(frame, time):
    w, h, ox, oy, z0, z1, a0, a1, start, duration = (
        int(frame[key]) for key in "width height originX originY z0 z1 a0 a1 startMs delayMs".split())

    def endpoints(z):
        x = -ox - trunc_div((z - 100) * w, 200)
        y = -oy - trunc_div((z - 100) * h, 200)
        mirror = x + trunc_div((2 * ox - w) * (100 - z), 100)
        return x, mirror, y, trunc_div(w * z, 100), trunc_div(h * z, 100)

    def mix(a, b):
        return a + trunc_div((b - a) * (time - start), duration)

    left, mirror, top, width, height = map(mix, endpoints(z0), endpoints(z1))
    right = mirror + 2 * trunc_div(ox * width, w)
    return left, right - width, top, width, height, mix(a0, a1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-root", type=Path, default=HERE.parents[3])
    check_reference(parser.parse_args().source_root)
    with (HERE / "frames.csv").open(encoding="utf8", newline="") as file:
        frames = [row for row in csv.DictReader(file) if row["path"] == "3211003/effect0"]
    times = [(r["frame"], r["startMs"], r["delayMs"]) for r in frames]
    if times != [("0", "0", "200"), ("1", "200", "200")] or frames[0]["a0"] != "0":
        raise SystemExit(f"Unexpected Ice Shot timeline {times}")
    print("ms    left   mirroredLeft   top   width   height   alpha")
    for time, expected in EXPECTED.items():
        actual = sample(frames[1], time)
        if actual != expected:
            raise SystemExit(f"At {time} ms got {actual}, expected {expected}")
        print(f"{time:3}  " + " ".join(f"{v:7}" for v in actual) + (" endpoint" if time == 400 else ""))
    print(f"OK Gr2D + Shape2D / {sum(map(len, SITES.values()))} sites / {len(EXPECTED)} samples")


if __name__ == "__main__":
    main()
