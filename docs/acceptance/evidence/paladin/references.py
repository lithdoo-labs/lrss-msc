"""Instruction coordinates only. No executable code from the references is copied."""
import csv
import re
import subprocess
from extract_presets import require,digest

PINS = {"maplestory-v62-decomp":"e7e4ca75337fbb9581127614f7de8b6bfa83e4be",
        "openms":"07994de02756356e3e025e3aca9e79433898d2c8"}
# Ranges refer to 062 only. Always identify the weapon/element by name in 079.
GROUPS = {
    "00131":[(3821,3826,"magnet family"),(3843,3845,"positive result")],
    "001e8":[(5398,5431,"hold indicator"),(5585,5593,"end hold path"),
             (5715,5728,"magnet maximum hold for scaling")],
    "001ec":[(1065,1079,"clamp elapsed"),(1133,1153,"forward elapsed into magnet")],
    "001ef":[(536,545,"release guards"),(569,591,"target count scaling"),
             (597,631,"range read and signed ends"),(632,645,"query arguments"),
             (766,793,"per-target checks and probability"),(824,838,"result and target iteration")],
    "00175":[(2700,2708,"result cap"),(2756,2787,"candidate traversal and append"),
             (3136,3151,"travel direction and mob rectangle"),(3152,3202,"20px bands and vertical slope")],
    "001ea":[(187,192,"other per-skill timer dispatcher"),(219,220,"other timer value")],
    "001ee":[(1638,1646,"weapon classes for Blast"),(2238,2260,"Blast sound dispatcher"),
             (2283,2314,"element to sound event"),(2380,2381,"charged blow admission"),
             (2404,2411,"test active field"),(3817,3824,"initial timestamp"),(3903,3922,"per-skill deadline read"),
             (4220,4225,"held skill selection"),
             (4241,4247,"capture clock"),(4339,4357,"other timer registration")],
    "001f4":[(5739,5744,"audio event table base")],
    "001e3":[(1474,1496,"charge variant index")],
    "001e4":[(1209,1225,"effect entry"),(1375,1398,"visual variant")],
    "00172":[(5588,5598,"charge blow and blast hit path"),(5606,5626,"hit element selection")],
    "001e9":[(4370,4373,"Blast motion number"),(4705,4714,"stab rectangle alias"),
             (4754,4763,"Charge Blow and Slash Blast"),(4783,4812,"range fetch"),
             (4833,4854,"first overlap and extension"),(4859,4893,"expanded selection"),
             (5270,5292,"advanced charge lookup"),(5428,5454,"target time offset"),
             (5759,5765,"70 ms increment")],
    "0019b":[(2676,2688,"substitute damage coefficient"),(5613,5654,"element coefficient branch"),
             (5674,5693,"charge id ranges"),(5712,5735,"charge fields"),
             (5739,5774,"element lookup and multiplier")],
    "00173":[(4759,4763,"ice charge comparison")],
}


def references(root):
    for name, commit in PINS.items():
        def git(*args):
            return subprocess.check_output(["git","--no-optional-locks","-C",str(root/name),*args])
        require(git("rev-parse","HEAD").decode().strip()==commit and not git("status","--porcelain"),name)
    dec = root/"maplestory-v62-decomp"
    progress = list(csv.DictReader((dec/"PROGRESS.csv").read_text(encoding="utf8").splitlines()))
    functions = {int(row["addr"],16):(i,row) for i,row in enumerate(progress,2) if row["module"]=="GMSv62"}
    results = []
    for chunk, spans in GROUPS.items():
        src = (dec/"src/lifted/msmain"/f"chunk_{chunk}.c").read_text(encoding="utf8").splitlines()
        headers = [(i,int(line[14:22],16)) for i,line in enumerate(src,1)
                   if re.match(r"void f_msmain_[0-9a-f]{8}\(CPU \*c\) \{",line)]
        for start,end,meaning in spans:
            ops = [re.search(r"/\* ([0-9a-f]{8}) (.*?) \*/",s) for s in src[start-1:end]]
            require(len(ops)==end-start+1 and all(ops),meaning)
            function = max(h for h in headers if h[0]<start)[1]
            line,row = functions[function]
            require(all(0<=int(o[1],16)-function<int(row["size"]) for o in ops),meaning)
            results.append(dict(chunk="chunk_"+chunk+".c",start=start,end=end,first=ops[0][1],last=ops[-1][1],
                                function=row["addr"],status=row["status"],progressLine=line,check=meaning,
                                sha256=digest("\n".join(o[0] for o in ops).encode())))
    return results
