"""#39/40/42/44. Join 079 lifecycle metadata by the template ID actually used."""
from collections import Counter, defaultdict
from contextlib import ExitStack
import csv
import re

from probe import HERE, ROOT, child, cms, digest, fixed_source, indexed, load, prop, require


def gates():
    root = ROOT / '.work/references'
    folder = root / 'maplestory-v62-decomp/src/lifted/msmain'
    instructions = {}
    for suffix in ('10c','135','170','171','172','174','175'):
        text = (folder / f'chunk_00{suffix}.c').read_text(encoding='utf8')
        instructions.update(re.findall(r'/\* ([0-9a-f]{8}) (.*?) \*/', text))
    for row in """
00430906 add ecx, 4
00430909 call 0x4371d2
004d4bc5 cmp dword ptr [ecx + 8], edi
004d4bcd mov dword ptr [eax], edx
004d4be7 mov dword ptr [ecx + 4], edx
004d4bf6 dec dword ptr [esi + 0xc]
005c47c0 call 0x4308f4
005c47c9 je 0x5c49c5
005cbf78 lea ecx, [ebx + 0x404]
005cbf7e call 0x5d1961
005c9336 mov eax, dword ptr [ebx + 0x410]
005c9379 js 0x5c9506
005c94fb lea ecx, [ebx + 0x404]
005c9501 call 0x5d199f
005d1aa2 dec dword ptr [ecx + 8]
005c4e5e cmp dword ptr [esi + 0x40c], 0
005c4e72 mov esi, dword ptr [esi + 0x410]
005d637a lea ecx, [esi + 4]
005d6381 call 0x4371d2
005d6407 lea ecx, [esi + 0x30]
005d640a call 0x5d6644
005d6471 lea ecx, [esi + 0x1c]
005d6474 call 0x5d66f8
005d6480 call 0x4d4b97
005d5ec3 mov esi, dword ptr [ebx + 0x28]
005d5ef0 mov esi, dword ptr [ebx + 0x3c]
005d5f36 call 0x5c4e5b
005d5f3d jg 0x5d5f7e
005d5f40 lea ecx, [ebx + 0x30]
005d5f76 lea ecx, [ebx + 0x44]
005d5f8f mov esi, dword ptr [ebx + 0x50]
005d5fee jg 0x5d6039
005d6027 call 0x4308f4
005d602e je 0x5d6002
005d6032 call 0x5c549f
""".strip().splitlines():
        address, op = row.split(' ',1)
        require(instructions.get(address) == op, row)
    offline = (root / 'openms/client/src/combat/offline-mobs.js').read_text(encoding='utf8')
    require('mob.developmentSpawn && mob.state === "dead"' in offline and
            'Math.max(MOB_POLICY.respawnMs, duration)' in offline, 'offline retirement')
    print('062 lookup, pending list and linked release, OpenMS offline branch OK')


def audit(images, skills):
    with (HERE / 'template-census.csv').open(encoding='utf8') as source:
        product = {row['模板'].split('/')[1] for row in csv.DictReader(source)}
    timed, death, successors, casters = {}, {}, {}, {}
    templates = set()
    for name, image in images.items():
        if not name.endswith('.img') or not name[:-4].isdigit():
            continue
        tid = name[:-4]
        templates.add(tid)
        info = child(image.parse(), 'info')
        if prop(info, 'removeAfter') is not None:
            timed[tid] = prop(info, 'removeAfter')
        sd = child(info, 'selfDestruction')
        if sd:
            death[tid] = tuple((key.name, key.value) for key in sd.children())
        targets = [str(k.value).zfill(7) for k in indexed(child(info, 'revive'))]
        if targets:
            successors[tid] = targets
        ranks = [prop(slot,'level') for slot in indexed(child(info, 'skill')) if prop(slot,'skill') == 200]
        if ranks:
            casters[tid] = ranks
    levels = child(child(skills, '200'), 'level')
    summoned = {int(n.name): [str(k.value).zfill(7) for k in indexed(n)]
                for n in levels.children() if n.name.isdigit()}
    print('all', len(templates), 'removeAfter', len(timed), Counter(timed.values()))
    print('all destruction', len(death), death)
    print('200 ranks',len(summoned),'missing targets',set(sum(summoned.values(), []))-templates)
    print('revive parents',len(successors),'missing targets',set(sum(successors.values(), []))-templates)
    for label, subset in [('CMS079',templates),('MSC',product)]:
        groups = {'timed':set(timed) & subset,'destruct':set(death) & subset,
                  'uses200':set(casters) & subset,'revives':set(successors) & subset}
        children = defaultdict(list)
        revived = defaultdict(list)
        for tid in sorted(groups['uses200']):
            for rank in casters[tid]:
                for target in summoned[rank]:
                    children[target].append((tid,rank))
        for tid in sorted(groups['revives']):
            for target in successors[tid]:
                revived[target].append(tid)
        groups['from200'] = set(children)
        groups['fromRevive'] = set(revived)
        print(label, {k:len(v) for k,v in groups.items()})
        for i, key in enumerate(groups):
            for other in list(groups)[i+1:]:
                overlap = groups[key] & groups[other]
                if overlap:
                    print(key, other, len(overlap), sorted(overlap)[:25])
        if label == 'CMS079':
            require(len(templates)==1614 and len(timed)==135 and len(successors)==161 and len(death)==12, label)
            require(len(groups['timed'] & groups['revives'])==25, 'timed parents')
            require(groups['timed'] & groups['destruct']=={'9400566'}, 'timed self-destruction')
        if label == 'MSC':
            require(groups['timed'] & groups['uses200']=={'8520000'}, 'timed caster')
            require(not (groups['timed'] & (groups['revives'] | groups['destruct'] |
                    groups['from200'] | groups['fromRevive'])), 'timed children or after-effects')
            require(groups['from200'] & groups['revives']=={'6400004'}, 'nested successors')
            require(successors['6400004']==['6300004','6300004'], 'split slots')
            print('timed', {i:timed[i] for i in sorted(groups['timed'])})
            for tid in sorted(groups['from200'] | groups['fromRevive']):
                if tid in timed or tid in death or tid in successors or tid in casters:
                    print('nested', tid,'summoners',Counter(children[tid]),'parents',Counter(revived[tid]))
    print('timed targets even unused ranks',Counter(i for g in summoned.values() for i in g if i in timed))


if __name__ == '__main__':
    gates()
    parser = ROOT / '.work/tools/wz-python'
    pins = load(ROOT / 'projects/world-travel/scripts/source-build/reviewed-pins.json')
    for file, sha in pins['parser']['files'].items():
        require(digest((parser / file).read_bytes()) == sha, file)
    cms.load_dependencies(parser)
    with ExitStack() as stack:
        archives = {}
        audit(fixed_source(stack, 'Mob', archives),
              fixed_source(stack, 'Skill', archives)['MobSkill.img'].parse())
