"""#49. Look for direct provenance and exact matching event frames without exporting sounds."""
from collections import defaultdict
from contextlib import ExitStack
from functools import lru_cache
from runpy import run_path

from probe import ROOT, child, cms, digest, fixed_source, indexed, load, prop, require


def audit(images, sounds, strings):
    spec = run_path(str(ROOT / 'projects/world-travel/scripts/test-hub/extract-audio.py'))
    missing = sorted(spec['NO_BANK_CLIPS'] | spec['NO_CLIP'])
    require(len(missing) == 56, 'missing event manifest')
    actions = {'Damage': 'hit1', 'Die': 'die1', 'Skill1': 'skill1', 'Skill2': 'skill2',
               'Attack1': 'attack1', 'CharDam1': 'attack1'}
    roots = {k[:-4]: v.parse() for k, v in images.items() if k.endswith('.img') and k[:-4].isdigit()}

    def artwork(tid):
        link = prop(child(roots[tid], 'info'), 'link')
        return str(link).zfill(7) if link is not None else tid

    def frames(tid, action):
        return indexed(child(roots[artwork(tid)], action))

    def shape(tid, action):
        return tuple((prop(f, 'origin'), prop(f, 'delay')) for f in frames(tid, action))

    @lru_cache(None)
    def pixels(tid, action):
        rows = []
        for f in frames(tid, action):
            with cms.decode_scaled_canvas(f, cms.decode_canvas) as image:
                rows.append((image.size, digest(image.convert('RGBA').tobytes())))
        return tuple(rows)

    def has_clip(tid, event):
        bank, status = cms.resolve_uol(sounds.get(tid))
        if bank is None or status != 'ok':
            return False
        for raw in bank.children():
            if raw.name.lower() == event.lower():
                node, status = cms.resolve_uol(raw)
                if status == 'ok' and isinstance(node, cms.WzSoundProperty):
                    return True
        return False

    targets = {s.split('/')[1] for s in missing}
    backrefs = defaultdict(list)
    for bank in sounds.children():
        for node in bank.children():
            if cms.is_uol(node):
                for target in set(node.value.split('/')) & targets:
                    backrefs[target].append((bank.name, node.name, node.value))
    print('reverse UOL references', {tid:len(rows) for tid,rows in backrefs.items()})
    def name(tid):
        return prop(child(strings, str(int(tid))), 'name')
    def same(tid, other):
        def actions_of(t):
            return [a.name for a in roots[artwork(t)].children() if a.name != 'info' and indexed(a)]
        acts = sorted(actions_of(tid))
        return acts and acts == sorted(actions_of(other)) and all(
            shape(tid, a) == shape(other, a) and pixels(tid, a) == pixels(other, a) for a in acts)
    codec = cms.Codec(None, ["Sound"])
    def sound(tid, event):
        bank, _ = cms.resolve_uol(sounds.get(tid))
        raw = next(n for n in bank.children() if n.name.lower() == event.lower())
        return digest(codec.sound_bytes(cms.resolve_uol(raw)[0]))
    candidates = defaultdict(list)
    for tid in roots:
        if artwork(tid) not in roots:
            continue
        for event, action in actions.items():
            if has_clip(tid, event):
                candidates[event, shape(tid, action)].append(tid)
    identical = defaultdict(list)
    with open(images['4090000.img'].wz_file.path, 'rb') as source:
        for tid in roots:
            entry = images[tid + '.img']
            source.seek(entry.offset)
            identical[digest(source.read(entry.size))].append(tid)
    conflicts = defaultdict(list)
    repeated = defaultdict(int)
    inferred = {}
    for tids in identical.values():
        if len(tids) < 2:
            continue
        if targets.intersection(tids):
            print('image twins', sorted(tids))
        for event in actions:
            hashes = {t:sound(t, event) for t in tids if has_clip(t,event)}
            if len(hashes) > 1:
                repeated[event] += 1
            for target in sorted(set(tids) & targets):
                if hashes and f'Mob/{target}/{event}' in missing:
                    inferred[target,event] = sorted(hashes)
            if len(set(hashes.values())) > 1:
                conflicts[event].append(hashes)
    print('identical files', sum(len(g)>1 for g in identical.values()), 'conflicts', dict(conflicts))
    print('multiple sounds to compare', dict(repeated))
    require(not conflicts and len(inferred) == 24, 'recheck byte-identical templates')
    expected = ['1210102', '1210101', '1110100', '1210100', '2130100', '2230101', '1110101',
                '2110200', '2220100', '1210102', '1210101', '1110100']
    for target, source in zip([*range(9400614, 9400623), *range(9400655, 9400658)], expected):
        for event in ('Damage', 'Die'):
            require(inferred[str(target), event] == [source], f'{target}/{event} sound source')
    print('byte identity candidates', len(inferred), 'unmatched', len(missing)-len(inferred))
    full_only = {}
    for path in missing:
        _, tid, event = path.split('/')
        require(not has_clip(tid, event), path)
        action = actions[event]
        key = shape(tid, action)
        options = candidates[event, key] if key else []
        exact = [t for t in options if pixels(t, action) == pixels(tid, action)]
        full = sorted(t for t in exact if same(tid,t))
        if full and (tid,event) not in inferred:
            full_only[tid,event] = full
        hashes = sorted(set(sound(t,event) for t in full))
        print(tid, event, len(key), len(options), len(exact), name(tid), len(hashes), full)
    require(full_only == {('4090000',key): ['4230103', '9300060'] for key in ('Damage','Die')} |
            {('7130100','CharDam1'): ['9500129']}, 'recheck action matches')
    require(sounds.get('9500129').get('CharDam1').value == '../7130101/CharDam1', 'reverse link')
    require(sound('9200002','Damage') != sound('1110101','Damage'), 'conflicting linked art')


if __name__ == '__main__':
    parser = ROOT / '.work/tools/wz-python'
    pins = load(ROOT / 'projects/world-travel/scripts/source-build/reviewed-pins.json')
    for file, sha in pins['parser']['files'].items():
        require(digest((parser / file).read_bytes()) == sha, file)
    cms.load_dependencies(parser)
    with ExitStack() as stack:
        archives = {}
        audit(fixed_source(stack, 'Mob', archives),
              fixed_source(stack, 'Sound', archives)['Mob.img'].parse(),
              fixed_source(stack, 'String', archives)['Mob.img'].parse())
