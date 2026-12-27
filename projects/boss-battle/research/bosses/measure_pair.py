"""Rebuild both sets of tables and schematic plots from the research JSON, without WZ."""
import json
import sys
from itertools import product, combinations_with_replacement
from pathlib import Path

HERE = Path(__file__).resolve().parent
MIB = 2**20
NA = "—"


def load(folder, key):
    return json.loads((HERE / folder / f"{key}.json").read_text(encoding="utf8"))


def frames(d):
    return [d[k] for k in d if k.isdecimal()]


def cols(d, fields):
    return [d.get(key, NA) for key in fields.split()]


def props(d):
    return " ".join(f"{k}={v}" for k, v in d.items() if not k.isdecimal() and not isinstance(v, dict)) or NA


def box(f):
    return f"{f['lt']}..{f['rb']}" if "lt" in f else NA


def span(rows):
    b = [f for f in rows if "lt" in f]
    if not b:
        return NA
    return box(dict(lt=[min(f["lt"][i] for f in b) for i in (0, 1)],
                    rb=[max(f["rb"][i] for f in b) for i in (0, 1)]))


def length(fs):
    known = sum(f.get("delay", 0) for f in fs)
    missing = sum("delay" not in f for f in fs)
    return f"{known} + ?×{missing}" if missing else str(known)


def gaps(fs, key):
    runs = []
    for i, f in enumerate(fs):
        if key not in f:
            if runs and i == runs[-1][-1] + 1:
                runs[-1].append(i)
            else:
                runs.append([i])
    return ", ".join(str(r[0]) if len(r) == 1 else f"{r[0]}–{r[-1]}" for r in runs) or NA


def images(d):
    if isinstance(d, dict):
        if "canvas" in d:
            yield d["canvas"]
        for v in d.values():
            yield from images(v)


def metric(name, items):
    rows = list(items)
    unique = list({(p["w"], p["h"], p["rgba"]): p for p in rows}.values())
    out = [name, len(rows), len(unique)]
    for fn in (lambda p: 4*p["w"]*p["h"], lambda p: p["png"]):
        for group in [rows, unique]:
            out.append(f"{sum(map(fn, group))/MIB:.3f}")
    return out


def save(folder, file, lines):
    path = HERE / folder / file
    text = "\n".join(lines) + "\n"
    if "--write" in sys.argv:
        path.write_text(text, encoding="utf8", newline="\n")
    else:
        assert path.read_text(encoding="utf8") == text, path
    print(folder, file, "OK")


