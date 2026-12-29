"""Reproduce CMS079 measurements, reference probes and design fixtures for Paladin."""
import argparse
import csv
import io
import re
import sys
import json
import subprocess
from collections import Counter
from contextlib import ExitStack
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
WT = ROOT / "projects/world-travel"
sys.path.insert(0, str(ROOT / "projects/shared/avatar-presets"))
import extract_presets as source
from extract_presets import cms, digest, fixed_source, load, properties, require
from extract_mages import tree
from records import records
from chart import timeline
from references import references,PINS
from models import controls,factors,timings,magnet_steps

MAPS = """
import {inspectStage} from './tools/pwa/offline-release.mjs';
import {decodeEntry} from './projects/world-travel/scripts/test-hub/field-codec.mjs';
const {bundle}=await inspectStage(process.argv[1],{materialize:true});
const result={};
for (const e of bundle.content) {
  if (e.namespace!=='struct.AdventureFieldPlan' || e.key==='bootstrap') continue;
  const f=decodeEntry(e);
  if (f.mapId in result) throw Error(f.mapId);
  result[f.mapId]=(f.mobPlan?.placements??[]).map(p=>[p.templateId,p.kind]);
}
console.log(JSON.stringify(result));
"""


def csv_text(rows):
    buf = io.StringIO()
    out = csv.DictWriter(buf, list(rows[0]), lineterminator="\n")
    out.writeheader()
    out.writerows(rows)
    return buf.getvalue()


def skills(wz, names):
    index = {}
    with (WT/"research/result/task057-string-data.csv").open(encoding="utf8", newline="") as f:
        for row in csv.reader(f):
            if row and row[0] == "Skill":
                index[row[1]] = row[2:4]
    rows = []
    for job, count in (("100", 6), ("120", 8), ("121", 10), ("122", 12)):
        nodes = sorted(wz[job+".img"].parse().get("skill").children(), key=lambda n: n.name)
        require(len(nodes) == count, job)
        for n in nodes:
            text = properties(names.get(n.name))
            description = text.get("desc","").replace("\n", r"\n")
            require(index[n.name] == [text["name"],description], n.name)
            levels = tree(n.get("level"))
            require(set(map(int, levels)) == set(range(1, len(levels)+1)), n.name)
            top = levels[str(len(levels))]
            fields = {k: tree(n.get(k)) for k in ("action","req","elemAttr") if n.get(k)}
            if n.name == "1221001":
                fields["prepare"] = tree(n.get("prepare"))
                fields["effectDelays"] = [properties(cms.resolve_uol(c)[0])["delay"]
                                          for c in n.get("effect").children() if c.name.isdecimal()]
            if n.name in ("1211002", "1221009"):
                fields["effectBranches"] = [c.name for c in n.get("effect").children()]
            rows.append(dict(job=job, id=n.name, name=text["name"], rank=len(levels),
                             maxLevel=json.dumps(top,ensure_ascii=False,sort_keys=True),
                             fields=json.dumps(fields,ensure_ascii=False,sort_keys=True),
                             maxText=text[top["hs"]].replace("\n", r"\n"),description=description))
    return rows


def gear(char, names):
    rows = []
    for folder, key in [("Weapon","1322052"),("Weapon","1302059"),("Shield","1092028")]:
        item = char[f"{folder}/0{key}.img"].parse()
        info = properties(item.get("info"))
        for action in ("stabO2","stabOF","alert","swingO1","stabO1","walk1"):
            require(item.get(action) is not None, f"{key} {action}")
        rows.append(dict(id=key,name=properties(names.get(folder).get(key))["name"],
                         **{field:info.get(field) for field in ("reqLevel","reqJob","attackSpeed","stand",
                                                               "walk","afterImage","incPAD","incPDD")}))
    body = source.body_frames(char["00002000.img"].parse(),["alert4","blast","sanctuary","rush2","dash"])
    require(body["dash"][0]["action"]=="walk1","magnet prepare alias")
    for action in ("alert4","blast","sanctuary","rush2","dash"):
        print(action,[row["delay"] for row in body[action]])
    return rows


