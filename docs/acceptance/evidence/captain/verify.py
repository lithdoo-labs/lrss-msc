"""Recheck the Captain research data. Only --write updates the adjacent evidence."""
import argparse
import csv
import io
import json
import re
import subprocess
import sys
from contextlib import ExitStack, redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
PRESETS = ROOT / 'projects/shared/avatar-presets'
TRAVEL = ROOT / 'projects/world-travel'
sys.path.insert(0, str(PRESETS))
from extract_presets import WZ, body_frames, cms, digest, fixed_source, load, properties, require
from extract_mages import audio, tree
from extract_avatar import extract_avatar

PINS = {'maplestory-v62-decomp': 'e7e4ca75337fbb9581127614f7de8b6bfa83e4be',
        'openms': '07994de02756356e3e025e3aca9e79433898d2c8'}

IDS = ('5001003', '5201004', '5210000', '5201002', '5221006', '5221007', '5221008')
GROUPS = ('effect', 'effect0', 'ball', 'hit', 'mob', 'keydown', 'special')
# Hash reviewed windows, not decompiler dumps. Addresses refer to the fixed GMS build.
GMS = {
    '00175': '2592-2638',
    '00185': '1301-1353 2443-2495',
    '00194': '6089-6124',
    '0019b': '946-965',
    '001cc': '4892-4906',
    '001e4': '5440-5459',
    '001e7': '1582-1606 1610-1644',
    '001e8': '5723-5728',
    '001e9': '4107-4118 4172-4210 4380-4419 4605-4621 4724-4753 4878-4906 5132-5145',
    '001ea': '207-222 435-476 662-671 727-736 757-773 816-825 860-868 903-938 1187-1226 '
             '1282-1292 1317-1345 1458-1482',
    '001ee': '851-884 905-964 1591-1595 1688-1691 2063-2110 2129-2130 2155-2180 2350-2395 2428-2433 '
             '2503-2615 2752-2800 3091-3138 3341-3355 3873-3895 3910-3922 3944-4005 4237-4252 4316-4357',
    '001f3': '1477-1482 1865-1873 2103-2112',
}
OPENMS = {
    'skills/skill-riding': '27-37 125-207 218-246',
    'skills/skill-riding-composition': '7-22 41-70',
    'skills/skill-combat-rules': '39-48 67-70',
    'skills/skill-combat-controller': '134-166 276-315',
    'skills/skill-system': '22-29 301-306',
    'skills/skill-damage': '44-49',
    'combat/combat-presentation': '242-249',
    'skills/skill-attack': '60-60 378-392 433-457 509-519 742-766',
    'skills/skill-ballistic-rules': '10-27',
    'skills/skill-ballistics': '16-20 114-158 185-235 274-285',
    'combat/mob-skill-status': '20-30 152-161 205-224',
    'physics/skill-ballistic': '6-57',
}
ATLAS = {
    'atlas/MASS-READING-30FNS.txt': '1324-1358',
    'atlas/WAVE14-COMBAT-DISPATCH-SRC.txt': '333-335 392-401 586-604 644-649 683-708 748-755',
    'stage-readiness/forensics/T088-FIELD-9E6CA4-CFG.txt': '304-323',
}


def check_references(ref):
    for name, commit in PINS.items():
        def git(*args):
            return subprocess.check_output(['git', '-C', str(ref / name), *args], text=True).strip()
        require(git('rev-parse', 'HEAD') == commit and not git('status', '--porcelain'), name)
    rows = []
    for label, root, spans in (
        ('GMS062', ref / 'maplestory-v62-decomp/src/lifted/msmain',
         {f'chunk_{k}.c': v for k, v in GMS.items()}),
        ('OpenMS', ref / 'openms/client/src', {k + '.js': v for k, v in OPENMS.items()}),
        ('CMS079-static', TRAVEL / 'research/result', ATLAS),
    ):
        for filename, windows in spans.items():
            lines = (root / filename).read_text(encoding='utf8').splitlines()
            for span in windows.split():
                first, last = map(int, span.split('-'))
                require(1 <= first <= last <= len(lines), (filename, span))
                content = '\n'.join(lines[first-1:last])
                pc = re.findall(r'/\* ([0-9a-f]{8}) ', content) if label == 'GMS062' else []
                rows.append(dict(source=label, file=filename, lines=span,
                                 firstPC=pc[0] if pc else '', lastPC=pc[-1] if pc else '',
                                 sha256=digest(content.encode())))
    return rows


def csv_text(rows):
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=list(rows[0]), lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
    return out.getvalue()


