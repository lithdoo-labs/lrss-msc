"""Compare CMS079 skill variants, rider spellings and effect channels for #29–36."""
import csv
from collections import Counter, defaultdict
from contextlib import ExitStack

from probe import HERE, ROOT, child, cms, digest, fixed_source, indexed, load, prop, require


def audit(images, skills, consume, items):
    with (HERE / 'template-census.csv').open(encoding='utf8') as source:
        ids = {row['模板'].split('/')[1] for row in csv.DictReader(source)}
    require(len(ids) == 233, 'template count')
    slots, first, riders = [], [], []
    for name, image in sorted(images.items()):
        if not name.endswith('.img') or not name[:-4].isdigit():
            continue
        ident = name[:-4]
        root = image.parse()
        info = child(root, 'info')
        for s in indexed(child(info, 'skill')):
            sid, rank, act, delay = (prop(s, k) for k in ('skill', 'level', 'action', 'effectAfter'))
            level = child(child(child(skills, str(sid)), 'level'), str(rank))
            fx = tuple(k for k in ('effect', 'mob', 'affected') if indexed(child(level, k)))
            slots.append((ident, sid, rank, act, delay, fx))
        for a in root.children():
            if not a.name.startswith('attack'):
                continue
            attack = child(child(root, a.name), 'info')
            if prop(attack, 'doFirst') == 1:
                first.append((ident, a.name))
            for key in ('desease', 'disease'):
                if child(attack, key) is not None:
                    riders.append((ident, a.name, key, prop(attack, key), prop(attack, 'level')))
    require(len(slots) == 1078 and sum(s[4] is None for s in slots) == 21, 'full slot census')
    require(not any(s[4] is None and 'effect' in s[5] for s in slots), 'missing delay + effect')
    require([s for s in riders if s[2] == 'desease'] ==
            [('4230201', 'attack1', 'desease', 125, 1)], 'exceptional rider')
    require(sum(s[2:4] == ('disease', 125) for s in riders) == 17, 'other poison riders')
    for ident in ('2050002', '2900022', '2900032', '2383047', '2900024', '2900034', '2900037'):
        text = child(consume, ident)
        print(ident, prop(text, 'name'), prop(text, 'desc'))
    card = child(items['Consume/0238.img'].parse(), '02383047')
    spec = child(card, 'spec')
    require((prop(spec, 'defenseState'), prop(spec, 'prob')) == ('W', 10), 'weakness resistance')
    for label, subset in (('CMS079', None), ('MSC', ids)):
        rows = [s for s in slots if subset is None or s[0] in subset]
        grouped = defaultdict(list)
        for ident, sid, rank, act, delay, fx in rows:
            grouped[ident, sid].append((rank, act, delay))
        print(label, len(rows), 'slots', Counter(('effect' in s[-1], s[4] is None) for s in rows))
        print('repeated IDs', sum(len(rows) > 1 for rows in grouped.values()))
        print('different presentations', {k: v for k, v in grouped.items() if len({r[1:] for r in v}) > 1})
        print('doFirst', Counter(a for i, a in first if subset is None or i in subset))
        print('riders', Counter((key, sid) for i, _, key, sid, _ in riders if subset is None or i in subset))
        if subset:
            require(len(rows) == 103 and sum(len(v) > 1 for v in grouped.values()) == 6, 'product slots')
            require(all(len({r[1:] for r in v}) == 1 for v in grouped.values()), 'ambiguous display')
            print('missing or nonzero delay', [s for s in rows if s[4] != 0])
            print('repeated IDs in MSC', {k:v for k,v in grouped.items() if len(v)>1})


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
              fixed_source(stack, 'String', archives)['Consume.img'].parse(),
              fixed_source(stack, 'Item', archives))
