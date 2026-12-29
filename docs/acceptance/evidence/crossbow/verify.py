"""Recheck original-source tables, the historical study and the integrated mechanics.

--write refreshes the source tables and implemented.json. The pre-integration
project.json and its timeline.svg remain frozen even during an update.
"""
import argparse
import json
from pathlib import Path
import os
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]


def timeline():
    project = json.loads((HERE / "project.json").read_text(encoding="utf8"))
    cms = json.loads((HERE / "cms079.json").read_text(encoding="utf8"))
    current, candidate = project["current"], project["candidateOnly"]
    start, scale = 222, .42
    ink, quiet, blue, purple, teal = "#172c44", "#496478", "#247ab5", "#8c448a", "#087669"
    body, event = "#c6e4fb", "#e1c2e3"
    doc = ['<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="632" viewBox="0 0 1200 632" role="img" aria-labelledby="title description">',
           '<title id="title">箭神四技候选时序</title>',
           '<desc id="description">每行独立计时。身体、攻击判定与特效分开。毫秒为未经定步取整的候选值。</desc>',
           '<rect width="1200" height="632" rx="16" fill="#f6f9fc"/>',
           '<g font-family="Microsoft YaHei, Noto Sans CJK SC, sans-serif">']

    def label(x, y, value, color=ink, size=16, weight=400, anchor="start"):
        doc.append(f'<text x="{x:g}" y="{y}" font-size="{size}" fill="{color}" text-anchor="{anchor}" font-weight="{weight}">{value}</text>')

    def rect(x, y, w, h, c):
        doc.append(f'<rect x="{x:g}" y="{y}" width="{w:g}" height="{h}" rx="5" fill="{c}"/>')

    def pin(t, y, title, color, dx=0):
        x = start + t * scale
        doc.append(f'<path d="M{x:g} {y-3}v32" stroke="{color}" stroke-width="2.5"/>')
        if title:
            label(x+dx, y-10, title, color, 15, 600, "middle")

    label(32, 46, "箭神  /  四技候选时序", size=27, weight=700)
    label(32, 78, "逐行从不同事件起算  ·  原始毫秒，未向上取整到 20 ms  ·  非同版录像测量", quiet)
    for x, color, name in [(775, body, "身体 / 本体"), (915, event, "蓄力准备"), (1040, teal, "判定候选")]:
        rect(x, 31, 18, 16, color)
        label(x+26, 45, name, quiet, 15)
    for i in range(0, 2001, 250):
        x = start + i*scale
        label(x, 115, str(i), quiet, 14, 500, "middle")
        doc.append(f'<path d="M{x:g} 126V560" stroke="#d6e2eb" stroke-dasharray="3 4"/>')
    label(1102, 115, "ms", quiet, 14)
    for y, name, origin, length, fill in [
            (166, "Q   升龙弩", "从按下计", current["duration"], body),
            (252, "E   寒冰箭", "从按下计 · 首体 x=260", current["duration"], body),
            (338, "X   按住穿透箭", "从按下计 · 不自动射", 2000, event),
            (424, "X   放开穿透箭", "从松开计 · 首体 x=260", current["duration"], body),
            (510, "V   冰凤凰", "从鸟开始攻击计", cms["skills"]["3221005"]["clips"]["summon/attack1"]["totalMs"], body)]:
        label(32, y+14, name, ink, 18, 700)
        label(32, y+37, origin, quiet, 14)
        rect(start, y, length*scale, 25, fill)
    release = current["release"]["raw"]
    for y in (166, 252):
        pin(release, y, f"出手 {release}", blue)
        label(start+10, y+18, f'shoot2   {current["duration"]} ms', ink, 14)
    hit = candidate["rise"]["raw"]
    pin(hit, 166, f"六体同刻 {hit}", teal)
    label(start+hit*scale+15, 184, "每只脚底单独上冲", quiet, 14)
    first, *rest = [v["raw"] for v in candidate["iceAt260"]]
    pin(first, 252, f"首体 {first}", teal, -27)
    for t in rest:
        pin(t, 252, "", teal)
    label(start+rest[0]*scale, 242, f"副体 {rest[0]} 至 {rest[-1]}", teal, 15, 600)
    for t, cap in candidate["pierceCapacity"]:
        if t%400 == 0 and t<=2000:
            pin(t, 338, f"{cap} 体", purple, 0 if t else 15)
    label(start+12, 356, "只改变可穿透数量", ink, 14)
    label(start+1200*scale+10, 356, "准备动画结束", ink, 14)
    delay = candidate["pierceOrigins"]["substituteBall"]["raw"]
    arrival = delay + int((260-current["start"])*1.5)
    pin(delay, 424, f"ball.delay {delay}", purple)
    pin(arrival, 424, f"到达 {arrival}", teal)
    label(start+current["duration"]*scale+16, 442, "身体仍为 820 ms   ·   对照组按 670 ms 出手", quiet, 14)
    after = cms["skills"]["3221005"]["clips"]["summon/attack1"]["metadata"]["info"]["attackAfter"]
    pin(after, 510, f"攻击点 {after}", blue, -42)
    pin(after+120, 510, f"四体 {after+120}", teal, 4)
    pin(after+200, 510, f"铺地 {after+200}", purple, 65)
    label(start+10, 528, "独立 attack1   1830 ms", ink, 14)
    label(32, 595, "X 的数量阶梯为产品建议。V 的攻击间隔另计，首轮最早在出场后 3020 ms 开始。", quiet, 16)
    return "\n".join(doc+["</g>", "</svg>", ""])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-root", type=Path, default=ROOT)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    source = ["--source-root", str(args.source_root.resolve())]
    write = ["--write"] if args.write else []
    python = [sys.executable, "-B", "-X", "utf8"]
    env = dict(os.environ, PYTHON=sys.executable, PYTHONDONTWRITEBYTECODE="1")
    for cmd in [
        [*python, HERE/"cms.py", *source, *write],
        [*python, HERE/"gms.py", *source, *write],
        [*python, HERE/"gr2d.py", *source],
        ["node", HERE/"openms.mjs", *source, *write],
        ["node", HERE/"project.mjs", *write],
    ]:
        subprocess.run(cmd, check=True, env=env, cwd=ROOT)
    svg = timeline()
    target = HERE/"timeline.svg"
    if target.read_text(encoding="utf8") != svg:
        raise SystemExit("pre-integration timeline.svg differs")
    print("Crossbow source, baseline and implementation checks complete.")


if __name__ == "__main__":
    main()
