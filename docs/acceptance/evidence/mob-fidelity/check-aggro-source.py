"""Inspect firstAttack separately from linked Mob artwork and attack geometry."""
import os
from contextlib import ExitStack
from pathlib import Path

from probe import ROOT, child, cms, digest, fixed_source, load, prop, require
from import_mob_content import property_value


def main():
    parser = Path(os.environ.get("WZ_PYTHON_CHECKOUT", ROOT / ".work/tools/wz-python")).resolve()
    pins = load(ROOT / "projects/world-travel/scripts/source-build/reviewed-pins.json")["parser"]
    for filename, sha in pins["files"].items():
        require(digest((parser / filename).read_bytes()) == sha, filename)
    cms.load_dependencies(parser)
    active = {"2230108", "4130102", "4230105", "8160000", "8170000", "8220001", "7130020"}
    controls = {"4130104": "4130102", "4230122": "4230105"}
    with ExitStack() as stack:
        archives = {}
        images = fixed_source(stack, "Mob", archives)
        print(archives)
        for tid in sorted(active.union(controls)):
            source = child(images[tid + ".img"].parse(), "info")
            first = prop(source, "firstAttack")
            link = prop(source, "link")
            art = str(link).zfill(7) if link is not None else tid
            require(art == controls.get(tid, tid), tid + " artwork")
            require(first == (1 if tid in active else None), tid + " firstAttack")
            root = images[art + ".img"].parse()
            print(tid, "firstAttack", repr(first), "art", art, "bodyAttack", prop(source, "bodyAttack"),
                  "flySpeed", prop(source, "flySpeed"), "fields", sorted(c.name for c in source.children()))
            for action in root.children():
                if action.name.startswith("attack"):
                    meta = child(action, "info")
                    print(action.name, prop(meta, "type"), property_value(child(meta, "range")))


if __name__ == "__main__":
    main()