def report(folder, name):
    scene, skills = (load(folder, k) for k in ("field", "skills"))
    mains = {p.stem: load(folder, p.stem) for p in sorted((HERE / folder).glob("8*.json"))}
    mobs = mains | skills["summons"]
    out = [f"# {name} · CMS079 实测表", "",
           "[主报告](RESEARCH.md) · [战斗](COMBAT.md) · [空间](GEOMETRY.md) · [预算](RESOURCE-BUDGET.md) · [重算](../measure_pair.py)",
           "", "时间以 ms 计，技能等级保留原单位。— 为无值或无缺口。?×n 指有 n 帧未写 delay，已知部分之和不能直接当总时长。帧序号从 0 起。"]

    def table(title, keys, rows):
        out.extend(["", "## " + title, "", "| " + keys + " |", "|" + "---|" * (keys.count("|")+1)])
        for row in rows:
            assert len(row) == keys.count("|")+1, row
            out.append("| " + " | ".join(map(str, row)) + " |")

    stats, flags, stand, poses, attacks, bindings, tracks, spells, sound, sizes = ([] for _ in range(10))
    total, bodies, fx, base, main, calls = [], [], [], [], [], []

    def track(key, path, t):
        fs = frames(t)
        if not fs:
            return
        if "canvas" in fs[0]:
            tracks.append([key, path, len(fs), length(fs), gaps(fs, "delay"), props(t)])
        else:
            for j, sub in enumerate(fs):
                track(key, f"{path}/{j}", sub)

    def clips(key, d):
        for k, clip in d.items():
            sound.append([key, k, clip.get("uol", NA), clip["format"], clip["bytes"], clip["sha256"][:12]])

    candidates = {}
    for sid, data in mobs.items():
        obj = data["mob"]
        info = obj["info"]
        link = sid + ".json" if sid in mains else "skills.json"
        stats.append([f"[{sid}]({link})", data["name"], *cols(info, "level maxHP maxMP hpRecovery mpRecovery PADamage MADamage PDDamage MDDamage acc eva exp")])
        flags.append([sid, *cols(info, "boss bodyAttack firstAttack noFlip speed flySpeed pushed elemAttr undead noregen hpTagColor hpTagBgcolor"),
                      frames(info.get("revive", {})) or props(info.get("selfDestruction", {}))])
        first = obj["stand"]["0"]
        stand.append([sid, first.get("origin", NA), box(first), " / ".join(map(box, frames(first.get("rect", {})))) or NA,
                      first.get("head", NA)])
        clips(sid, data["sounds"])
        for i, ref in enumerate(frames(info.get("skill", {}))):
            bindings.append([sid, i, f"{ref['skill']}/{ref['level']}", "skill"+str(ref["action"]), ref.get("effectAfter", NA)])
        basic, normal, skill, extra, primary, groups = [], [], [], [], [], []
        for a, t in obj.items():
            if a == "info":
                continue
            fs = frames(t)
            poses.append([sid, a, len(fs), length(fs), gaps(fs, "delay"), gaps(fs, "lt"), gaps(fs, "head"),
                          sum("rect" in f for f in fs), span(fs), span([b for f in fs for b in frames(f.get("rect", {}))])])
            body = [f["canvas"] for f in fs]
            bodies.extend(body)
            if a.startswith("attack"):
                normal.extend(body)
                spec = t["info"]
                attacks.append([sid, a, length(fs), props(spec), props(spec.get("range", {})),
                                props(spec.get("effect0", {}))])
                for sub, value in spec.items():
                    if isinstance(value, dict):
                        track(f"{sid}/{a}", sub, value)
                aux = list(images(spec))
                extra.extend(aux)
                primary.extend(p for part in ("effect", "hit") for p in images(spec.get(part, {})))
                groups.extend([metric(f"{sid} {a} 身体", body), metric(f"{sid} {a} 主 effect", images(spec.get("effect", {}))),
                               metric(f"{sid} {a} 整招含全部子轨", body+aux)])
            elif a.startswith("skill"):
                skill.extend(body)
            else:
                basic.extend(body)
        all_tracks = basic+normal+skill+extra
        if "skill4" in obj:
            candidates[sid] = {
                a: [f["canvas"] for f in frames(t)] + list(images(t.get("info", {}).get("effect", {})))
                for a, t in obj.items() if a.startswith(("attack", "skill"))
            }
        sizes.extend([metric(sid+" 基础", basic), metric(sid+" 基础及普攻身体", basic+normal),
                      metric(sid+" 再加主 effect、hit", basic+normal+primary), metric(sid+" 技能姿势", skill),
                      metric(sid+" 全动作", all_tracks)])
        sizes.extend(groups)
        total.extend(all_tracks)
        (main if sid in mains else calls).extend(all_tracks)
        base.extend(basic)
        fx.extend(extra)
    for key, rule in skills["levels"].items():
        summoned = frames(rule)
        spells.append([key, *cols(rule, "hp interval time mpCon prop x y"), box(rule),
                       f"{summoned[0]} ×{len(summoned)}" if summoned else NA, *cols(rule, "limit summonEffect")])
        for sub, value in rule.items():
            if isinstance(value, dict):
                track(key, sub, value)
    if "clock" in scene:
        clock = scene["clock"]
        for key, t in [("0", clock["0"]), ("0/hit", clock["0"]["hit"]), ("1", clock["1"])]:
            track("2201004", key, t)
    clips("地图或事件候选", scene["music"])
    clips("机关", scene.get("reactorSounds", {}))
    table("属性", "ID | 名称 | Lv | HP | MP | 回 HP | 回 MP | 物攻 | 魔攻 | 物防 | 魔防 | 命中 | 回避 | 经验", stats)
    table("行为字段", "ID | boss | 接触 | 先攻 | noFlip | speed | flySpeed | pushed | 属性 | undead | noregen | 条色 | 底色 | revive 或自毁", flags)
    table("站立首帧", "ID | origin | 主框 | 附框 | head", stand)
    table("各姿势覆盖范围", "ID | 动作 | 帧 | 总长 | 缺 delay | 缺 lt | 缺 head | 有附框帧数 | 主框包络 | 附框包络", poses)
    out.extend(["", "包络取所有存在的框的四个极值，不能拿它代替任一帧实际判定。原始图像摘要、逐帧 origin、rect 与 UOL 见各模板 JSON。"])
    table("普通攻击原字段", "ID | 动作 | 身体总长 | info 标量 | range | effect0 父参数", attacks)
    table("主动绑定", "ID | 序号 | 技能/等级 | 姿势 | effectAfter", bindings)
    table("MobSkill 等级", "键 | hp | interval | time | mpCon | prop | x | y | 范围 | 召唤 | limit | summonEffect", spells)
    table("附属轨道", "来源 | 路径 | 帧 | 总长 | 缺 delay | 轨道标量", tracks)
    table("声音条目", "来源 | 名称 | UOL | 类型 | 字节 | SHA-256 前 12 位", sound)
    out.extend(["", "同名和异名引用都逐条列出。完整摘要见各模板、[技能与召唤](skills.json)和[场景](field.json)。只统计条目，不推断触发时点。"])
    magic, reactor = list(images(skills["levels"])), list(images(scene.get("clock", {})))
    for key, group in [("主目标全动作", main), ("召唤物全动作", calls), ("全部基础", base), ("全部身体", bodies),
                       ("普攻子轨", fx), ("全部 Mob 动作", total), ("MobSkill", magic), ("机关", reactor),
                       ("本场动作、技能及机关", total+magic+reactor)]:
        sizes.append(metric(key, group))
    table("图像开销 · MiB", "组合 | 引用 | 唯一 | RGBA 逐条 | RGBA 去重 | PNG 逐条 | PNG 去重", sizes)
    out.extend(["", "基础含非 attack / skill 的身体。各组合单独按宽、高、解码 RGBA 摘要去重。全动作排除 info/default。空组为 0。PNG 是内存重编码读数。去重值只描述相同像素的理论下界。"])
    peaks = []
    for count in (1, 2):
        choices = [combinations_with_replacement(d, count) for d in candidates.values()]
        def cost(combo):
            rows = [p for d, names in zip(candidates.values(), combo) for a in names for p in d[a]]
            return metric(" / ".join("+".join(names) for names in combo), rows)
        best = max(map(cost, product(*choices)), key=lambda row: float(row[4]))
        peaks.append([count, *best])
    table("各主施法者同时保有一招或两招的最大去重组合 · MiB",
          "每方招数 | 组合 | 引用 | 唯一 | RGBA 逐条 | RGBA 去重 | PNG 逐条 | PNG 去重", peaks)
    out.extend(["", "只取技能身体或普攻身体与主 effect，按主施法者 ID 升序。允许同招重复，枚举各方组合的笛卡尔积。忽略常驻、预警、附加效果和宿主开销。"])
    save(folder, "MEASUREMENTS.md", out)
    plot(folder, scene, mains)
    return total, magic+reactor, sound


