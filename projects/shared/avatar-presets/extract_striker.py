"""Export the Striker's six attacks and the manually toggled Energy effect."""
import argparse
import json
from contextlib import ExitStack
from pathlib import Path

import extract_presets as source
from extract_dawn import pack_effects
from extract_mages import audio, tree
from extract_presets import cms, fixed_source, record, require

RANKS = {"5101002": 20, "5101003": 20, "15101003": 20, "15100004": 20,
         "15101005": 20, "5121002": 30, "15111007": 30}


def extract(out):
    hashes, skills, images = {}, {}, {}
    with ExitStack() as stack:
        books = fixed_source(stack, "Skill", hashes)
        names = fixed_source(stack, "String", hashes)["Skill.img"].parse()
        sounds = fixed_source(stack, "Sound", hashes)["Skill.img"].parse()
        codec = cms.Codec(None, ["Sound"])
        for key, rank in RANKS.items():
            node = books[key[:-4] + ".img"].parse().get("skill").get(key)
            require(len(list(node.get("level").children())) == rank, key)
            data = {}
            for branch in node.children():
                name = branch.name
                path = key + "/" + name
                if key == "15101003" and name == "hit":
                    # Branches 2..5 alias the two original screw punch impacts.
                    data[name] = {}
                    for variant in branch.children():
                        clip = data[name][variant.name] = {}
                        for frame in variant.children():
                            actual, status = cms.resolve_uol(frame)
                            require(status == "ok", path)
                            clip[frame.name] = record(actual, path + "/" + variant.name + "/" + frame.name, images, out)
                elif name in ("icon", "effect", "effect0", "ball", "keydown") or (
                        name == "hit" and key != "15100004") or (name == "mob" and key == "5101002"):
                    data[name] = record(branch, path, images, out)
            # Only these audited canvases lack delay. The orb's static ball follows its flight.
            if key == "5101002":
                for index in range(5):
                    data["hit"]["0"][str(index)].setdefault("delay", 60)
            if key == "5121002":
                data["hit"]["0"]["6"].setdefault("delay", 60)
                data["ball"]["0"].setdefault("delay", 1)
            if key == "5101003":
                area = node.get("afterimage").get("knuckle").get("doubleupper")
                data["area"] = {k: area.get(k).value for k in ("lt", "rb")}
            # The matching 5110001 effect has audio. The Striker copy has no bank.
            bank = sounds.get("5110001" if key == "15100004" else key)
            cues = ["Use"] if key == "15100004" else ["Use", "Hit"]
            if key == "15101003":
                cues.append("Loop")
            voices = {cue: audio(codec, bank.get(cue), out / key / (cue + ".mp3")) for cue in cues}
            action = node.get("action")
            skills[key] = dict(data=data, rank=rank, level=tree(node.get("level").get(str(rank))),
                               action=action.get("0").value if action else None, name=names.get(key).get("name").value,
                               useSound=voices.pop("Use"), hitSound=voices.pop("Hit", None), extraSounds=voices)
        pack_effects(out, images, "striker")
        return dict(images=images, skills=skills)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("parser", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--wz", type=Path, default=source.WZ)
    args = parser.parse_args()
    source.WZ = args.wz
    cms.load_dependencies(args.parser)
    print(json.dumps(extract(args.out), ensure_ascii=False))
