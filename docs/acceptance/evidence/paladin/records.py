"""Extract measurements, never media. Inputs are opened and hashed by verify.py."""
import array
import subprocess
import sys
from extract_presets import cms, digest, properties, require, body_frames
from extract_mages import tree, audio

ACTIVE = "1001005 1001004 1211002 1220010 1221009 1211004 1211006 1211008 1221004 1221001".split()
CONTROL = "1220006 1121001 1321001 5121005 1211003 1211005 1211007 1221003".split()
WEAPON = "Weapon/01322052.img"
SHIELD = "Shield/01092028.img"


def resolve(n):
    out, status = cms.resolve_uol(n)
    require(status == "ok", n.name)
    return out


def keys(node):
    return [p.name for p in node.children()] if node else []


def measure_sound(codec, prop):
    spec = audio(codec, prop, None)
    raw = codec.sound_bytes(resolve(prop))
    stream = subprocess.check_output(["ffmpeg","-v","error","-f","mp3","-i","pipe:0",
                                      "-ar","24000","-ac","1","-f","s16le","pipe:1"],input=raw)
    samples = array.array("h",stream)
    if sys.byteorder == "big":
        samples.byteswap()
    power = [sum(x*x for x in samples[i:i+240]) for i in range(0,len(samples)-239,240)]
    peak = max(power)
    require(peak > 0,prop.name)
    active = [i*10 for i,x in enumerate(power) if x*1000 >= peak]
    return dict(**spec,firstMs=active[0],peakMs=power.index(peak)*10,lastMs=active[-1])


def records(skills, names, char, snd, effect):
    frames, levels, actions, boxes = [], [], [], []
    data = dict(skills={},references={},tracks={},sounds={},body={})
    codec = cms.Codec(None,["Sound"])
    voices = snd["Skill.img"].parse()

    def frame(key, path, ref, index, onset):
        n = resolve(ref)
        require(isinstance(n,cms.WzCanvasProperty),path)
        image = cms.decode_scaled_canvas(n,cms.decode_canvas).convert("RGBA")
        meta = properties(n)
        ox, oy = meta.get("origin",(None,None))
        row = dict(owner=key,track=path,frame=index,startMs=onset,width=image.width,height=image.height,
                   originX=ox,originY=oy,delay=meta.get("delay"),z=meta.get("z"),
                   a0=meta.get("a0"),a1=meta.get("a1"),
                   link=ref.value if n is not ref else "",rgbaSha256=digest(image.tobytes()))
        frames.append(row)
        return row["delay"]

    def sequence(owner, path, ref):
        node = resolve(ref)
        if isinstance(node,cms.WzCanvasProperty):
            frame(owner,path,ref,"",0)
            data["tracks"][owner+"/"+path] = dict(count=1,ms=None,static=True)
            return
        ids = sorted(int(k) for k in keys(node) if k.isdecimal())
        require(ids,owner+"/"+path)
        if not isinstance(resolve(node.get(str(ids[0]))),cms.WzCanvasProperty):
            for i in ids:
                sequence(owner,path+"/"+str(i),node.get(str(i)))
            return
        require(ids == list(range(ids[0],ids[-1]+1)),path)
        elapsed = 0
        for i in ids:
            delay = frame(owner,path,node.get(str(i)),i,elapsed)
            elapsed = elapsed+delay if elapsed is not None and delay is not None else None
        flags = {p.name:p.value for p in node.children() if not p.name.isdecimal()}
        data["tracks"][owner+"/"+path] = dict(count=len(ids),ms=elapsed,**flags)

    def trails(owner, path, ref):
        for action in keys(ref):
            node = resolve(ref.get(action))
            info = properties(node)
            for index in (k for k in keys(node) if k.isdecimal()):
                boxes.append(dict(owner=owner,branch=path,action=action,bodyFrame=int(index),
                                  left=info["lt"][0],top=info["lt"][1],right=info["rb"][0],bottom=info["rb"][1]))
                sequence(owner,path+"/"+action+"/"+index,node.get(index))

    for key in ACTIVE+CONTROL:
        root = skills[key[:-4]+".img"].parse().get("skill").get(key)
        ranks = tree(root.get("level"))
        rank = len(ranks)
        text = properties(names.get(key))
        meta = {k:tree(root.get(k)) for k in ("action","req","prepare","finalAttack") if root.get(k)}
        record = dict(name=text["name"],rank=rank,level=ranks[str(rank)],keys=keys(root),**meta)
        if key not in ACTIVE:
            data["references"][key] = record
            continue
        data["skills"][key] = record
        for i in range(1,rank+1):
            level = ranks[str(i)]
            row = dict(id=key,rank=i)
            for k in "damage prop range mobCount attackCount time x y z mpCon hpCon mad lt rb hs".split():
                row[k] = level.get(k)
            require(not set(level)-set(row),f"{key} {i} {set(level)-set(row)}")
            levels.append(dict(**row,text=text[level["hs"]].replace("\n",r"\n")))
        for branch in ("effect","hit","mob","icon","iconMouseOver","iconDisabled"):
            if root.get(branch):
                sequence(key,branch,root.get(branch))
        if root.get("CharLevel"):
            for lv in root.get("CharLevel").children():
                for branch in keys(lv):
                    sequence(key,"CharLevel/"+lv.name+"/"+branch,lv.get(branch))
        if root.get("afterimage"):
            trails(key,"afterimage/mace",root.get("afterimage").get("mace"))
        for cue in keys(voices.get(key)):
            data["sounds"][key+"/"+cue] = measure_sound(codec,voices.get(key).get(cue))

    mace = char["Afterimage/mace.img"].parse()
    for group in keys(mace):
        if group == "charge":
            for variant in keys(mace.get(group)):
                trails("mace","charge/"+variant,mace.get(group).get(variant))
        else:
            trails("mace",group,mace.get(group))
    data["sounds"]["mace/Attack"] = measure_sound(codec,snd["Weapon.img"].parse().get("mace").get("Attack"))
    catch = effect["BasicEff.img"].parse().get("Catch")
    for name in ("Success","Fail"):
        sequence("Catch",name,catch.get(name))
    body = body_frames(char["00002000.img"].parse(),["alert4","blast","dash",*keys(mace.get("0"))])
    data["body"] = body
    items = [char[path].parse() for path in [WEAPON,SHIELD]]
    for name,rows in sorted(body.items()):
        elapsed = 0
        for i,row in enumerate(rows):
            alias = row.get("action",name)
            frame_id = str(row.get("frame",i))
            present = [bool(item.get(alias) and item.get(alias).get(frame_id)) for item in items]
            require(all(present),f"missing equipment frame for {name} {i}")
            actions.append(dict(action=name,index=i,rawDelay=row["delay"],startMs=elapsed,
                                resolved=alias,resolvedFrame=frame_id,move=row.get("move"),
                                weapon=present[0],shield=present[1]))
            elapsed += abs(row["delay"])
    require(data["skills"]["1220010"]["req"]=={"1211002":30},"wrong passive")
    require(not any(k.startswith("1220010/") for k in data["sounds"]),"unexpected passive sound")
    return data, {"levels.csv":levels,"frames.csv":frames,"actions.csv":actions,"boxes.csv":boxes}
