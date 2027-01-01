"""CMS079 controls for retirement, speech gates, revive slots and absent sounds."""
from collections import Counter
from contextlib import ExitStack
import os
from pathlib import Path
import re
from runpy import run_path
from probe import ROOT, child, cms, digest, fixed_source, indexed, load, prop, require


def main():
    parser = Path(os.environ.get("WZ_PYTHON_CHECKOUT", ROOT / ".work/tools/wz-python")).resolve()
    for name, sha in load(ROOT / "projects/world-travel/scripts/source-build/reviewed-pins.json")["parser"]["files"].items():
        require(digest((parser / name).read_bytes()) == sha, name)
    cms.load_dependencies(parser)
    audio = run_path(str(ROOT / "projects/world-travel/scripts/test-hub/extract-audio.py"))
    archives = {}
    with ExitStack() as stack:
        images = fixed_source(stack, "Mob", archives)
        banks = fixed_source(stack, "Sound", archives)["Mob.img"].parse()
        quests = fixed_source(stack, "Quest", archives)
        quest = quests["Check.img"].parse().get("3105")
        require(prop(quest.get("0"), "lvmin") == 90 and prop(quest.get("1"), "npc") == 2020007 and
                prop(quests["Act.img"].parse().get("3105").get("1"), "nextQuest") == 3106, "quest")
        times, destruction, speech, deaths, revives = {}, {}, {}, Counter(), {}
        for key in sorted(images):
            if not re.fullmatch(r"\d{7}\.img", key):
                continue
            tid, root = key[:7], images[key].parse()
            info = root.get("info")
            timer = prop(info, "removeAfter")
            if timer is not None:
                times[tid] = timer
            sd = child(info, "selfDestruction")
            if sd is not None:
                destruction[tid] = tuple((n.name, n.value) for n in sd.children())
            slots = indexed(child(info, "revive"))
            if slots:
                revives[tid] = tuple(s.value for s in slots)
            definition = child(info, "speak")
            if definition is None:
                continue
            groups = indexed(child(definition, "con"))
            hp = [prop(x, "hp") for x in indexed(definition) if prop(x, "hp") is not None]
            gate = tuple(tuple(k.name for k in g.children()) for g in groups)
            speech[tid] = (gate, hp, prop(info, "maxHP"))
            for act in root.children():
                if act.name.startswith("die") and act.child("speak") is not None:
                    deaths[bool(groups), bool(hp), prop(child(act, "speak"), "prob")] += 1
        print("removeAfter", len(times), Counter(times.values()), "with self", times.keys() & destruction.keys(),
              "with revive", len(times.keys() & revives.keys()))
        print("selfDestruction", len(destruction), destruction)
        print("revive", len(revives), "repeated", sum(len(set(r)) < len(r) for r in revives.values()), revives.get("6400004"))
        print("info/speak", len(speech), Counter(v[0] for v in speech.values()), "death", deaths)
        print("8220001", speech["8220001"])
        print("speech hp above or equal max", [t for t, (_, hp, mx) in speech.items() if hp and mx and max(map(int, hp)) >= int(mx)])
        for kind in ("NO_BANK_CLIPS", "NO_CLIP"):
            linked, same_casefold = set(), set()
            for path in audio[kind]:
                _, tid, event = path.split("/")
                bank = banks.get(tid)
                require((bank is None) == (kind == "NO_BANK_CLIPS"), path)
                if bank is not None:
                    require(bank.get(event) is None, path)
                    same_casefold.update((tid, n.name) for n in bank.children() if n.name.casefold() == event.casefold())
                link = prop(images[tid + ".img"].parse().get("info"), "link")
                if link:
                    target = banks.get(str(link).zfill(7))
                    linked.add((tid, link, event, target is not None and target.get(event) is not None))
            print(kind, len(audio[kind]), "casefold", same_casefold, "info/link", sorted(linked))
        print(archives)


if __name__ == "__main__":
    main()
