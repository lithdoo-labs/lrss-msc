"""Read the pinned CMS079 slot, rank and destination metadata for #29–36."""
import csv
from collections import Counter
from contextlib import ExitStack

from probe import HERE, ROOT, child, cms, digest, fixed_source, indexed, load, prop, require


def properties(node, *names):
    return tuple(prop(node, name) for name in names)


def audit(images, skills, items):
    with (HERE / 'template-census.csv').open(encoding='utf8') as source:
        ids = [row['模板'].split('/')[1] for row in csv.DictReader(source)]
    require(len(ids) == 233, 'census size')
    slots, first, attached, banish = [], [], [], {}
    for ident in ids:
        root = images[ident + '.img'].parse()
        info = child(root, 'info')
        for s in indexed(child(info, 'skill')):
            slots.append((ident, int(s.name), *properties(s, 'skill', 'level', 'action', 'effectAfter')))
            if prop(s, 'skill') == 129:
                dest, = indexed(child(child(info, 'ban'), 'banMap'))
                banish[ident] = (prop(s, 'level'), *properties(dest, 'field', 'portal'))
        for a in root.children():
            if not a.name.startswith('attack'):
                continue
            attack = child(a, 'info')
            if prop(attack, 'doFirst') == 1:
                first.append((ident, a.name))
            for key in ('desease', 'disease'):
                if child(attack, key) is not None:
                    attached.append((ident, a.name, key, *properties(attack, key, 'level')))

    cores = ['8800000', '8800001', '8800002']
    counts = Counter(row[-1] for row in slots)
    require(counts == Counter({0: 93, None: 2, 176: 6, 750: 1, 900: 1}), 'delay counts')
    require([row for row in slots if row[-1] is None] ==
            [('8140600', 0, 140, 3, 1, None), ('8140600', 1, 141, 3, 1, None)], 'missing delay')
    require(sorted(first) == [(key, 'attack1') for key in ['8500001', '8510000', *cores]], 'doFirst')
    require(sorted(attached) == [('4230201', 'attack1', 'desease', 125, 1)] +
            [(key, name, 'disease', skill, level) for key in cores
             for name, skill, level in [('attack2', 120, 4), ('attack3', 123, 3)]], 'ordinary')
    require(banish == {'5090000': (5, 103000100, 'sp'), '6090001': (4, 211000000, 'sp'),
                       '6090003': (9, 222000000, 'sp')}, 'banMap')
    print(len(ids), 'templates', len(slots), 'slots', counts)
    print('doFirst', first, 'attached', attached, 'banish', banish)
    print('nonzero or missing delay', [row for row in slots if row[-1] != 0])
    print('id/level interval time prop effect mob affected')
    for number, rank in sorted({(s[2], s[3]) for s in slots} | {s[-2:] for s in attached}):
        if number not in (120, 122, 123, 124, 125, 127, 129, 140, 141):
            continue
        level = child(child(child(skills, str(number)), 'level'), str(rank))
        print(f'{number}/{rank}', *properties(level, 'interval', 'time', 'prop'),
              *(len(indexed(child(level, name))) for name in ('effect', 'mob', 'affected')))
    cure = child(items['Consume/0205.img'].parse(), '02050002')
    require(prop(child(cure, 'spec'), 'weakness') == 1, '2050002')
    print('2050002/spec/weakness=1')


if __name__ == '__main__':
    parser = ROOT / '.work/tools/wz-python'
    pins = load(ROOT / 'projects/world-travel/scripts/source-build/reviewed-pins.json')
    for file, sha in pins['parser']['files'].items():
        require(digest((parser / file).read_bytes()) == sha, file)
    cms.load_dependencies(parser)
    with ExitStack() as stack:
        archives = {}
        audit(fixed_source(stack, 'Mob', archives),
              fixed_source(stack, 'Skill', archives)['MobSkill.img'].parse(),
              fixed_source(stack, 'Item', archives))
