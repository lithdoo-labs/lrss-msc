"""Read local research sources. Pass --write to regenerate the adjacent measurements only."""
import argparse
import array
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
sys.path.insert(0, str(ROOT / 'projects/shared/avatar-presets'))
from extract_presets import cms, digest, fixed_source, load, properties, require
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
    for n, token in [(694, '00949552'), (703, '* 7'), (750, '-0xf54'), (822, '-0xf54'),
                     (875, '00692e65'), (1107, '-0xc88'), (1108, '* 7'), (1223, '0069960d')]:
        require(token in dispatch.splitlines()[n-1], 'dispatch line ' + str(n))
    return dict(checked062=len(checks), dispatch079Sha256LF=digest(dispatch.encode()))


def sound_stats(codec, node, measure=False):
    meta = audio(codec, node, None)
    if not measure:
        return meta
    raw = codec.sound_bytes(cms.resolve_uol(node)[0])
    pcm = subprocess.check_output(['ffmpeg', '-v', 'error', '-f', 'mp3', '-i', 'pipe:0',
                                   '-ac', '1', '-ar', '24000', '-f', 's16le', 'pipe:1'], input=raw)
    samples = array.array('h', pcm)
    if sys.byteorder != 'little':
        samples.byteswap()
    # 240 samples = 10 ms. Only measure complete windows. Do not trim codec padding.
    energy = [sum(x*x for x in samples[n:n+240]) for n in range(0, len(samples)-239, 240)]
    peak = max(energy)
    require(peak > 0, 'silent sample')
    active = [i for i, e in enumerate(energy) if e * 1000 >= peak]
    meta['pcm'] = dict(firstActiveMs=10*active[0], peakMs=10*energy.index(peak),
                       lastActiveStartMs=10*active[-1], completeWindows=len(energy),
                       relativeDb10ms=[round(10*math.log10(max(e/peak, 1e-8))) for e in energy])
    return meta


def keys(node):
    return [x.name for x in node.children()] if node else []


