"""Check selected CMS079 Mob.img metadata and event clip identities. No output assets."""
import hashlib
import os
import sys
from contextlib import ExitStack
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "projects/shared/avatar-presets"))
from extract_presets import cms, digest, fixed_source, load, require


def main():
    parser = Path(os.environ.get("WZ_PYTHON_CHECKOUT", ROOT / ".work/tools/wz-python")).resolve()
    pins = load(ROOT / "projects/world-travel/scripts/source-build/reviewed-pins.json")["parser"]
    for name, sha in pins["files"].items():
        require(digest((parser / name).read_bytes()) == sha, name)
    cms.load_dependencies(parser)
    with ExitStack() as stack:
        archives = {}
        mobs = fixed_source(stack, "Sound", archives)["Mob.img"].parse()
        print(archives)
        for tid in ("9400614", "9400615", "9400616", "9400655", "9400656", "9400657"):
            require(mobs.get(tid) is None, "Recheck missing sound bank " + tid)
        for tid in ("4230300", "3000005", "5130104", "2230103", "2230104", "4130102", "4130104", "4230105", "4230122"):
            names = [n.name for n in mobs.get(tid).children()]
            require(not {"chase", "jump", "regen"}.intersection(n.lower() for n in names), tid)
            print(tid, names)
        codec = cms.Codec(None, ["Sound"])
        for tid in ("4230106", "5120000", "6300000"):
            names = {node.name for node in mobs.get(tid).children()}
            require(names == {"Attack1", "CharDam1", "Damage", "Die"}, "Recheck skill bank " + tid)
        for tid in ("3000001", "5100004", "8150100", "9410051"):
            node, status = cms.resolve_uol(mobs.get(tid).get("Skill1"))
            if tid == "9410051":
                require(status == "dangling", "Recheck black shark Skill1")
                continue
            require(status == "ok" and isinstance(node, cms.WzSoundProperty), tid + "/Skill1")
            data = codec.sound_bytes(node)
            require(codec.sound_ext(data) == "mp3" and len(data) == node.value, tid + "/Skill1")
            print(tid, "Skill1", hashlib.sha256(data).hexdigest())
        hashes = set()
        count = 0
        for tid in ("6130102", "6130202", "6300001", "6300002", "7130020"):
            clips = ["Damage", "Die"]
            if tid in ("6130202", "6300001", "6300002"):
                clips += ["Attack1", "CharDam1"]
            if tid == "6130202":
                clips += ["Skill1"]
            for key in clips:
                node, status = cms.resolve_uol(mobs.get(tid).get(key))
                require(status == "ok" and isinstance(node, cms.WzSoundProperty), tid + "/" + key)
                data = codec.sound_bytes(node)
                require(codec.sound_ext(data) == "mp3" and len(data) == node.value, tid + "/" + key)
                hashes.add(hashlib.sha256(data).digest())
                count += 1
            print(tid, clips)
        print("Successor sound references / distinct clips:", count, len(hashes))


if __name__ == "__main__":
    main()
