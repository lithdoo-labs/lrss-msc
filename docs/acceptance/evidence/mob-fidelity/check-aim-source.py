"""Inspect CMS079 reaction and aim metadata from the pinned local archives."""
import csv
import os
import struct
from collections import Counter
from contextlib import ExitStack
from pathlib import Path

from probe import HERE, ROOT, child, cms, digest, fixed_source, indexed, load, prop, require


def check_constants():
    lifted = ROOT / '.work/references/maplestory-v62-decomp/src/lifted/msmain'
    fog = (lifted / 'chunk_0023a.c').read_text(encoding='utf-8')
    require('008e89c3 add byte ptr [eax - 0x65ffbdb2], cl' in fog, 'fog displacement')
    require(all(f'008e89c{i:x} cdq' in fog for i in range(9, 14)), 'fog middle bytes')
    require('008e89ce jmp 0x8e8a12' in fog, 'fog jump')
    # Only the final byte of the disp32 operand falls inside the double.
    prefix = struct.pack('<i', -0x65ffbdb2)[-1:] + bytes([0x99])*5
    near = prefix + bytes([0xe9, 0x8e8a12 - 0x8e89d3])
    short = prefix + bytes([0xeb, 0x8e8a12 - 0x8e89d0])
    scale = (lifted / 'chunk_0023b.c').read_text(encoding='utf-8')
    require(all(f'008ecb6{i} xor esi, dword ptr [ebx]' in scale for i in [0, 2, 4]), 'scale')
    require('008ecb66 jecxz 0x8ecba7' in scale, 'scale displacement')
    slope = bytes([0x33])*6 + bytes([0xe3, 0x8ecba7 - 0x8ecb68])
    for name, raw in [('008ecb60', slope), ('008e89c8 near', near), ('008e89c8 short', short)]:
        print(name, raw.hex(' '), struct.unpack('<d', raw)[0])
    require(struct.unpack('<d', slope)[0] == .6 and struct.unpack('<d', near)[0] == .8, 'scale candidates')


def check_release():
    refs = ROOT / '.work/references'
    lifted = refs / 'maplestory-v62-decomp/src/lifted/msmain'
    for chunk, anchors in {
        133: ['004cd56d call 0x4cdcac'],
        146: ['00518b42 mov dword ptr [esi + 0xc], eax'],
        171: ['005c85e2 lea eax, [esi + 8]', '005c85f4 call dword ptr [0x97b5a0]'],
        173: ['005ce378 call 0x87ac9c', '005ce38e call 0x87ac9c', '005ce39b fmul qword ptr [0x8ecb58]',
              '005ce3a1 fidiv dword ptr [esi + 0x68]', '005ce598 call 0x5d1704'],
        176: ['005db963 push 0x64', '005db96b push 0xabf', '005db9a5 mov dword ptr [eax + 0x68], edi'],
        217: ['00860652 call 0x861b8b'],
        218: ['00862206 jge 0x862214', '008625b5 jle 0x8625c0', '0086272c setge al'],
    }.items():
        code = (lifted / f'chunk_{chunk:05d}.c').read_text(encoding='utf-8')
        for anchor in anchors:
            require(anchor in code, anchor)
    om = refs / 'openms'
    require('0066deeb' in (om / 'docs/hitboxes.md').read_text(encoding='utf-8'), 'OpenMS pending record')
    runtime = (om / 'client/src/combat/offline-field.js').read_text(encoding='utf-8')
    require(runtime.count('placeBody(mob.attackBody, attack.rectangle, mob, mobFlipped(mob))') >= 2, 'OpenMS release')


def main():
    check_constants()
    check_release()
    rectangles, speeds = Counter(), Counter()
    parser = Path(os.environ.get('WZ_PYTHON_CHECKOUT', ROOT / '.work/tools/wz-python')).resolve()
    for name, sha in load(ROOT / 'projects/world-travel/scripts/source-build/reviewed-pins.json')['parser']['files'].items():
        require(digest((parser / name).read_bytes()) == sha, name)
    cms.load_dependencies(parser)
    archives, counts, radii = {}, Counter(), []
    with ExitStack() as stack:
        mobs = fixed_source(stack, 'Mob', archives)
        skills = fixed_source(stack, 'Skill', archives)
        punch = child(child(skills['512.img'].parse(), 'skill'), '5121007')
        print('5121007', [a.value for a in indexed(child(punch, 'action'))],
              prop(indexed(child(punch, 'level'))[0], 'attackCount'))
        rows = csv.DictReader((HERE / 'template-census.csv').read_text(encoding='utf-8-sig').splitlines())
        for row in rows:
            tid = row['模板'].split('/')[1]
            art = row['画面来源'].split('/')[1]
            root = mobs[art + '.img'].parse()
            if tid in ['9400505', '8150000']:
                info = child(mobs[tid + '.img'].parse(), 'info')
                print(tid, 'pushed', prop(info, 'pushed'), 'hit1',
                      [prop(f, 'delay') for f in indexed(child(root, 'hit1'))])
            for node in root.children():
                if not node.name.startswith('attack'):
                    continue
                data = child(child(root, node.name), 'info')
                kind = prop(data, 'type')
                product = 'BB' if row['BB地图'] else 'WT'
                if kind == 0:
                    rectangles[product] += 1
                if kind == 2:
                    speeds[prop(data, 'bulletSpeed')] += 1
                if kind not in (1, 2):
                    continue
                counts[product, kind] += 1
                spec = child(data, 'range')
                radius = prop(spec, 'r')
                radii.append(radius)
                if product == 'BB' or tid in ['9400505', '6230600']:
                    print(tid, node.name, kind, prop(spec, 'sp'), radius, prop(data, 'attackAfter'))
        print(counts, 'negative radius', sum(r < 0 for r in radii))
        print('rectangles', rectangles, 'projectile speeds', speeds)
        require(rectangles == {'WT': 29, 'BB': 27}, 'unexpected rectangles')
        require(speeds == {None: 17, 140: 2, 150: 1}, 'projectile speed overrides')
        require(counts == {('WT', 1): 35, ('WT', 2): 19, ('BB', 1): 5, ('BB', 2): 1}, 'unexpected attacks')
        fog = child(child(skills['MobSkill.img'].parse(), '131'), 'level')
        for level in ['1', '3', '5', '7']:
            rule = child(fog, level)
            groups = [indexed(group) for group in indexed(child(rule, 'tile'))]
            require([len(g) for g in groups] == [2]*11, level)
            print('131/'+level, prop(rule, 'lt'), prop(rule, 'rb'), [g[0].height for g in groups])


if __name__ == '__main__':
    main()
