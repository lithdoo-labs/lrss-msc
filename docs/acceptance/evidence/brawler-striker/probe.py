"""Independently check the pinned references and compile disposable avatar plans."""
import argparse
import csv
import json
import re
import runpy
import subprocess
import tempfile
from pathlib import Path

from verify import HERE, ROOT, WT, NORMAL, digest, load, report, require

PINS = {"maplestory-v62-decomp": "e7e4ca75337fbb9581127614f7de8b6bfa83e4be",
        "openms": "07994de02756356e3e025e3aca9e79433898d2c8"}

# Pin instruction coordinates, not the executable or artwork. These are cross-version comparisons.
RANGES = {
    "00131": [(3835, 3836, "Corkscrew hold family")],
    "001e8": [(5715, 5728, "Corkscrew 1000 ms cap")],
    "001ec": [(1065, 1079, "hold clamp"), (1169, 1170, "release dispatch")],
    "001e9": [
        (4199, 4210, "ground candidates"), (4211, 4236, "field restriction"),
        (4237, 4249, "shared movement deadline test"), (4881, 4896, "target query result"),
        (5044, 5069, "conditional extra delay vs unconditional delay"),
        (5070, 5080, "per-skill deadline"), (5428, 5435, "target loop"),
        (5468, 5471, "backspin vs corkscrew reactions"), (5600, 5606, "backspin mode"),
        (5650, 5656, "corkscrew mode"), (5760, 5765, "target spacing"),
        (5812, 5821, "double upper timing candidates"),
        (6315, 6343, "corkscrew count gate and initial phase"),
        (6344, 6407, "corkscrew continuation"), (6408, 6412, "1450 ms deadline"),
        (6420, 6445, "backspin count gate and initial phases"),
        (6446, 6499, "backspin continuation"), (6500, 6504, "1960 ms deadline"),
    ],
    "001ea": [(182, 186, "dragon delay branch"), (195, 200, "uppercut and burst"),
              (221, 224, "1000 and 800 ms values"), (992, 1008, "energy orb target chain"),
              (1576, 1595, "orb path through previous receiver")],
    "00175": [(2442, 2480, "chain signed rectangle and first target bound"),
              (2481, 2496, "ten candidate query"), (2505, 2515, "exclude selected"),
              (2516, 2541, "strict nearest squared distance")],
    "001f3": [(1211, 1219, "second uppercut timing path")],
}


def references(refs):
    for name, pin in PINS.items():
        def git(*args):
            return subprocess.check_output(["git", "--no-optional-locks", "-C", refs / name, *args])
        require(git("rev-parse", "HEAD").decode().strip() == pin and not git("status", "--porcelain"), name)
    rows = []
    for chunk, ranges in RANGES.items():
        filename = "chunk_" + chunk + ".c"
        src = (refs / "maplestory-v62-decomp/src/lifted/msmain" / filename).read_text(encoding="utf8").splitlines()
        for start, end, note in ranges:
            section = src[start-1:end]
            ops = [re.search(r"/\* ([a-f0-9]{8}) (.*?) \*/", s) for s in section]
            require(len(ops) == end-start+1 and all(ops), note)
            rows.append(dict(file=filename, start=start, end=end, first=ops[0][1], last=ops[-1][1], check=note,
                             sha256=digest("\n".join(o[0] for o in ops).encode())))
    return rows


def csv_rows(name):
    with (HERE / name).open(encoding="utf8", newline="") as f:
        return list(csv.DictReader(f))


def experiment(base):
    parser = base / "projects/world-travel/.work/source-build/parser"
    for name, expected in load(WT / "scripts/source-build/reviewed-pins.json")["parser"]["files"].items():
        require(digest((parser / name).read_bytes()) == expected, name)
    # Change only this short-lived module's allowlist. The product still ships its original actions.
    extract = runpy.run_path(str(WT / "scripts/test-hub/extract-avatar.py"))
    actions = [r for r in csv_rows("actions.csv") if r["body"] == "2000"]
    extract["ACTIONS"].update(NORMAL)
    extract["ACTIONS"].update(r["pose"].split("/")[0] for r in actions)
    skills = {r["id"]: r for r in csv_rows("skills.csv")}
    bindings = [r for r in csv_rows("bindings.csv") if r["id"] == "5101003"]
    require(len(bindings) == 2 and all(r["uppercutExtraMs"] == "0" for r in bindings), "uppercut cooldown")
    effects = {r["id"]: int(r["durationMs"]) for r in csv_rows("tracks.csv")
               if r["track"] == "effect" and r["durationMs"]}
    inputs = dict(poses=NORMAL, actions=actions, effects=effects, upperExtraMs=int(bindings[0]["uppercutExtraMs"]),
                  levels={k: json.loads(skills[k]["maxLevel"]) for k in
                          ("5101002", "5101003", "5101004", "15101003", "15101005", "5121001")},
                  upperBox=json.loads(skills["5101003"]["fields"])["afterimage"]["knuckle"]["doubleupper"])
    work = ROOT / ".work"
    work.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="brawler-probe-", dir=work) as tmp:
        extract["extract"](parser, base / "source-assets/cms079", Path(tmp))
        out = subprocess.check_output(["node", HERE / "probe.mjs", tmp, base / ".work/references/openms"],
                                      input=json.dumps(inputs).encode(), cwd=ROOT)
        return json.loads(out)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--sources", type=Path, default=ROOT)
    cli.add_argument("--write", action="store_true")
    args = cli.parse_args()
    base = args.sources.resolve()
    refs = references(base / ".work/references")
    results = experiment(base)
    report("gms062.csv", refs, args.write)
    report("experiments.json", dict(references=PINS, **results), args.write)
