"""Render the measured points as a static technical figure, without game assets."""
import csv
from collections import defaultdict


def trajectory_svg(data):
    cases = defaultdict(list)
    for row in csv.DictReader(data.splitlines()):
        if row["visible"] == "1":
            cases[row["case"]].append((int(row["ms"]), int(row["centerY"]), int(row["alpha255"])))
    ink, muted, rule = "#132e42", "#455e70", "#dbe5ea"
    teal, orange, indigo = "#00796b", "#ba5115", "#4e53a7"
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 750" width="1200" height="750" role="img">',
        '<title>掉落和拾取的时间、纵坐标与透明度</title>',
        '<desc>OpenMS 固定输入样例与 079 铜币画布坐标示意。向下为正。两段时间各自从零开始。</desc>',
        '<rect width="1200" height="750" fill="#f5f8fa"/>',
        '<g font-family="Microsoft YaHei, Noto Sans CJK SC, sans-serif">',
        '<rect x="24" y="85" width="767" height="638" fill="white" rx="14"/>',
        '<rect x="806" y="85" width="370" height="638" fill="white" rx="14"/>'
    ]

    def label(x, y, text, size=15, color=muted, weight=400, anchor="start"):
        parts.append(f'<text x="{x:g}" y="{y:g}" font-size="{size}" fill="{color}" '
                     f'font-weight="{weight}" text-anchor="{anchor}">{text}</text>')

    def line(x, y, u, v, color=rule, w=1):
        parts.append(f'<path d="M{x:g} {y:g}L{u:g} {v:g}" stroke="{color}" stroke-width="{w}"/>')

    def dot(x, y, color, r=4):
        parts.append(f'<circle cx="{x:g}" cy="{y:g}" r="{r}" fill="{color}"/>')

    def curve(key, color, xy):
        values = [xy(*row) for row in cases[key]]
        points = " ".join(f"{x:.2f},{y:.2f}" for x, y in values)
        parts.append(f'<polyline points="{points}" stroke="{color}" stroke-width="3" fill="none"/>')
        for x, y in values:
            dot(x, y, color, 2.4)

    label(36, 43, "MSC   /   掉落与拾取轨迹", 26, ink, 700)
    label(37, 68, "OpenMS 07994de 模块采样  ·  每点 30 ms  ·  纵坐标向下增大  ·  右侧为坐标示意", 15)
    label(53, 124, "从生成到落地", 20, ink, 700)
    label(257, 124, "同高铜币", 16, teal, 600)
    label(365, 124, "低台钞票", 16, orange, 600)
    label(502, 124, "中心 Y（px）", 15)
    for y in (0, 50, 100, 150):
        line(96, 153+y, 746, 153+y)
        label(82, 158+y, y, anchor="end")
    for t in (0, 300, 600, 900, 1200, 1500):
        x = 96+t*650/1500
        line(x, 153, x, 334)
        label(x, 353, t, anchor="middle")
    for key, color in [("note-down", orange), ("copper-flat", teal)]:
        curve(key, color, lambda t, y, a: (96+t*650/1500, 153+y))
    label(122, 282, "30 ms 可见、起音", 14, teal)
    label(560, 244, "1050 ms 落地", 14, teal)
    label(500, 312, "1200 ms", 14, orange)
    label(535, 380, "生成后时间（ms）")
    line(52, 396, 763, 396)
    label(53, 432, "拾取后飞向角色", 20, ink, 700)
    label(257, 432, "静止", 16, teal, 600)
    label(336, 432, "360 ms 移动并改变高度", 16, indigo, 600)
    label(600, 432, "中心 Y（px）")
    for y in (40, 60, 80, 100):
        line(96, 461+(y-40)*2, 744, 461+(y-40)*2)
        label(82, 466+(y-40)*2, y, anchor="end")
    for t in (0, 180, 360, 540, 720):
        x = 96+t*.9
        line(x, 461, x, 610)
        label(x, 633, t, anchor="middle")
    for key, color in [("pickup-still", teal), ("pickup-moving", indigo)]:
        curve(key, color, lambda t, y, a: (96+t*.9, 461+(y-40)*2))
    line(726, 461, 726, 610, orange, 1.5)
    label(582, 477, "700 ms 结束", 14, orange)
    label(54, 670, "前 420 ms 不透明。690 ms 时透明度为 70 / 255，下一次 30 ms 采样已移除。", 15, ink)
    label(535, 700, "拾取后时间（ms）")
    label(832, 124, "铜币首帧的三个坐标", 20, ink, 700)
    label(832, 154, "079 画布 23 × 24 px，示意放大 7 倍")
    parts.append('<rect x="887" y="195" width="161" height="168" fill="#e5f4f1" stroke="#91c7bd"/>')
    label(886, 185, "左上 (89, 96)", 14)
    line(964, 195, 964, 363)
    line(887, 279, 1048, 279)
    line(837, 363, 1144, 363, muted)
    for x,y,name,color in [(964,279,"中心",teal),(964,363,"地面",ink),(852,391,"原点",orange)]:
        dot(x,y,color,5)
        label(x+11, y-8, name, 15, color, 600)
    label(833, 428, "地面 (100, 120)   ·   中心 (100, 108)", 15, ink)
    label(833, 454, "按原图 origin 标出的原点 (84, 124)", 15, ink)
    line(832, 484, 1149, 484)
    label(832, 522, "同一场景连续出现三件", 19, ink, 700)
    label(832, 551, "参考实现只在间隔大于 300 ms 时重播")
    line(855, 593, 1140, 593, muted)
    for x,y,t,color in [(860,581,30,teal),(1100,581,330,orange),(1124,627,360,teal)]:
        dot(x,593,color,5)
        label(x,y,t,14,color,600,"middle")
    label(832, 658, "30、360 ms 起音   ·   330 ms 静音", 15, ink)
    label(832, 687, "声音试验与左图分别计时", 14)
    return "\n".join(parts + ["</g>", "</svg>", ""])
