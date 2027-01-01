"""Cross-check the only two possible single-directory repairs in the five shark UOLs."""
from contextlib import ExitStack
import os
from pathlib import Path
from probe import ROOT, child, cms, digest, fixed_source, indexed, load, prop, require


def main():
    parser = Path(os.environ.get('WZ_PYTHON_CHECKOUT', ROOT / '.work/tools/wz-python')).resolve()
    for name, sha in load(ROOT / 'projects/world-travel/scripts/source-build/reviewed-pins.json')['parser']['files'].items():
        require(digest((parser / name).read_bytes()) == sha, name)
    cms.load_dependencies(parser)
    archives = {}
    events = {'Attack1', 'CharDam1', 'Damage', 'Die', 'Skill1'}
    with ExitStack() as stack:
        banks = fixed_source(stack, 'Sound', archives)['Mob.img'].parse()
        images = fixed_source(stack, 'Mob', archives)
        source = banks.get('9410051')
        require({n.name for n in source.children()} == events, 'changed 9410051 bank')
        for event in events:
            ref = source.get(event)
            require(cms.is_uol(ref) and ref.value == '../9600005/8150100/' + event and
                    cms.resolve_uol(ref)[1] == 'dangling', 'changed UOL ' + event)
        for tid in ['9600005', '8150100']:
            available = {k.name for k in banks.get(tid).children() if isinstance(k, cms.WzSoundProperty)}
            require(available == (events if tid == '8150100' else events - {'Skill1'}), tid)

        def signature(tid):
            root = images[tid + '.img'].parse()
            names = ['move', 'stand', 'attack1', 'skill1', 'hit1', 'die1']
            times = [[prop(cms.resolve_uol(f)[0], 'delay') for f in indexed(child(root, name))]
                     for name in names]
            skills = [tuple(prop(s, k) for k in ('skill', 'level', 'action', 'effectAfter'))
                      for s in indexed(child(root.get('info'), 'skill'))]
            attack = root.get('attack1').get('info')
            trigger = (prop(attack, 'type'), prop(attack, 'magic'), prop(attack, 'attackAfter'),
                       prop(attack.get('range'), 'sp'), prop(attack.get('range'), 'r'))
            return times, skills, trigger

        a = signature('9410051')
        require(a == signature('8150100') and a != signature('8150101') and a != signature('9600005'),
                'ambiguous shark definition')
        require([len(t) for t in a[0]] == [8, 7, 18, 9, 1, 6] and
                a[1] == [(101, 2, 1, 0), (127, 3, 1, 0)] and a[2] == (2, 1, 720, (-55, -55), 270), 'skill/attack')

        def pixels(tid, key):
            attack = images[tid + '.img'].parse().get('attack1').get('info')
            frames = []
            for ref in indexed(attack.get(key)):
                n, status = cms.resolve_uol(ref)
                require(status == 'ok', key)
                with cms.decode_scaled_canvas(n, cms.decode_canvas) as image:
                    frames.append((prop(n, 'delay'), prop(n, 'origin'), image.size,
                                   digest(image.convert('RGBA').tobytes())))
            return frames

        for key, expected in [('hit', [True, True]), ('ball', [False, True, True])]:
            original, reference = pixels('9410051', key), pixels('8150100', key)
            require(len(original) == len(reference) == len(expected) and
                    [x == y for x, y in zip(original, reference)] == expected and
                    [x[:3] for x in original] == [x[:3] for x in reference], key)
    print('9410051: five original dangling references, one complete candidate, 49 frame times, 2 slots, 4/5 effect images')


if __name__ == '__main__':
    main()