def inspect(parser, earlier, evidence):
    pins = load(TRAVEL / 'scripts/source-build/reviewed-pins.json')['parser']
    for path, sha in pins['files'].items():
        require(digest((parser / path).read_bytes()) == sha, path)
    cms.load_dependencies(parser)
    data = dict(references=earlier['references'], parserPin=pins['revision'], parserFilesChecked=len(pins['files']),
                **evidence, archives={}, skills={}, sounds={})
    frames = []

    def sequence(path, node):
        duration = 0
        for key in sorted(filter(str.isdecimal, keys(node)), key=int):
            frame, status = cms.resolve_uol(node.get(key))
            require(status == 'ok' and isinstance(frame, cms.WzCanvasProperty), path)
            props = properties(frame)
            image = cms.decode_scaled_canvas(frame, cms.decode_canvas).convert('RGBA')
            delay = props.get('delay')
            max_alpha = image.getchannel('A').getextrema()[1]
            frames.append(dict(path=path, index=key, startMs=duration, delayMs=delay, width=image.width,
                               height=image.height, originX=props['origin'][0], originY=props['origin'][1],
                               z=props.get('z'), maxAlpha=max_alpha,
                               rgbaSha256=digest(image.tobytes())))
            duration = duration + delay if duration is not None and delay is not None else None
        return duration or None

    with ExitStack() as stack:
        skill, item, effect, sound, string = (fixed_source(stack, label, data['archives'])
                                              for label in ('Skill', 'Item', 'Effect', 'Sound', 'String'))
        codec = cms.Codec(None, ['Sound'])
        character = fixed_source(stack,'Character',data['archives'])
        hit = character['Afterimage/hit.img'].parse()
        data['commonHitKeys'] = keys(hit)
        data['weapon'] = {'id':1472031, 'sfx':character['Weapon/01472031.img'].parse().get('info').get('sfx').value}
        require(data['weapon']['sfx']=='tGlove', 'weapon sound')
        for choice in ('mace1','mace2','maceF','sword1','sword2','swordF'):
            sequence('Afterimage/hit/'+choice, hit.get(choice))
        labels = string['Skill.img'].parse()
        voices = sound['Skill.img'].parse()
        for key in ('4111005', '4121007'):
            record = skill[key[:3] + '.img'].parse().get('skill').get(key)
            level = tree(record.get('level').get('30'))
            require(level == earlier['skills'][key]['level'], key)
            summary = dict(name=labels.get(key).get('name').value, fields=keys(record), level=level,
                           soundKeys=keys(voices.get(key)), effectMs=sequence(key+'/effect', record.get('effect')))
            if record.get('ball'):
                ball = record.get('ball')
                sequence(key+'/ball', ball)
                summary['rotatePeriod'] = ball.get('rotatePeriod').value
            if record.get('hit'):
                summary['hitMs'] = {n: sequence(key+'/hit/'+n, record.get('hit').get(n))
                                    for n in keys(record.get('hit'))}
                summary['hitMetadata'] = [n for n in keys(record.get('hit').get('0')) if not n.isdecimal()]
            summary['levelsChecked'] = len(keys(record.get('level')))
            require(summary['levelsChecked']==30, 'rank count')
            counts = [properties(record.get('level').get(str(i))) for i in range(1,31)]
            for attr in ('mobCount','bulletConsume','bulletCount','attackCount','damage'):
                summary[attr+'Changes'] = {str(i+1):level.get(attr) for i,level in enumerate(counts)
                                           if i==0 or level.get(attr)!=counts[i-1].get(attr)}
            data['skills'][key] = summary
            for leaf in voices.get(key).children():
                data['sounds'][key+'/'+leaf.name] = sound_stats(codec, leaf, True)
        require(data['skills']['4111005']['rotatePeriod'] == 400, 'rotation')
        require(data['skills']['4121007']['hitMs'] == {'0':360}, 'hit')
        stars = item['Consume/0207.img'].parse()
        data['stars'] = {s.name: keys(s) for s in stars.children()}
        require(len(data['stars']) == 23, 'star inventory')
        data['moonLoopMs'] = sequence('02070007/bullet', stars.get('02070007').get('bullet'))
        data['itemSoundKeys'] = [n for n in keys(sound['Item.img'].parse()) if n.lstrip('0').startswith('207')]
        for branch, ids in [('Weapon', ['tGlove']), ('Mob', ['0100100', '8800000'])]:
            root = sound[branch+'.img'].parse()
            for key in ids:
                for leaf in root.get(key).children():
                    if leaf.name in (('Attack','Attack2') if branch=='Weapon' else ('Damage','Die')):
                        data['sounds'][key+'/'+leaf.name] = sound_stats(codec, leaf, branch=='Weapon')
        basic = effect['BasicEff.img'].parse()
        data['digitKeys'] = {n:keys(basic.get(n)) for n in ['NoRed0','NoRed1','NoCri0','NoCri1']}
    for key, sha in data['archives'].items():
        if key in earlier['archives']:
            require(sha == earlier['archives'][key], key)
    return data, frames


def aim(rect, body):
    # 005C5BBC clips each disjoint axis to one pixel before taking the signed midpoint.
    def axis(a, b, lo, hi):
        a, b = min(a, hi-1), max(b, lo+1)
        return math.trunc((max(a, lo)+min(b, hi))/2)
    return tuple(axis(rect[k],rect[k+2],body[k],body[k+2]) for k in range(2))


def targets():
    # Case definitions for a reference calculation. No collision system or game state is run.
    def choose(order):
        picked = []
        for tag, lo, hi, top, bottom in order:
            if tag not in picked and lo < 400 and hi > 65 and top < 109 and bottom > 36:
                picked.append(tag)
                if len(picked) == 6:
                    break
        return picked

    seven = [(str(x),x-5,x+5,62,82) for x in (365,165,315,115,265,215,90)]
    parts = [('arm',150,175,59,70), ('arm',160,184,60,71), ('core',160,181,55,91)]
    late = [('enter',180,201,109,125)]
    result = dict(forward=choose(seven), reverse=choose(seven[::-1]), byIdentity=choose(parts),
                  snapshot=choose(late), rescan=choose([('enter',180,201,94,110)]))
    require(result['forward'][-1]=='215' and result['reverse'][-1]=='165', 'list order')
    require(result['byIdentity']==['arm','core'] and not result['snapshot'], 'instance rule')
    require(aim((65,-28,400,-27),(151,-55,160,-48))==(155,-48), 'signed midpoint')
    return result


