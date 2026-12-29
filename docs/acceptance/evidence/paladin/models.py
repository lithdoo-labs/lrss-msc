"""Design fixtures and timing hypotheses. This file is not a runtime or an original server."""
from extract_presets import require

# Ordered by the requested button cycle. The animation numbers use a different order.
CYCLE = [("off",None,0),("F","1211004",2),("I","1211006",1),("L","1211008",3),("H","1221004",5)]
BRANCH = {"F":"Use2","I":"Use3","L":"Use4","H":"Use5"}
GROUP, STRONG, BLOW, ADV, BLAST, MAGNET = "1001005","1001004","1211002","1220010","1221009","1221001"


def magnet_steps(data):
    out = []
    max_targets = data["skills"][MAGNET]["level"]["mobCount"]
    for elapsed in sorted({0,1,29,30,31,999,1001,1999,2000,10000,*range(0,1020,20),199,399,599,799}):
        held = max(30,min(1000,elapsed))
        cap = 1+(max_targets-1)*held//1000
        require(cap==min(6,1+elapsed//200),"unexpected magnet threshold")
        out.append(dict(elapsedMs=elapsed,clampedMs=held,targetLimit=cap,
                        range=data["skills"][MAGNET]["level"]["range"],nextStartWaitMs=max(0,2000-elapsed)))
    return out


def skills_for(state):
    return (GROUP,STRONG) if state==0 else (BLOW,BLAST)


def controls(data):
    # Expected behavior only, including remaining in the same state across the original timeout.
    rows=[]
    for index,(mode,source,fx) in enumerate(CYCLE):
        lb,rb=skills_for(index)
        next_mode,next_id,_=CYCLE[(index+1)%len(CYCLE)]
        original = data["skills"][source]["level"]["time"] if source else None
        for key in ("LB","RB","V","X"):
            which=dict(LB=lb,RB=rb,V=next_id or "clear",X=MAGNET)[key]
            rows.append(dict(before=mode,button=key,id=which,after=next_mode if key=="V" else mode,
                             fx=fx if key in ("LB","RB") else None,repeat=key in ("LB","RB"),
                             edge="release" if key=="X" else "press",originalSeconds=original,
                             timeoutMs=None,after600s=next_mode if key=="V" else mode))
    require(len(rows)==20 and {r["id"] for r in rows}==set(data["skills"])-{ADV}|{"clear"},"binding coverage")
    return rows


def factors(data):
    """Historical comparison only. Neither product scales Paladin damage by these values."""
    result = []
    for mode,source,_ in CYCLE[1:]:
        coeff = data["skills"][source]["level"]["damage"]
        for id,power in [(BLOW,ADV),(BLAST,BLAST)]:
            damage = data["skills"][power]["level"]["damage"]
            for code,f in enumerate((2,0,1,3)):
                # Half-units avoid rounding the illustrative inputs of 100 and 200.
                factor = damage*coeff*f
                result.append(dict(element=mode,charge=source,chargePercent=coeff,attack=id,
                    attackPercent=damage,resistanceCode=code,effectivePercent=factor/200,
                    base100=factor//200,base200=factor//100))
    require(max(r["base200"] for r in result)==2310,"historical comparison drift")
    return result


def timings(data):
    tracks=data["tracks"]
    rows=[]
    def duration(name):
        return sum(abs(f["delay"]) for f in data["body"][name])
    def row(id, mode, action, lead, effect, hit="", cue="Use", targets=1):
        lock=duration(action) if action else None
        release=lead if not action else sum(max(0,-f["delay"]) for f in data["body"][action]) or lock-abs(data["body"][action][-1]["delay"])
        sound=data["sounds"][id+"/"+cue]
        delay=0 if not hit else min(280,70*(targets-1))
        hit_ms=tracks[id+"/"+hit]["ms"] if hit else None
        fx=tracks[id+"/"+effect]["ms"]
        tick=lambda n:(n+19)//20*20
        rows.append(dict(id=id,mode=mode,action=action or "release X",lockMs=lock,
                         releaseMs=release,firstTick=tick(release),lastTick=tick(release+delay),
                         effect=effect,fxEnd=fx,hit=hit,hitEnd=release+delay+hit_ms if hit else None,
                         cue=cue,peakMs=sound["peakMs"],audioMs=sound["durationMs"]))
    for action in ("swingO1","swingO2","swingO3","stabO1","stabO2"):
        row(GROUP,"off",action,None,"effect","hit/0",targets=6)
        row(STRONG,"off",action,None,"effect","hit/0")
        for mode,source,branch in CYCLE[1:]:
            row(BLOW,mode,action,None,"effect/"+str(branch),"hit/0/"+str(branch),targets=6)
    for mode,source,branch in CYCLE[1:]:
        row(source,mode,"alert4",None,"effect")
        row(BLAST,mode,"blast",None,"effect/"+str(branch),"hit/0/"+str(branch),BRANCH[mode])
    row(MAGNET,"all",None,0,"effect")
    return rows