def affinities(stage, mobs, names):
    maps = json.loads(subprocess.check_output(["node","--input-type=module","-e",MAPS,str(stage)],cwd=ROOT))
    freq = Counter(int(v) for entries in maps.values() for v,_ in entries)
    print("maps / populated / placements / distinct",len(maps),sum(map(bool,maps.values())),sum(freq.values()),len(freq))
    # Encounter subjects and selected adds. This is not a census of Boss Battle waves.
    samples = [8150000, *range(8500000,8500005),8510000,8520000,8510100,*range(8800000,8800011)]
    rows = []
    for k in sorted(set(freq).union(samples)):
        info = properties(mobs[f"{k:07}.img"].parse().get("info"))
        attr = info.get("elemAttr","")
        codes = {a.upper():int(b) for a,b in re.findall(r"([a-zA-Z])([123])",attr)}
        rows.append(dict(id=k,name=properties(names.get(str(k)))["name"],wtPlacements=freq[k],
                         bbSample=int(k in samples),boss=info.get("boss",0),elemAttr=attr,
                         **{a:codes.get(a,0) for a in "FILH"}))
    bosses = {r["id"] for r in rows if r["boss"]}
    candidates = [Counter(kind for k,kind in entries if kind in ("ground","free") and int(k) not in bosses)
                  for entries in maps.values()]
    print("magnet candidate maps / placements by motion",sum(map(bool,candidates)),sum(candidates,Counter()))
    summary = dict(mapInput="AdventureFieldPlan except bootstrap, mapId -> [[templateId,kind],...]",
                   placementsSha256=digest(json.dumps(maps,sort_keys=True,separators=(",",":")).encode()),
                   maps=len(maps),populated=sum(map(bool,maps.values())),placements=sum(freq.values()),
                   templates=len(freq),bossSamples=len(samples),
                   candidateMaps=sum(map(bool,candidates)),candidatePlacements=dict(sum(candidates,Counter())),
                   affinities={})
    for a in "FILH":
        summary["affinities"][a] = {}
        for code in range(4):
            hits = [r for r in rows if r["wtPlacements"] and r[a] == code]
            summary["affinities"][a][code] = dict(templates=len(hits),placements=sum(r["wtPlacements"] for r in hits))
    return rows,summary


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--sources",type=Path,default=ROOT)
    cli.add_argument("--stage",type=Path,help="also verify affinities against staged World Travel")
    cli.add_argument("--write",action="store_true")
    args = cli.parse_args()
    base = args.sources.resolve()
    parser = base/"projects/world-travel/.work/source-build/parser"
    for name,expected in load(WT/"scripts/source-build/reviewed-pins.json")["parser"]["files"].items():
        require(digest((parser/name).read_bytes()) == expected,name)
    require(load(base/"source-assets/cms079/manifest.json")==load(source.WZ/"manifest.json"),"079 manifest")
    source.WZ = base/"source-assets/cms079"
    cms.load_dependencies(parser)
    hashes = {}
    with ExitStack() as stack:
        strings = fixed_source(stack,"String",hashes)
        book = fixed_source(stack,"Skill",hashes)
        char = fixed_source(stack,"Character",hashes)
        names = strings["Skill.img"].parse()
        rows = {"skills.csv":skills(book,names)}
        rows["gear.csv"] = gear(char,strings["Eqp.img"].parse().get("Eqp"))
        evidence, tables = records(book,names,char,fixed_source(stack,"Sound",hashes),
                                   fixed_source(stack,"Effect",hashes))
        evidence["archives"] = hashes.copy()
        evidence["parser"] = load(WT/"scripts/source-build/reviewed-pins.json")["parser"]["revision"]
        rows.update(tables)
        if args.stage:
            rows["affinities.csv"],stage = affinities(args.stage.resolve(),fixed_source(stack,"Mob",hashes),
                                                       strings["Mob.img"].parse())
            stage["mobSha256"] = hashes["Mob.wz"]
    ref = base/".work/references"
    rows["gms062.csv"] = references(ref)
    rows["factors.csv"] = factors(evidence)
    rows["timing.csv"] = timings(evidence)
    rows["magnet.csv"] = magnet_steps(evidence)
    rows["bindings.csv"] = controls(evidence)
    evidence["pins"] = PINS
    reports = {name:csv_text(data) for name,data in rows.items()}
    reports["timing.svg"] = timeline(rows["timing.csv"], rows["magnet.csv"], evidence)
    if args.stage:
        reports["stage.json"] = json.dumps(stage,indent=2,ensure_ascii=False)+"\n"
    reports["cms079.json"] = json.dumps(evidence,indent=2,ensure_ascii=False)+"\n"
    output = subprocess.check_output(["node",str(HERE/"probe.mjs"),str(ref/"openms")],
                                     input=reports["cms079.json"],encoding="utf8",cwd=ROOT)
    reports["experiments.json"] = json.dumps(json.loads(output),indent=2,ensure_ascii=False)+"\n"
    for name,body in reports.items():
        if args.write:
            (HERE/name).write_text(body,encoding="utf8",newline="\n")
        require((HERE/name).read_text(encoding="utf8")==body,name)
        print(name,len(body.splitlines()),digest(body.encode()))


if __name__ == "__main__":
    main()
