"""Optional cross-check of the two pre-change installations, without unpacking media."""
import argparse
import base64
import json
import mmap
from pathlib import Path

from verify import ROOT, WT, digest, load, report, require


def read_record(data, namespace, key):
    # Match this version's compact record envelope only. All media remain memory-mapped.
    tag = f'"kind":"record","namespace":"{namespace}","key":"{key}",'.encode()
    pos = data.find(tag)
    require(pos >= 0 and data.find(tag, pos + 1) < 0, (namespace, key))
    end = data.find(b"}", pos)
    require(end > pos, key)
    row = json.loads(b"{" + data[pos:end+1])
    require(row["encoding"] == "base64", key)
    return json.loads(base64.b64decode(row["body"], validate=True))


def inspect(base):
    config = load(WT / "content/skills.json")
    files = {
        "wt": "projects/world-travel/dist/adventure-island-installation-bundle.json",
        "bb": "projects/boss-battle/dist/installation-bundle.json",
    }
    bundles, attacks = {}, {}
    for host, file in files.items():
        ns = "struct.AdventureLoadouts" if host == "wt" else "struct.BossBattleLoadouts"
        with (base / file).open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as data:
            menu = read_record(data, ns, "preview")
            require(len(menu) == 14 and "striker" not in menu, host)
            item = menu["brawler"]
            require(item["forms"] == config["forms"], host)
            require({k: v["level"] for k, v in item["skills"].items()} == config["levels"], host)
            bundles[host] = dict(file=file, sha256=digest(data), jobs=sorted(menu))
            if host == "wt":
                plan = read_record(data, "struct.AdventurePlayerSkillPlan", "travel.v1")
                require(plan["config"] == config and set(plan["levels"]) == set(config["levels"]), host)
                bundles[host]["bodyActions"] = {k: sorted(a) for k, a in plan["bodies"].items()}
            else:
                actual = read_record(data, ns, "brawler")["set"]
                for name, form in config["forms"].items():
                    require(all(actual["forms"][name][k] == v for k, v in form.items()), name)
                for key, skill in actual["definitions"].items():
                    require(skill["rank"] == config["levels"][key], key)
                    require(key in config["forms"][skill["form"]]["bindings"].values(), key)
                    attacks[key] = dict(action=skill["action"], durationMs=skill["body"]["durationMs"],
                                        extraReuseMs=skill["extraReuseMs"], nodesMs=[n["atMs"] for n in skill["nodes"]],
                                        targetsAt=skill["targetsAt"])
    require(bundles["wt"]["jobs"] == bundles["bb"]["jobs"] and len(attacks) == 6, "baseline")
    return dict(bundles=bundles, config=config, bossAttacks=attacks)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--sources", type=Path, default=ROOT)
    cli.add_argument("--write", action="store_true")
    args = cli.parse_args()
    report("baseline.json", inspect(args.sources.resolve()), args.write)
