"""Read local research sources. Pass --write to regenerate the adjacent measurements only."""
import argparse
import csv
import io
import json
import math
import re
import subprocess
import sys
from contextlib import ExitStack
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
TRAVEL = ROOT / 'projects/world-travel'
PREVIOUS = HERE.parent / 'night-lord-ranged'
SECOND = HERE.parent / 'night-lord-projectiles'
sys.path.insert(0, str(ROOT / 'projects/shared/avatar-presets'))
from extract_presets import cms, digest, fixed_source, load, properties, require, body_frames
from extract_mages import audio, tree


def read_csv(path):
    return list(csv.DictReader(path.read_text(encoding='utf8').splitlines()))


def as_csv(rows):
    stream = io.StringIO()
    writer = csv.DictWriter(stream, fieldnames=list(rows[0]), lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
    return stream.getvalue()


def check_sources(ref, commits):
    for folder, commit in commits.items():
        def git(*args):
            return subprocess.check_output(['git', '-C', str(ref / folder), *args], text=True).strip()
        require(git('rev-parse', 'HEAD') == commit and not git('status', '--porcelain'), folder)
    checks = read_csv(HERE / 'gms062.csv')
    lifted = ref / 'maplestory-v62-decomp/src/lifted/msmain'
    for number in sorted({row['chunk'] for row in checks}):
        lines = (lifted / f'chunk_{number}.c').read_text(encoding='utf8').splitlines()
        for row in checks:
            if row['chunk'] != number:
                continue
            line = lines[int(row['line'])-1]
            match = re.search(r'/\* ([0-9a-f]{8}) (.*?) \*/', line)
            require(match and match[1] == row['pc'], row['pc'])
            op = match[2].replace('dword ptr ', '').replace('qword ptr ', '').replace('0x', '')
            require(op == row['opcode'], row['pc'])
    dispatch = (TRAVEL / 'research/result/atlas/WAVE14-COMBAT-DISPATCH-SRC.txt').read_text(encoding='utf8')
    for n, token in [(254, '-0xd1c'), (637, '0x3ee1ab'), (641, '0x3c'), (642, '-0xbcc'),
                     (694, '00949552'), (698, '-0xbcc'), (703, '* 7'), (718, '-0xd10'),
                     (723, '-0xd04'), (750, '-0xf54'), (822, '-0xf54'), (850, '-0xbcc'),
                     (1107, '-0xc88'), (1108, '* 7'), (1223, '0069960d'), (1284, '-0xd1c')]:
        require(token in dispatch.splitlines()[n-1], 'dispatch line ' + str(n))
    slots = (TRAVEL/'research/result/map/MOTION-SLOT-NAMES.csv').read_text(encoding='utf8').splitlines()
    names = {int(row[0]):row[2] for row in list(csv.reader(slots))[1:] if row[0].isdecimal()}
    sample = {n:names[n] for n in [36,37,38,51,52,61,104,105]}
    require(list(sample.values()) == ['ladder','rope','dead','ladder2','rope2','avenger',
                                     'rapidfire','homing'], '079 action slots')
    return dict(checked062=len(checks), dispatch079Sha256LF=digest(dispatch.encode()), slots079=sample)


def keys(node):
    return [x.name for x in node.children()] if node else []


def inspect(parser, earlier, evidence):
    pins = load(TRAVEL / 'scripts/source-build/reviewed-pins.json')['parser']
    for path, sha in pins['files'].items():
        require(digest((parser / path).read_bytes()) == sha, path)
    cms.load_dependencies(parser)
    data = dict(references=earlier['references'], parserPin=pins['revision'], parserFilesChecked=len(pins['files']),
                **evidence, archives={}, special={})
    frames = []

    def sequence(path, node):
        summary = dict(count=0, z=tree(node.get('z')) if node.get('z') else None, delays=[])
        for index in sorted(filter(str.isdecimal, keys(node)), key=int):
            ref = node.get(index)
            art, status = cms.resolve_uol(ref)
            require(status == 'ok' and isinstance(art, cms.WzCanvasProperty), path)
            image = cms.decode_scaled_canvas(art, cms.decode_canvas).convert('RGBA')
            props = properties(art)
            require(int(index) == summary['count'], path + index)
            summary['count'] += 1
            delay = props.get('delay')
            if delay is not None:
                summary['delays'].append(delay)
            frames.append(dict(path=path, index=index, link=ref.value if ref is not art else '',
                               width=image.width, height=image.height, originX=props['origin'][0],
                               originY=props['origin'][1], delayMs=delay, z=props.get('z'),
                               maxAlpha=image.getchannel('A').getextrema()[1],
                               rgbaSha256=digest(image.tobytes())))
            if path == 'special/stand1' and index == '0':
                data['stand1TopColors'] = sorted(((n, rgba) for n, rgba in image.getcolors(65536)
                                                 if rgba[3] > 0), reverse=True)[:5]
        summary['durationMs'] = sum(summary['delays']) or None
        return summary

    key = '4111002'
    second = load(SECOND / 'cms079.json')
    require(second['dispatch079Sha256LF'] == data['dispatch079Sha256LF'], '079 dispatch')
    with ExitStack() as stack:
        books, char, string, sound = (fixed_source(stack, label, data['archives'])
                                      for label in ('Skill', 'Character', 'String', 'Sound'))
        for label, archive in data['archives'].items():
            require(archive == earlier['archives'][label], label)
        record = books['411.img'].parse().get('skill').get(key)
        names = string['Skill.img'].parse().get(key)
        voices = sound['Skill.img'].parse().get(key)
        data.update(fields=keys(record), action=tree(record.get('action')), levels=tree(record.get('level')),
                    labels=tree(names), soundKeys=keys(voices),
                    use=audio(cms.Codec(None, ['Sound']), voices.get('Use'), None))
        for name in ('effect', 'effect0'):
            data[name] = sequence(name, record.get(name))
        special = record.get('special')
        for name in keys(special):
            data['special'][name] = sequence('special/' + name, special.get(name))
        actions = keys(special) + ['avenger', 'darksight', 'ladder2', 'rope2']
        data['body'] = body_frames(char['00002000.img'].parse(), actions)
    poses = [f for f in frames if f['path'].startswith('special/')]
    data['counts'] = dict(poses=len(data['special']), indices=len(poses), uols=sum(bool(f['link']) for f in poses),
                          distinctPixels=len({(f['width'], f['height'], f['rgbaSha256']) for f in poses}))
    require(data['counts'] == dict(poses=34, indices=98, uols=9, distinctPixels=83), 'poses')
    require(len(data['levels']) == 30 and data['levels']['30']['y'] == 50, 'ratio')
    require(data['effect']['durationMs'] == 1500 and data['effect0']['durationMs'] == 935, 'cast')
    require(data['soundKeys'] == ['Use'] and data['special']['dead']['delays'] == [200,120,120], 'end')
    require(all(not row['delays'] for k, row in data['special'].items() if k != 'dead'), 'live delays')
    for name, rows in data['body'].items():
        for i, row in enumerate(rows):
            pose = row.get('action', name)
            require(row.get('frame', i) < data['special'][pose]['count'], f'{name} -> {pose}')
    data['skills'] = second['skills']
    data['speed4'] = {r['action']:r for r in read_csv(PREVIOUS/'timing.csv') if r['speed'] == '4'}
    return data, frames



def aim(rect, body):
    # 005C5BBC clips each disjoint axis to one pixel before taking the signed midpoint.
    def axis(a, b, lo, hi):
        a, b = min(a, hi-1), max(b, lo+1)
        return math.trunc((max(a, lo)+min(b, hi))/2)
    return tuple(axis(rect[k],rect[k+2],body[k],body[k+2]) for k in range(2))


def schedule(data):
    # Hypotheses to compare with captures. All positions in pixels, no game clock involved.
    rows = []
    for skill, action, label, xs, top, bottom, shadow in [
            ('4121007', 'swingO1', 'base', [265], 62, 82, False),
            ('4121007', 'swingO1', 'one', [265], 62, 82, True),
            ('4121007', 'swingO1', 'large', [265], 0, 150, True),
            ('4121007', 'swingO1', 'above', [265], 2, 22, True),
            ('4121007', 'swingO1', 'empty', [], 62, 82, True),
            ('4111005', 'avenger', 'base', [265], 62, 82, False),
            ('4111005', 'avenger', 'one', [265], 62, 82, True),
            ('4111005', 'avenger', 'three', [365,115,215], 62, 82, True),
            ('4111005', 'avenger', 'six', [115,165,215,265,315,365], 62, 82, True),
            ('4111005', 'avenger', 'seven', [365,165,315,115,265,215,90], 62, 82, True),
            ('4111005', 'avenger', 'empty', [], 62, 82, True)]:
        cfg = data['skills'][skill]
        multi = skill == '4111005'
        release = int(data['speed4'][action]['releaseMs'])
        n = cfg['level'].get('bulletCount', 1)
        require(n == (1 if multi else 3), skill)
        axis = (65,36,400,109) if multi else (65,72,400,73)
        aims = [aim(axis,(x-10,top,x+10,bottom)) for x in xs[:cfg['level'].get('mobCount',1)]]
        x,y = (400,72) if multi or not aims else aims[0]
        flight = math.trunc(math.hypot(x-65,y-72)*1.5)
        for facing in (1,-1):
            events = []

            def event(kind, at, i=None, target=None, px=None, py=None, flash=None, number=None,
                      voice='', duration=None):
                events.append(dict(skill=skill, case=label, facing=facing, event=kind, atMs=at,
                                   tick20Ms=math.ceil(at/20)*20, ordinal0=i, listSlot0=target,
                                   source=('shadow' if i>=n else 'actor') if i is not None else '',
                                   x=px*facing if px is not None else None, y=py, flashYIfDefault=flash,
                                   numberDy=number, soundCandidate=voice, durationMs=duration))
            event('accept',0,voice='Use',duration=cfg['effectMs'])
            event('unlock',int(data['speed4'][action]['lockMs']))
            for i in range(n*(2 if shadow else 1)):
                at = release+120*i
                dy = 7*(2*i+1-n)
                event('launch',at,i,px=65 if i<n else 35,py=72,duration=flight,
                      voice='Attack+Attack2?' if i==0 else 'Attack2?')
                event('flightEnd',at+flight,i,px=x,py=y+dy)
                for j,(hx,hy) in enumerate(aims):
                    due = at+math.trunc(abs(hx-65)*1.5)
                    event('feedback',due,i,j,hx,hy+dy,max(top,min(bottom,hy+dy)),-15-30*i,
                          'Damage?' if multi else 'Hit',None if multi else cfg['hitMs']['0'])
            rows.extend(sorted(events,key=lambda r:r['atMs']))

    def choose(label, kind, field='atMs', skill='4121007', facing=1):
        return [r[field] for r in rows if r['skill']==skill and r['case']==label
                and r['event']==kind and r['facing']==facing]

    require(choose('one','launch') == [393,513,633,753,873,993], 'release')
    require(choose('one','launch','x',facing=-1) == [-65]*3+[-35]*3, 'mirror')
    require(choose('one','flightEnd','y') == [58,72,86,100,114,128], 'spread')
    require(choose('one','feedback') == [693,813,933,1053,1173,1293], 'feedback')
    require(choose('one','feedback','flashYIfDefault') == [62,72,82,82,82,82], 'small')
    require(choose('large','feedback','flashYIfDefault') == choose('one','flightEnd','y'), 'large')
    require(choose('above','feedback')[3] == 1053 and choose('above','flightEnd')[3] == 1062, 'diagonal')
    require(choose('three','feedback',skill='4111005') == [704,824,854,974,1079,1199], 'distances')
    require(choose('six','flightEnd','y','4111005') == [72,86], 'two balls')
    require(len(choose('seven','feedback',skill='4111005')) == 12, 'target count')
    require(90 not in choose('seven','feedback','x','4111005'), 'target order')
    for skill in data['skills']:
        require(not choose('empty','feedback',skill=skill), 'empty')
        for k in ('launch','flightEnd','feedback'):
            base = choose('base',k,skill=skill)
            require(choose('one',k,skill=skill)[:len(base)] == base, k)
    return rows


def damage_samples(data):
    # No HP cap, fixed damage, or other modifiers. Gate results are inputs, not rolled here.
    rows = []
    for label, kind, parent, flags, gates in [
            ('triple','y',[101,206,315],[0,1,0],[1,1,1]),
            ('tiny','y',[0,1,2],[0,0,0],[1,1,1]),
            ('gated','y',[101,206,315],[0,1,0],[1,0,1]),
            ('mixed','y',[0,1,2],[0,0,0],[0,1,1]),
            ('multiA','y',[101],[0],[1]),
            ('multiB','y',[315],[1],[1]),
            ('normal','x',[101],[0],[1])]:
        ratio = data['levels']['30'][kind]
        for i, (base, flag, passes) in enumerate(zip(parent,flags,gates)):
            scaled = base*ratio//100
            rows.append(dict(case=label, originalSlot0=i, shadowSlot0=i+len(parent), original=base,
                             originalFlag=flag, shadowPass=passes, percent=ratio,
                             ifCopied=scaled, successfulPathWithFloor=max(1,scaled),
                             outputIfGateGiven=max(1,scaled) if passes else 0, copiedFlag=flag if passes else None))
    require([r['outputIfGateGiven'] for r in rows[:9]] == [50,103,157,1,1,1,50,0,157], 'per line')
    require(rows[-1]['outputIfGateGiven'] == 80, 'basic')
    return rows


def overlaps(rows):
    # Three consecutive casts, fixed target, half-open intervals. Not an engine capacity limit.
    single = [r for r in rows if r['case']=='one' and r['skill']=='4121007' and r['facing']==1]
    lock = next(r['atMs'] for r in single if r['event']=='unlock')
    first = [r['atMs'] for r in single if r['event']=='feedback']
    starts = [at+k*lock for k in range(3) for at in first]

    def peak(duration):
        return max(sum(t<=at<t+duration for t in starts) for at in starts)

    return dict(lockMs=lock,feedbackMs=starts,peakEffects360=peak(360),peakNumbers1000=peak(1000))


def figure(rows):
    """Graph only the measured coordinates and the proposed feedback schedule, without game art."""
    case = [r for r in rows if r['case']=='one' and r['skill']=='4121007' and r['facing']==1]
    starts, ends, hits = ([r for r in case if r['event']==name] for name in ('launch','flightEnd','feedback'))
    unlock = next(r['atMs'] for r in case if r['event']=='unlock')
    ink, soft, actor, shadow = '#142d41', '#486170', '#006b73', '#a14b16'
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="758" viewBox="0 0 1200 758">',
           '<title>三连环光击破与影分身，静止目标六段预测</title>',
           '<desc>本体从 65 发射三次，分身从 35 发射三次。每次间隔 120 毫秒。下半部是每枚的出手和反馈。</desc>',
           '<rect width="1200" height="758" fill="#f6f9fb"/>',
           '<g font-family="Microsoft YaHei, PingFang SC, Noto Sans CJK SC, sans-serif">']

    def label(x,y,s,fill=ink,size=17,weight=400,anchor='start'):
        svg.append(f'<text x="{x}" y="{y}" fill="{fill}" font-size="{size}" font-weight="{weight}" '
                   f'text-anchor="{anchor}">{s}</text>')

    def line(x,y,u,v,col='#d2dfe6',w=1,dash='none'):
        svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{col}" '
                   f'stroke-width="{w}" stroke-dasharray="{dash}"/>')

    def dot(x,y,col,r=5):
        svg.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{col}"/>')

    def pos(x,y):
        return 45+3*x, 181+3*(y-72)

    def tx(ms):
        return round(184+ms*0.69,2)

    label(38,45,'三连环光击破 · 六枚飞镖的起点与终点',ink,26,700)
    label(1162,44,'079 × 062    /    数值推演，非实机截图',soft,16,400,'end')
    label(38,80,'向右投掷，脚点 (0, 100)，准星 (265, 72)。单位 px，Y 向下。',soft)
    line(45,114,45,287)
    line(45,265,80,265)
    label(45,309,'脚点',soft,15)
    label(145,143,'分身',shadow,17,700,'middle')
    label(240,143,'本体',actor,17,700,'middle')
    line(840,117,840,366)
    label(840,112,'弹道终点 Y',soft,16,400,'middle')
    label(1050,112,'小怪闪光 Y 候选',soft,16,400,'middle')
    for i,(s,e,h) in enumerate(zip(starts,ends,hits)):
        color=actor if i<3 else shadow
        x,y=pos(s['x'],s['y'])
        u,v=pos(e['x'],e['y'])
        line(x,y,u,v,color,2.4)
        dot(u,v,color)
        label(u+18,v+6,str(e['y']),color,17,700)
        label(1050,v+6,str(h['flashYIfDefault']),color,17,700,'middle')
        line(909,v,1000,v,'#b9cdd5',1,'3 4')
    for i in [0,3]:
        s=starts[i]
        x,y=pos(s['x'],s['y'])
        dot(x,y,'#f6f9fb',9)
        dot(x,y,actor if i==0 else shadow,6)
        label(x,y+58,str(s['x']),actor if i==0 else shadow,16,700,'middle')
    label(217,308,'第二组从后方 30 px 出发，仍用第一组的飞行时长。',soft,16)
    label(217,340,'终点按总序号每次下移 14 px。',soft,16)
    label(1162,387,'受击框上、下界取 62 和 82。只有闪光演示限位。',soft,15,400,'end')
    line(38,405,1162,405)
    label(38,446,'出手与命中反馈',ink,23,700)
    label(1162,444,'速度 4   /   单位 ms   /   受理时刻为 0',soft,16,400,'end')
    line(tx(unlock),478,tx(unlock),680,'#8197a5',1.5,'4 5')
    label(tx(unlock),472,f'{unlock} 收招',soft,15,600,'middle')
    for i,(s,h) in enumerate(zip(starts,hits)):
        color=actor if i<3 else shadow
        y=495+i*35
        label(40,y+5,('本体 ' if i<3 else '分身 ')+str(i%3+1),color,16,600)
        a,b=tx(s['atMs']),tx(h['atMs'])
        line(132,y,1158,y)
        line(a,y,b,y,color,3)
        dot(a,y,color)
        dot(b,y,color)
        label(a-12,y+5,str(s['atMs']),color,16,600,'end')
        label(b+12,y+5,str(h['atMs']),color,16,600)
    label(40,729,'左端出手，右端出字并请求命中特效和 Hit。每条线长 300 ms，相邻两次出手相隔 120 ms。',soft,17)
    return '\n'.join(svg+['</g>','</svg>',''])


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--references', type=Path, default=ROOT/'.work/references')
    cli.add_argument('--parser', type=Path, default=TRAVEL/'.work/source-build/parser')
    cli.add_argument('--write', action='store_true')
    args = cli.parse_args()
    ref = args.references.resolve()
    base = load(PREVIOUS/'cms079.json')
    checked = check_sources(ref,base['references'])
    data, frames = inspect(args.parser.resolve(),base,checked)
    rows = schedule(data)
    damage = damage_samples(data)
    limits = overlaps(rows)
    runs = json.loads(subprocess.check_output(['node', str(HERE/'probe.mjs'), str(ref/'openms')],
                      input=json.dumps(data), encoding='utf8', cwd=ROOT))
    def pretty(obj):
        return json.dumps(obj,ensure_ascii=False,indent=2)+'\n'
    output = {'cms079.json':pretty(data), 'poses.csv':as_csv(frames), 'timeline.csv':as_csv(rows),
              'damage.csv':as_csv(damage), 'flight.svg':figure(rows),
              'experiments.json':pretty(dict(modelOverlap=limits,openms=runs))}
    for name, content in output.items():
        path = HERE/name
        if args.write:
            path.write_text(content,encoding='utf8',newline='\n')
        else:
            require(path.read_text(encoding='utf8') == content, name)
        print(name,len(content.splitlines()),digest(content.encode()))


if __name__ == '__main__':
    main()
