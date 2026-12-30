"""Recheck the Night Lord research data. Only --write updates the adjacent evidence."""
import argparse
import csv
import io
import json
import re
import subprocess
import sys
from collections import Counter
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
# Address checks guard the citations. They do not emulate the client.
CHECKS = {
    '00101': {'406342': 'add [edi - 4], eax', '406719': 'sub eax, [ecx + edx - 18]'},
    '001ee': {'7b980a': 'mov eax, 3ee1af', '7b9825': 'cmp edi, 3eba9d',
              '7b9baf': 'call 7b9f22', '7ba00f': 'cmp eax, 2f', '7ba046': 'call 7a22a3',
              '7ba0ce': 'lea eax, [ebp + 8]', '7ba0d6': 'call 7a71f1',
              '7ba0e6': 'push [ebp + 8]', '7ba0f5': 'call 7a93ea'},
    '001e9': {'7a7245': 'mov [eax], 41', '7a7650': 'mov [ebp - 2c], 20',
              '7a76b4': 'call 653e6a', '7a7a90': 'cmp ecx, -41',
              '7a7aa8': 'mov [esi], ecx', '7a7c5e': 'call 5d528b'},
    '001ea': {'7a95a1': 'cmp [esi + 110], 0', '7a95b9': 'cmp [ebp - 18], 2f',
              '7a95cc': 'call 48bb31', '7a97f7': 'call 65400c',
              '7a9972': 'push 3d0901', '7a99b0': 'add eax, c8',
              '7a9a6e': 'mov ecx, [ebp + 10]', '7a9a71': 'sub eax, 1c',
              '7a9afa': 'cmp ecx, 3eba9d', '7a9b02': 'add edx, 24', '7a9b0c': 'add eax, -24',
              '7a9c65': 'je 7a9ead', '7a9d08': 'push 4', '7a9d1c': 'call 5d5804',
              '7a9ec9': 'call 5d528b', '7aa07f': 'imul eax, [esi + 10]',
              '7aa084': 'idiv [esi + c]', '7aa267': 'call 79d11c'},
    '00175': {'5d588a': 'sub esi, 14', '5d58a6': 'add esi, 14', '5d58b7': 'idiv [ebp + 18]'},
    '00195': {'654063': 'mov esi, [eax + 968570]', '654072': 'div esi'},
    '001e7': {'79d128': 'cmp eax, cf', '79d17f': 'push 78'},
    '001cc': {'73303b': 'cmp [ebp + 8], 16763f', '73305b': 'cmp eax, 2f',
              '73306b': 'sub eax, cf', '733098': 'sub eax, 80c'},
    '001e8': {'7a22fb': 'add eax, 118', '7a2320': 'add eax, 10c', '7a265c': 'cmp [eax], 3eba9d'},
    '00194': {'653339': 'cmp [ebp + c], 3d0e36', '65335b': 'cmp eax, a'},
}


def check_references(ref):
    for name, commit in PINS.items():
        def git(*args):
            return subprocess.check_output(['git', '-C', str(ref / name), *args], text=True).strip()
        require(git('rev-parse', 'HEAD') == commit and not git('status', '--porcelain'), name)
    for chunk, checks in CHECKS.items():
        code = ref / 'maplestory-v62-decomp/src/lifted/msmain' / ('chunk_' + chunk + '.c')
        ops = dict(re.findall(r'/\* 00([0-9a-f]{6}) (.*?) \*/', code.read_text(encoding='utf8')))
        for addr, op in checks.items():
            require(ops[addr].replace('dword ptr ', '').replace('0x', '') == op, addr)


def csv_text(rows):
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=list(rows[0]), lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
    return out.getvalue()


def canvas(frame):
    art, status = cms.resolve_uol(frame)
    require(status == 'ok' and isinstance(art, cms.WzCanvasProperty), frame.name)
    pixels = cms.decode_scaled_canvas(art, cms.decode_canvas).convert('RGBA')
    props = properties(art)
    return dict(size=pixels.size, origin=props['origin'], delay=props.get('delay'),
                z=props.get('z'), rgbaSha256=digest(pixels.tobytes()))


