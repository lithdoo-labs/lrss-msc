"""Extract the pinned v62 crossbow instruction sites. Never writes into the reference tree."""
import argparse
from bisect import bisect_left
import csv
import io
from pathlib import Path
import re
import subprocess

REF = "e7e4ca75337fbb9581127614f7de8b6bfa83e4be"
HERE = Path(__file__).resolve().parent
SITES = {
    "dispatch": "7b96c6 7b96cc 7b96ce 7b96d4 7b973d 7b973f 7b974a 7b9751 7b975c 7b975d 7b9793 7b9798 "
                "7b9b37 7b9b40 7b9ba6 7b9baf 7b9bcc 7b9bd5 7ba0a7 7ba0ac 7ba0ae 7ba0b3 7ba0ce 7ba0d6 7ba0db 7ba0dd 7ba0eb 7ba0f5",
    "support": "7a9595 7a9599 7a959b 7a95a1 7a95a8 7a95ac 7a95b3 7a95ff 7a9606 7a960e 7a9615 7a961e",
    "close": "7a723e 7a7245 7a7a7e 7a7a83 7a7a8d 7a7a90 7a7a93 7a7a95 7a7a98 7a7a9b 7a7a9d 7a7a9f 7a7aa1 "
             "7a7aa3 7a7aa5 7a7aa8 7a7ab7 7a7abd",
    "reach": "7a98d7 7a98dc 7a98e1 7a98e7 7a98ec 7a9958 7a995b 7a995d 7a9960 "
             "7a99d0 7a99db 7a99de 7a99e5 7a99ee 7a99f9 7a99ff 7a9a06 7a9a0d 7a9a13 7a9a1e 7a9a24 "
             "7a9a2b 7a9a38 7a9a3b 7a9a5e 7a9a6e 7a9a71 7a9a80 7a9a8c 7a9a8f 7a9a92 7a9a9c",
    "mob-count": "7a9770 7a9773 7a9779 7a977c 7a977f 7a9784 7a978a 7a9790 7a9797 7a9857 "
                 "7a9eb8 7a9ebb 7a9ec2 7a9ec9 7a9ece",
    "body": "406708 406719 40671d 79d0da 79d0e4 79d0e9 79d103 79d118 7aa078 7aa07f 7aa084 7aa087 "
            "7aa088 7aa08b 7aa096 7aa0cc 7aa0d5 7aa0dd",
    "eruption": "7a9b38 7a9b3e 7a9b40 7a9b46 7a9b72 7a9b77 7a9b84 7a9ba8 7a9bb6 7a9bc4 7a9bda 7a9bea "
                "7a9c6b 7a9c71 7a9c77 7a9c7d 7aa208 7aa20e 7aa214 7aa21a 7aa586 7aa58b 7aa58d 7aa592 "
                "7aa5f9 7aa5fc 7aa601",
    "eruption-fx": "7aa624 7aa629 7aa62f 7aa630 7aa636 7aa63b 7aa641 7aa642 7aa648 7aa64d 7aa659 7aa65f "
                   "7aa667 7aa66c 7aa66f 7aa672 7aa674 7aa679 7aa67e 7aa680 7aa684 7aa687 7aa68a 7aa68c "
                   "7aa68f 7aa695 7aa698 7aa6b4 7aa6c8 7aa6e1 7aa6e4 7aa6e5 7aa769 7aa76e 7aa771 7aa7a1",
    "ice": "7a9cf6 7a9d08 7a9d1c 7a9d38 7a9d4c 7a9d70 7a9d77 7a9d7d 7a9da6 7a9db1 7a9dc3 7a9dcd 7a9dfa "
           "7a9dff 7a9e36 7a9e3c 7a9e48 7a9e4d 7a9e5c 7a9e63 7a9e69 7a9e6d 7a9e73 7a9e80 7a9e86 "
           "7a9e87 7a9e88 7a9e93 7a9e98 7a9e9f 5d588a 5d58a6 5d58b7 5d58e4",
    "ice-fx": "7aa4ca 7aa4d1 7aa52c 7aa560 7aa563 7aa568 7aa571 7aa574 7aa577 7aa579 7aa57f 7aa581 7aa584 "
              "7aa604 7aa60c 7aa615 7aa7b2 7aa7b6 7aa7bc 7aa7c7 7aa7d8 7aa7de 7aa7e2 7aa7e8 7aa7ef "
              "7aa848 7aa84b 7aa84f 7aa86f 7aa883 7aa8a1 7aa8a8",
    "charge": "4c66af 4c66b4 4c66ce 7bb2d2 7bb2e0 7bb2f0 7bb3ab 7bb3b1 7bb3c7 7bb3d6 7bb3e2 7bb3e8 7bb3fb "
              "7bb4d2 7a3f65 7a3f6b 7a3f77 7a3f7f 7a3f87 7a3f8f 7a3f97 7a3f9d 7a3fa2 7a3fa4 "
              "7b0b62 7b0b67 7b0b6d 7b0b70 7b0b75 7b0b77 7b0b7a 7b0b86 7b0b8b 7b0b8f 7b0b91 7b0cae "
              "7b0cb3 7b0d02 7b0d04 7b0d0b 7b0d13 7b0d1b 7b0d22 7b0d25 7b0d2b 7b0d34",
    "pierce": "7a9acd 7a9ad3 7a9adc 7a9ae2 7a9ae8 7a9b14 7a9b1a 7a9c17 7a9c21 7a9c26 7a9c30 7a9c41 7a9c83 "
              "7a9c89 7aa8b3 7aa8b6 7aa8c2 7aa8c6 7a938d 7a93a1 7a93a9 7a93ab 7a93af 7a93b1 7a93c1 "
              "7aa914 7aa954 7aac5a 7aac60 7aac7a 66e22d 66e234 66e236 66e23d 66e255 66e259 66e25e 66e260 "
              "66e269 66e26c 66e272 64cf79 64cf80 64cf85 64cf95 64cfa1",
    "flight": "7aa131 7aa13c 7aa142 7aa152 7aa155 7aa157 7aa250 7aa253 7aa259 7aa267 7aa27c 7aa28f 7aa2ac "
              "7aa2b5 7aa433 7aa43e 7aa446 7aa451 7aa455 7aa479 7aa47f 7aa489 7aa490 7aa496 7aa49a 7aa49e "
              "7aa4a8 7aa527 7aa535 7aa53e 7aa5d3 7aa5d9 7aa5dd 7aa5e9 7aa5ef 7aa5f2 8ed708 8ed70a 8ed70c "
              "8ed70e 8ed70f",
    "flight-fx": "7aa029 7aa02c 7aa02f 7aa032 7aa037 7aa03c 7aa03f 7aa045 7aa04c 7aa054 7aa1d5 7aa1fb "
                 "7ab113 7ab118 7ab14a 7ab14c 7aa309 7aa311 7aa313 7aa33d 7aa381 7aa38a 7aa39e 7aa3a5 "
                 "7aa3af 7aa3c7 7aa3ce 7aa3d3 7aa43f 7aab98 7aaba6 7aabbb",
    "ball-delay": "64e7a1 64e7a9 64e7bc 64e7c3 64e7e1 64e7e4 64e815 64e88f 64e897 64e8a0 64e8a7 64e8ae "
                  "64e8b8 64e8bf 64e8c2 64e8c4 64e8c9 40646a 406472 406485 40648c 406496 40649b "
                  "67f158 67f160 67f1e2 67ce80 67ce9c",
    "ice-clip": "7a9d90 7a9d94 7a9d98 7a9da0 7a9dab 7a9dad 86157c 86157f 86158b 861590 861597 86159a "
                "8615e1 861708 86173b 8617c1 8617c4 86183f 861842 861844 861847 861849 86184c 86184f "
                "861852 861854 86185c 86185f 861862 861864 861866 861870 861873 861875 861879 86188f",
    "scan": "7a9d06 7a9d13 7a9d16 7a9d2f 7a9d37 7a9d43 7a9d46 7a9d5b 5d580e 5d5818 5d5848 5d5850 5d5853 "
            "5d5856 5d5860 5d588d 5d58a0 5d58bf 5d58c1 5d58da 5d58eb 5d58ed",
    "weapon": "7bb00b 7bb010 7bb109 7bb11c 7bb133 7bb13b 7bb140 7bb154 7bb156 7bb15d 7bb160 7bb162 "
              "7bb169 7bb16c 7bb19b 7bb1a0 7bb1a2 7bb1b1 7bb1c0 7bb1c3 7bb218 7bb21f 7bb2cd 7bb2da "
              "7bb300 7bb302 7bb30f 7bb314",
    "charge-progress": "7a3bc9 7a3bdb 7a3be8 7a3bed 7a3bef 7a3bf4 7a3bfa 7a3c0e 7a3c10 7a3c11 "
                       "7a3c12 7a3c17 7a3c1f 7a3c2d 7a3c31 7a3c3c 7a3c42 7a3c54 7a3c59 7a3c5c 7a3c63 "
                       "7a3c7d 7a3c82 7a3c85 7a3dfe 7a3e05 7a3e0f 7a3e13 7a48de 7a48f3 7a48fe "
                       "7a4906 7a4910 7a491b 7b0b57 7bb4d7 7aac83",
    "pierce-index": "7aa95f 7aa965 7aa967 7aa968 7aa96c 7aa973 7aa975 7aa97b 7aa981 7aa984 7aa98c "
                    "7aa98d 64cf4f 64cf51 64cf58 64cf69 64cf92 64cf9c 64cff2 64cff5 64cff7 64cff9 "
                    "64cffe 64d004 64d008",
    "ice-color": "5cf69e 5cf6a3 5cf6a5 5cf6a7 5cf6e1 5cf6e6 5cf6fd 5cf704 5cf720 5cf765 5cf76d 5cf771",
    "summon-data": "67ecdd 67ece6 67ecef 67ed27 67ed50 67ed61 67ed86 67edfc 67eeab 67eeaf 67eebf "
                   "67eef9 67efe9 67f023 67f046 67f06f 67f080",
    "bird-scan": "67c898 67c89f 67c8a9 67c8aa 67c8ad 67c8b0 67c8b7 67c8c0 67c8c1 67c8db 67c8de 67c8e1 "
                 "67c8e4 5d5df7 5d5dfb 5d5e14 5d5e17 5d5e3e 5d5e54 5d5e5a 5d5e6b 5d5e73 5d5e75 "
                 "5d5e91 67c942 67c950 67c956 67c976 67c984 67c98a 67c98e",
    "summon": "67ae01 67ae11 67af57 67b17f 67b9e9 67b9f0 67b9fc 67ba03 67ba08 67ba0d 67ba0f "
              "67ba16 67ba18 67ba1e 67ba26 67ba2c 67ba2e 67ba33 653317 65331f 653324 653326 65332e 653330 "
              "67c6dd 67c6e6 67c7b7 67c7bf 67c7c2 67c7de 67c7e1 67d207 67d20f 67d215",
    "bird-search": "67c7e4 67c7f4 67c807 67c819 67c81f 67c824 67c82a 67c82f 67c836 67c83b 67c840 67c84a "
                   "67c859 67c860 67c866 5d5ca3 5d5ca7 5d5cae 5d5cb2 5d5cc0 5d5cd0 5d5cda 5d5d05 5d5d0f "
                   "5d5d13 5d5d19 5d5d1c 5d5d1f 5d5d21 5d5d24 5d5d26 67c86f 67c872 67c875 67c877 67c882 "
                   "67c885 67c888 67c88b 67c894 67c896 67c89d 67c8a2 67c8a6 67c8b5 67c8c4 67c8cb 67c8d9 "
                   "67c8e5 67c8ec 67c8f4 67c8fb 67c900 5d5e0f 5d5e89",
    "bird-splash": "67c9ae 67c9b8 67c9c6 67c9cb 67c9d0 67c9dd 67c9e0 67c9eb 67c9f2 67c9fb 67c9ff "
                   "67ca11 67ca17 67ca1a 67ca1c 67ca2a 67ca2f 67ca30 67ca33 67ca3a 67ca41",
    "bird-delay": "67cc9a 67cc9e 67ccd4 67ccd9 67ccdb 67cce4 67ccea 67ccf3 67ccf7 67cd01 67cd16 67cd25 67cd2a 67cd30 67cd3f 67cd59 67cd88 "
                  "67cda5 67cdae 67cdb3 67cdb6 654380 65438a 654394 654396 67ce41 67cecd 67ced1 67ced3 "
                  "67ced9 67cef9 67cf04 67cf19 67cf1b 67cf1e 67cf20 67cf23 67cf26 67cf29 67cf2b "
                  "67d06c 67d071 67d077",
}