def plot(folder, scene, mains):
    tower = "clock" in scene
    info = scene["info"]
    l, t, r, b = cols(info, "VRLeft VRTop VRRight VRBottom")
    W, H = r-l+160, b-t+200
    items = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="{l-80} {t-94} {W} {H}">',
        '<title>079 footholds and candidate receiver positions in world coordinates</title>',
        f'<rect x="{l-80}" y="{t-94}" width="{W}" height="{H}" fill="#f8fafc"/>',
        '<g font-family="Consolas, monospace" font-size="17" fill="#36445b">',
        f'<text x="{l}" y="{t-49}" font-size="24" font-weight="bold">CMS079 / {220080001 if tower else 230040420}   STAND 0   /   world px</text>']

    def line(x, y, x2, y2, color, width=1):
        items.append(f'<path d="M{x} {y} L{x2} {y2}" stroke="{color}" stroke-width="{width}"/>')

    def dot(x, y, label, color="#be4615", dx=8, dy=-14):
        items.append(f'<circle cx="{x}" cy="{y}" r="6" fill="{color}"/>')
        items.append(f'<text x="{x+dx}" y="{y+dy}" fill="{color}" font-weight="bold">{label}</text>')

    def rect(x, y, a, z, color):
        items.append(f'<rect x="{x}" y="{y}" width="{a-x}" height="{z-y}" fill="{color}" fill-opacity=".13" stroke="{color}" stroke-width="2"/>')

    for x in range((l+99)//100*100, r+1, 100):
        line(x, t, x, b, "#dae2ec")
        items.append(f'<text x="{x}" y="{b+28}" text-anchor="middle">{x}</text>')
    for y in range((t+99)//100*100, b+1, 100):
        line(l, y, r, y, "#dae2ec")
        items.append(f'<text x="{l-12}" y="{y+5}" text-anchor="end">{y}</text>')
    for groups in scene["foothold"].values():
        for segments in groups.values():
            for f in segments.values():
                line(f["x1"], max(t, f["y1"]), f["x2"], max(t, f["y2"]), "#253c55", 4)
    for rope in scene["ladderRope"].values():
        line(rope["x"], rope["y1"], rope["x"], rope["y2"], "#ae6e18", 4)
    for portal in scene["portal"].values():
        if portal["pn"] != "sp":
            dot(portal["x"], portal["y"], portal["pn"])
    anchors = [("8500000", -410, -387)] if tower else [(s["id"], s["x"], s["cy"]) for s in scene["life"].values()]
    for sid, x, y in anchors:
        f = mains[sid]["mob"]["stand"]["0"]
        u, v = f["lt"]
        w, h = f["rb"]
        rect(x+u, y+v, x+w, y+h, "#087f78")
        items.append(f'<text x="{x+(u+w)/2}" y="{y+(h+v)/2}" text-anchor="middle" fill="#075d56">{sid}</text>')
        dot(x, y, f"({x},{y})", "#075d56", -48, 49)
    if tower:
        dot(-524, -584, "FH6", "#1f5cb6", -40)
        dot(-181, -439, "2201004")
        rect(-128, -558, -120, -523, "#be4615")
    else:
        rect(-202, 18, -82, 168, "#1f5cb6")
        dot(-142, 168, "hit -142", "#1f5cb6", -40, 49)
        dot(28, 168, "sample 28", "#be4615", -10, 49)
    items.append(f'<text x="{l}" y="{b+75}">Navy: foothold    Gold: rope    Teal: main receiver    Blue: test case    Orange: map or sample point</text>')
    items.extend(["</g>", "</svg>"])
    save(folder, "geometry.svg", items)


if __name__ == "__main__":
    a, b, s = report("papulatus", "闹钟")
    c, d, t = report("pianus", "鱼王")
    print(metric("Mob", a+c))
    print(metric("Plus MobSkill and reactor", a+b+c+d))
    for group in (s, t, s+t):
        print(len(group), sum({row[-1]: row[-2] for row in group}.values()))