def read_source(parser):
    pins = load(TRAVEL / 'scripts/source-build/reviewed-pins.json')['parser']
    for path, sha in pins['files'].items():
        require(digest((parser / path).read_bytes()) == sha, path)
    cms.load_dependencies(parser)
    data = dict(parserPin=pins['revision'], parserFilesChecked=len(pins['files']), references=PINS,
                checked062Instructions=sum(map(len, CHECKS.values())), archives={})
    with ExitStack() as stack:
        char, item, string, skills, sound = (fixed_source(stack, name, data['archives'])
                                           for name in ('Character', 'Item', 'String', 'Skill', 'Sound'))
        names = string['Eqp.img'].parse().get('Eqp').get('Weapon')
        stars = string['Consume.img'].parse()
        data['equipment'] = {}
        data['afterimageLeft'] = {}
        poses = ['swingO1', 'swingO2', 'swingO3', 'stabO1', 'stabO2', 'proneStab']
        data['body'] = body_frames(char['00002000.img'].parse(), poses + ['avenger', 'darksight', 'alert'])
        for action in poses:
            source = char['Afterimage/swordOL.img'].parse().get('0').get(action)
            data['afterimageLeft'][action] = {k: source.get(k).value for k in ('lt', 'rb')}
        claws = []
        for path in sorted(char):
            if not re.fullmatch(r'Weapon/0147[0-9]{4}\.img', path):
                continue
            key = str(int(Path(path).stem))
            node = char[path].parse()
            info = properties(node.get('info'))
            # Four labels contain a trailing line break. Keep rows stable across LF/CRLF checkouts.
            name = names.get(key).get('name').value if names.get(key) else ''
            row = dict(id=key, name=name.rstrip('\r\n'))
            for attr in ['reqLevel', 'reqJob', 'incPAD', 'stand', 'walk', 'attack', 'attackSpeed', 'afterImage', 'sfx']:
                row[attr] = info.get(attr)
            claws.append(row)
            if key in ('1472000', '1472031', '1472032', '1472052', '1472063', '1472068'):
                data['equipment'][key] = dict(row, weaponFrameKeys={
                    pose: [f.name for f in node.get(pose).children() if f.name.isdecimal()]
                    for pose in poses if node.get(pose)})
        data['clawCountsBySpeed'] = dict(sorted(Counter(str(w['attackSpeed'] or 'missing') for w in claws).items()))
        require(len(claws) == 192 and all(w['attack'] == 7 for w in claws), 'claw inventory')
        data['stars'] = {}
        for node in sorted(item['Consume/0207.img'].parse().children(), key=lambda n: n.name):
            key = str(int(node.name))
            info = properties(node.get('info'))
            bullet = node.get('bullet')
            frames = [canvas(f) for f in bullet.children() if f.name.isdecimal()]
            data['stars'][key] = dict(name=stars.get(key).get('name').value if stars.get(key) else None,
                                     incPAD=info.get('incPAD'), reqLevel=info.get('reqLevel'),
                                     slotMax=info.get('slotMax'), frames=frames)
        require(len(data['stars']) == 23 and all(s['frames'] for s in data['stars'].values()), 'star inventory')
        labels = string['Skill.img'].parse()
        skill_sounds = sound['Skill.img'].parse()
        codec = cms.Codec(None, ['Sound'])
        data['weaponSounds'] = {s.name: audio(codec, s, None)
                                for s in sound['Weapon.img'].parse().get('tGlove').children()}
        data['skills'] = {}
        for key in ('4000001', '4001344', '4111005', '4121007'):
            record = skills[key[:3] + '.img'].parse().get('skill').get(key)
            levels = record.get('level')
            rank = max(int(n.name) for n in levels.children())
            entry = dict(name=labels.get(key).get('name').value, rank=rank, level=tree(levels.get(str(rank))),
                         fields=[b.name for b in record.children()],
                         actions=list(properties(record.get('action')).values()) if record.get('action') else [],
                         weapon=record.get('weapon').value if record.get('weapon') else None)
            if key == '4000001':
                entry['rangeByLevel'] = [levels.get(str(i)).get('range').value for i in range(1, rank+1)]
            if record.get('ball'):
                ball = record.get('ball')
                entry['ball'] = dict(frame=canvas(ball.get('0')), rotatePeriod=properties(ball).get('rotatePeriod'))
            if skill_sounds.get(key):
                entry['sounds'] = {s.name: audio(codec, s, None) for s in skill_sounds.get(key).children()}
            data['skills'][key] = entry
    return data, csv_text(claws)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--parser', type=Path, default=TRAVEL / '.work/source-build/parser')
    cli.add_argument('--references', type=Path, default=ROOT / '.work/references')
    cli.add_argument('--write', action='store_true')
    args = cli.parse_args()
    ref = args.references.resolve()
    check_references(ref)
    data, claws = read_source(args.parser.resolve())
    # Compile a temporary test mannequin. No production build, sprites or loadout changes.
    parts = dict(load(HERE.parent / 'thief-test-outfit.json'), weapon=1472031)
    with TemporaryDirectory(prefix='night-lord-audit-') as tmp:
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
    output = {'cms079.json': pretty(data), 'claws.csv': claws, 'timing.csv': csv_text(tests.pop('timing')),
              'boundaries.csv': csv_text(tests.pop('boundaries')), 'experiments.json': pretty(tests)}
    for name, text in output.items():
        path = HERE / name
        if args.write:
            path.write_text(text, encoding='utf8', newline='\n')
        else:
            require(path.read_text(encoding='utf8') == text, 'evidence changed: ' + name)
        print(name, len(text.splitlines()), digest(text.encode()))


if __name__ == '__main__':
    main()