def extract(root):
    path = root / ".work/references/maplestory-v62-decomp"

    def git(*args):
        return subprocess.check_output(["git", "--no-optional-locks", "-C", str(path), *args],
                                       text=True, encoding="utf8").strip()

    if git("rev-parse", "HEAD") != REF or git("status", "--porcelain"):
        raise SystemExit(f"Need a clean checkout at {REF} in {path}")

    topics = {int(pc, 16): topic for topic, group in SITES.items() for pc in group.split()}
    ordered = sorted(topics)
    functions = {}
    with (path / "PROGRESS.csv").open(encoding="utf8") as stream:
        for row in csv.DictReader(stream):
            if row["module"] != "GMSv62":
                continue
            start = int(row["addr"], 16)
            end = start + int(row["size"])
            for pc in ordered[bisect_left(ordered, start):bisect_left(ordered, end)]:
                # 0064DBEB and ptr_0064E845 overlap. Resolve the owner against
                # the C definition enclosing each actual instruction below.
                functions.setdefault(pc, {})[row["addr"]] = row

    found = {}
    direct_charge_reads = set()
    attack = functions[0x7A9ACD]["007a93ea"]
    start = int(attack["addr"], 16)
    end = start + int(attack["size"])
    # Functions crossing a 16 KiB boundary are in the chunk containing the entry point.
    for chunk in sorted({int(addr, 16) >> 14 for matches in functions.values() for addr in matches}):
        name = f"chunk_{chunk:05x}.c"
        lines = (path / "src/lifted/msmain" / name).read_text(encoding="utf8").splitlines()
        owner = None
        for i, line in enumerate(lines, 1):
            if header := re.match(r"void f_msmain_([a-f0-9]{8})\(CPU \*c\) \{", line):
                owner = header[1]
            match = re.search(r"/\* ([a-f0-9]{8}) (.+?) \*/", line)
            if not match:
                continue
            pc = int(match[1], 16)
            if start <= pc < end and "[ebp + 0x18]" in match[2]:
                direct_charge_reads.add(pc)
            if pc not in functions or pc in found:
                continue
            if owner not in functions[pc]:
                continue
            fn = functions[pc][owner]
            found[pc] = dict(topic=topics[pc], pc=match[1], file=name, line=i, function=fn["addr"],
                             status=fn["status"], instruction=match[2])
    if missing := topics.keys() - found.keys():
        raise SystemExit("Missing instruction sites " + " ".join(f"{pc:x}" for pc in sorted(missing)))
    if direct_charge_reads != {0x7AA914, 0x7AAC7A}:
        raise SystemExit(f"Unexpected charge argument references {direct_charge_reads}")
    return [found[pc] for pc in topics]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-root", type=Path, default=HERE.parents[3],
                        help="Repository containing .work/references")
    parser.add_argument("--write", action="store_true", help="Refresh gms062.csv in this worktree")
    args = parser.parse_args()
    rows = extract(args.source_root)
    buf = io.StringIO()
    out = csv.DictWriter(buf, fieldnames=list(rows[0]), lineterminator="\n")
    out.writeheader()
    out.writerows(rows)
    target = HERE / "gms062.csv"
    if args.write:
        target.write_bytes(buf.getvalue().encode("utf8"))
    if not target.exists() or target.read_text(encoding="utf8") != buf.getvalue():
        raise SystemExit(f"{target} differs from {REF}")
    print(f"OK GMS062 {REF} / {len(rows)} sites / {len(SITES)} groups")


if __name__ == "__main__":
    main()