def schedule(data, cases):
    clock = {row['action']:row for row in read_csv(PREVIOUS/'timing.csv') if row['speed']=='4'}
    rows = []
    for skill, action, label, xs, values, vertical in [
            ('4111005','avenger','empty',[],[],72),
            ('4111005','avenger','one',[265],[101],72),
            ('4111005','avenger','three',[365,115,215],[101,206,315],72),
            ('4111005','avenger','seven',[int(x) for x in cases['forward']],[101]*6,72),
            ('4111005','avenger','sameX',[265,265],[101,206],72),
            ('4121007','swingO1','empty',[],[],72),
            ('4121007','swingO1','one',[265],[101,206,315],72),
            ('4121007','swingO1','mixed',[265],[101,0,315],72),
            ('4121007','swingO1','miss',[265],[0,0,0],72),
            ('4121007','swingO1','above',[265],[101,206,315],12)]:
        for facing in (1,-1):
            cfg = data['skills'][skill]
            multi = skill=='4111005'
            release = int(clock[action]['releaseMs'])
            n = cfg['level'].get('bulletCount',1)
            require(n == (1 if multi else 3), skill)
            axis = (65,36,400,109) if multi else (65,72,400,73)
            aims = [aim(axis,(x-10,y-10,x+10,y+10)) for x,y in
                    zip(xs, [55,89] if label=='sameX' else [vertical]*len(xs))]
            x,y = (400,72) if multi or not aims else aims[0]
            flight = math.trunc(math.hypot(x-65,y-72)*1.5)
            events = []
            def event(kind, ms, index=None, target=None, px=None, py=None, amount=None, offset=None,
                      voice='', visual='', duration=None):
                events.append(dict(skill=skill, case=label, facing=facing, event=kind, atMs=ms,
                                   tick20Ms=math.ceil(ms/20)*20, ordinal0=index, listSlot0=target,
                                   x=px*facing if px is not None else None, y=py, amount=amount,
                                   numberDy=offset, soundPolicy=voice, visualPolicy=visual, durationMs=duration,
                                   weaponCandidate=('Attack+Attack2' if index==0 else 'Attack2')
                                   if kind=='launch' else ''))
            event('accept',0,voice='Use',visual='effect',duration=cfg['effectMs'])
            event('unlock',int(clock[action]['lockMs']))
            for i in range(n):
                at = release+120*i
                dy = 7*(2*i+1-n)
                event('launch',at,i,px=65,py=72,visual='ball' if multi else '02070007',duration=flight)
                event('flightEnd',at+flight,i,px=x,py=y+dy)
                for j,(hx,hy) in enumerate(aims):
                    value = values[j if multi else i]
                    due = at+math.trunc(abs(hx-65)*1.5)
                    voice = ('Damage' if multi else 'Hit') if value else ''
                    fx = ('common?' if multi else 'hit/0') if value else ''
                    event('feedback',due,i,j,hx,hy+dy,value,-15-30*i,voice,fx,360 if fx=='hit/0' else None)
            rows.extend(sorted(events,key=lambda r:r['atMs']))
    def times(case, kind, skill='4121007'):
        return [r['atMs'] for r in rows if r['skill']==skill and r['case']==case
                and r['event']==kind and r['facing']==1]
    require(times('one','launch')==[393,513,633] and times('one','feedback')==[693,813,933], 'triple')
    require(times('above','flightEnd')==[702,822,942] and times('above','feedback')==[693,813,933], 'diagonal')
    require(times('three','feedback','4111005')==[704,854,1079], 'per target')
    require(times('three','flightEnd','4111005')==[1131], 'one ball')
    require(times('sameX','feedback','4111005')==[929,929], 'no index delay')
    for left, right in zip((r for r in rows if r['facing']==-1),(r for r in rows if r['facing']==1),strict=True):
        require(all(left[k]==right[k] for k in left if k not in ('facing','x')), 'mirror clock')
        if left['x'] is not None:
            require(left['x']==-right['x'], 'mirror x')
    return rows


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
    cases = targets()
    rows = schedule(data,cases)
    runs = json.loads(subprocess.check_output(['node', str(HERE/'probe.mjs'), str(ref/'openms')],
                      input=json.dumps(data), encoding='utf8', cwd=ROOT))
    def pretty(obj):
        return json.dumps(obj,ensure_ascii=False,indent=2)+'\n'
    output = {'cms079.json':pretty(data), 'frames.csv':as_csv(frames), 'timeline.csv':as_csv(rows),
              'experiments.json':pretty(dict(modelCases=cases,openms=runs))}
    for name, content in output.items():
        path = HERE/name
        if args.write:
            path.write_text(content,encoding='utf8',newline='\n')
        else:
            require(path.read_text(encoding='utf8') == content, name)
        print(name,len(content.splitlines()),digest(content.encode()))


if __name__ == '__main__':
    main()