def resolve(node):
    target, status = cms.resolve_uol(node)
    require(status == 'ok', (node.name, status))
    return target


def metadata(node):
    return {c.name: tree(c) for c in node.children() if c.name not in ('icon', 'iconRaw')}


def vector(v):
    return '' if v is None else ','.join(map(str, v))


def numeric(node):
    return [c for c in node.children() if c.name.isdecimal()]


def artwork(rows, owner, track, node, layer='', duration=None, index=None):
    art = resolve(node)
    require(isinstance(art, cms.WzCanvasProperty), (owner, track, node.name))
    pix = cms.decode_scaled_canvas(art, cms.decode_canvas).convert('RGBA')
    p = properties(art)
    delay = p.get('delay') if duration is None else duration
    rows.append(dict(owner=owner, track=track, index=node.name if index is None else index,
                     layer=layer, delay=delay, width=pix.width, height=pix.height,
                     origin=vector(p.get('origin')), z=p.get('z'),
                     navel=vector(tree(art.get('map')).get('navel')) if art.get('map') else '',
                     lt=vector(p.get('lt')), rb=vector(p.get('rb')),
                     maxAlpha=pix.getchannel('A').getextrema()[1],
                     link=node.value if cms.is_uol(node) else '', rgbaSHA256=digest(pix.tobytes())))
    return delay


def track_info(delays):
    return dict(frameCount=len(delays), rawMs=sum(delays) if None not in delays else None)


def audit_skills(data, packages, frames, levels):
    skill, string, sound = packages
    codec = cms.Codec(None, ['Sound'])
    labels = string['Skill.img'].parse()
    sounds = sound['Skill.img'].parse()
    for key in IDS:
        desc = tree(labels.get(key))
        rec = skill[key[:-4] + '.img'].parse().get('skill').get(key)
        fields = [c.name for c in rec.children()]
        ranks = numeric(rec.get('level'))
        entry = data['skills'][key] = dict(
            name=desc['name'], desc=desc['desc'], fields=fields,
            params={k: tree(rec.get(k)) for k in fields
                    if k not in GROUPS and k not in ('level', 'CharLevel') and not k.startswith('icon')},
            maxLevel=len(ranks), max=tree(ranks[-1]), tracks={}, sounds={})
        for i, rank in enumerate(ranks, 1):
            require(rank.name == str(i), (key, rank.name))
            info = tree(rank)
            row = dict(id=key, name=desc['name'], level=i, text=desc[info['hs']])
            for col in ('hs mpCon damage prop time mobCount bulletCount range lt rb pdd mdd x cooltime').split():
                value = info.pop(col, None)
                row[col] = vector(value) if col in ('lt', 'rb') else value
            require(not info, (key, info))
            levels.append(row)
        for group in GROUPS:
            node = rec.get(group)
            if not node:
                continue
            if group == 'hit':
                require([c.name for c in node.children()] == ['0'], key)
                group, node = 'hit/0', node.get('0')
            timings = [artwork(frames, key, group, f) for f in numeric(node)]
            entry['tracks'][group] = dict(track_info(timings), meta={
                c.name: tree(c) for c in node.children() if not c.name.isdecimal()})
        for n in sounds.get(key).children():
            entry['sounds'][n.name] = dict(audio(codec, n, None), link=n.value if cms.is_uol(n) else None)
    data['otherNames'] = {k: tree(labels.get(k))['name'] for k in ('5201003', '5221004')}


def audit_ship(ch, tm, frames):
    ship = ch['TamingMob/01932000.img'].parse()
    info = metadata(ship.get('info'))
    physics = f"{info['tamingMob']:04d}.img"
    result = dict(item=info, physicsFile=physics, movement=tree(tm[physics].parse().get('info')), actions={})
    for action in ship.children():
        if action.name == 'info':
            continue
        delays = []
        for frame in numeric(action):
            delay = resolve(frame.get('delay')).value
            delays.append(delay)
            for layer in numeric(frame):
                artwork(frames, '1932000', action.name, layer, layer.name, delay, frame.name)
        result['actions'][action.name] = track_info(delays)
    return result


