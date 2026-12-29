"""Generate a timing diagram exclusively from measurement and model rows."""
from xml.etree import ElementTree as ET


def timeline(timing, magnet, data):
    root = ET.Element("svg", xmlns="http://www.w3.org/2000/svg", width="1060", height="645",
                      viewBox="0 0 1060 645", role="img")
    ET.SubElement(root, "title").text = "圣骑士满级动作与磁石蓄力的候选时序"
    ET.SubElement(root, "desc").text = "单位毫秒。每组重新从零起算。附魔无倒计时。磁石满蓄等待松开。"
    ET.SubElement(root, "style").text = ("text{font:14px 'Microsoft YaHei','Noto Sans CJK SC',sans-serif;"
                                        "font-variant-numeric:tabular-nums}.title{font-size:21px;font-weight:bold}"
                                        ".head{font-size:16px;font-weight:bold}.small{font-size:13px}")
    ink, muted = "#122f42", "#446073"
    blue, green, amber, purple = "#2c638f", "#006e62", "#a73e1c", "#74519b"

    def label(x, y, value, color=ink, cls="", anchor="start"):
        node = ET.SubElement(root,"text",{"x":str(x),"y":str(y),"fill":color,"class":cls,"text-anchor":anchor})
        node.text = str(value)

    def bar(x, y, width, height, color, radius=0):
        ET.SubElement(root, "rect", x=str(x), y=str(y), width=str(width), height=str(height),
                      rx=str(radius), fill=color)

    def axis(ms):
        return 205 + ms * 0.4

    def span(y, start, end, color, text):
        bar(axis(start), y, axis(end)-axis(start), 23, color, 4)
        label((axis(start)+axis(end))/2, y+17, text, "white", "small", "middle")

    bar(0,0,1060,645,"#f8fafc")
    label(26,35,"圣骑士   /   动作、命中与磁石蓄力",ink, "title")
    label(26,62,"满级单手钝器 · 攻速 6 · 每组独立从零起算 · 时间点为候选值，尚待 079 实机验证",muted)
    label(26,98,"时间  /  ms",muted,"head")
    for ms in range(0,2001,200):
        bar(axis(ms),108,1,465,"#d8e3ec")
        label(axis(ms),98,ms,muted,"small","middle")
    by_id = {(r["id"],r["mode"],r["action"]):r for r in timing}
    for y,title,key in [(118,"LB   圣属性攻击",("1211002","H","swingO1")),
                        (277,"RB   圣连环环破",("1221009","H","blast"))]:
        row = by_id[key]
        onset = row["releaseMs"]
        last = row["hitEnd"]-data["tracks"][row["id"]+"/"+row["hit"]]["ms"]
        label(26,y+18,title,ink,"head")
        label(26,y+47,"施放特效",muted)
        label(26,y+76,"命中特效覆盖",muted)
        label(26,y+105,"Use 音频与能量峰",muted)
        span(y,0,row["lockMs"],blue,f'身体动作  {row["lockMs"]}')
        span(y+29,0,row["fxEnd"],green,f'0 – {row["fxEnd"]}')
        span(y+58,onset,row["hitEnd"],amber,f'{onset} – {row["hitEnd"]}')
        span(y+87,0,row["audioMs"],purple,f'0 – {row["audioMs"]}')
        bar(axis(row["peakMs"])-1,y+87,2,23,"#fff5cd")
        msg = f'首目标 {onset}    末目标 {last}' if last != onset else f'单体一次  {onset}'
        label(26,y+132,msg,amber,"small")
        label(axis(600),y+132,f'音频峰值  {row["peakMs"]}',purple,"small")
    label(26,458,"X   磁石蓄力",ink,"head")
    label(26,488,"尝试目标上限",muted)
    label(26,528,"下次按下",muted)
    starts = {}
    for row in magnet:
        starts.setdefault(row["targetLimit"],row["elapsedMs"])
    gate = magnet[0]["nextStartWaitMs"]
    full = starts[max(starts)]
    for count,start in starts.items():
        end = starts.get(count+1,gate)
        span(470,start,end,green if count%2 else blue,f"{count} 只" if start!=full else "6 只   ·   蓄满后等松开")
    span(510,0,gate,muted,f'两次准备起点的候选间隔  {gate}    /    松开时只释放一次')
    label(205,562,"满级远边 400 像素，抵抗逐只判定。命中特效覆盖从首目标生效算到最后一组结束。",muted)
    bar(24,585,1012,42,"#e1f2ec",6)
    action = by_id[("1211004","F","alert4")]["lockMs"]
    label(40,612,f"V   无 → 火 → 冰 → 雷 → 圣 → 无      每次施法 {action} ms，解除无新动作锁。附魔状态本身不倒计时。",green,"head")
    ET.indent(root)
    return ET.tostring(root,encoding="unicode")+"\n"