def read_source(parser):
    pins = load(TRAVEL / 'scripts/source-build/reviewed-pins.json')['parser']
    for path, sha in pins['files'].items():
        require(digest((parser / path).read_bytes()) == sha, path)
    cms.load_dependencies(parser)
    data = dict(parserPin=pins['revision'], parserFilesChecked=len(pins['files']), references=PINS,
                archives={}, skills={}, books={}, maps={})
    frames, levels = [], []
    with ExitStack() as stack:
        skill, string, sound, ch, tm, item, maps = (fixed_source(stack, name, data['archives'])
            for name in ('Skill', 'String', 'Sound', 'Character', 'TamingMob', 'Item', 'Map'))
        audit_skills(data, (skill, string, sound), frames, levels)
        data['ship'] = audit_ship(ch, tm, frames)
        actions = ['fake', 'triplefire', 'doublefire', 'cannon', 'torpedo', 'dash', 'sit', 'alert2', 'alert3',
                   'swingT1', 'swingT2', 'swingT3', 'proneStab']
        data['body'] = body_frames(ch['00002000.img'].parse(), actions)
        data['gun'] = metadata(ch['Weapon/01492010.img'].parse().get('info'))
        data['gun']['name'] = tree(string['Eqp.img'].parse().get('Eqp').get('Weapon').get('1492010'))['name']
        gun = ch['Afterimage/gun.img'].parse()
        boxes = [{action.name: dict(lt=tree(action.get('lt')), rb=tree(action.get('rb')))
                  for action in group.children() if action.get('lt')} for group in numeric(gun)]
        require(all(row == boxes[0] for row in boxes), 'gun afterimage boxes vary')
        data['gun']['afterimage'] = dict(groups=[c.name for c in numeric(gun)], boxes=boxes[0])
        ammo = item['Consume/0233.img'].parse().get('02330000')
        data['ammoSample'] = dict(id='2330000', info=metadata(ammo.get('info')),
                                  name=tree(string['Consume.img'].parse().get('2330000'))['name'])
        for frame in numeric(ammo.get('bullet')):
            artwork(frames, '2330000', 'bullet', frame)
        for book in range(2290119, 2290123):
            info = metadata(item['Consume/0229.img'].parse().get('0'+str(book)).get('info'))
            data['books'][str(book)] = dict(tree(string['Consume.img'].parse().get(str(book))), info=info)
        data['physics'] = tree(maps['Physics.img'].parse())
        for k in ('200010100', '230000000', '910000000', '200090010', '280030000', '220080001', '230040420'):
            field = maps[f'Map/Map{k[0]}/{k}.img'].parse()
            p = properties(field.get('info'))
            data['maps'][k] = dict(swim=p.get('swim'), fly=p.get('fly'), fieldLimit=p.get('fieldLimit'),
                                  swimArea=bool(field.get('swimArea')), bit512=bool(p.get('fieldLimit', 0) & 512))
    return data, frames, levels


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--parser', type=Path, default=TRAVEL / '.work/source-build/parser')
    cli.add_argument('--references', type=Path, default=ROOT / '.work/references')
    cli.add_argument('--write', action='store_true')
    args = cli.parse_args()
    ref = args.references.resolve()
    sources = check_references(ref)
    data, frames, levels = read_source(args.parser.resolve())
    # Compile a temporary test mannequin. No production build, sprites or loadout changes.
    parts = dict(load(HERE.parent / 'thief-test-outfit.json'), weapon=1492010)
    with TemporaryDirectory(prefix='captain-audit-') as tmp:
        with redirect_stdout(sys.stderr):
            extract_avatar(WZ, Path(tmp), data['body'], parts)
        avatar = load(Path(tmp) / 'avatar.json')
        data['archives'].update(avatar['hashes'])
        data['testParts'] = parts
        tests = json.loads(subprocess.check_output(
            ['node', str(HERE / 'probe.mjs'), str(ref / 'openms'), tmp],
            input=json.dumps(data), encoding='utf8', cwd=ROOT))
    def pretty(obj):
        return json.dumps(obj, ensure_ascii=False, indent=2) + '\n'
    # Preserve the full pre-integration snapshot at 4d56bcd62. Only the
    # product probes should change as the Captain becomes playable.
    baseline = load(HERE / 'experiments.json')
    for key in ('mscTestMannequin', 'openms'):
        require(tests[key] == baseline[key], 'reference changed: ' + key)
    integrated = {key: tests[key] for key in ('currentBindings', 'currentProducts')}
    output = {'cms079.json': pretty(data), 'levels.csv': csv_text(levels), 'frames.csv': csv_text(frames),
              'references.csv': csv_text(sources), 'integrated.json': pretty(integrated)}
    for name, text in output.items():
        path = HERE / name
        if args.write:
            path.write_text(text, encoding='utf8', newline='\n')
        else:
            require(path.read_text(encoding='utf8') == text, 'evidence changed: ' + name)
        print(name, len(text.splitlines()), digest(text.encode()))


if __name__ == '__main__':
    main()
