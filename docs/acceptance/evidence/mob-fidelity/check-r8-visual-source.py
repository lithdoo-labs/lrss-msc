"""Recheck the local archives and the two development references for r8/r9 visuals."""
from contextlib import ExitStack
import os
from pathlib import Path
import struct
import subprocess

from probe import ROOT, child, cms, digest, fixed_source, indexed, load, prop, require


def references():
    base = ROOT / '.work/references'
    revs = {'maplestory-v62-decomp': 'e7e4ca75337fbb9581127614f7de8b6bfa83e4be',
            'openms': '07994de02756356e3e025e3aca9e79433898d2c8'}
    for name, pin in revs.items():
        require(subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True,
                                        cwd=base / name).strip() == pin, name)
    root = base / 'maplestory-v62-decomp/src'

    def check(path, *patterns):
        source = path.read_text(encoding='utf-8')
        for pattern in patterns:
            require(pattern in source, f'{path.name} missing {pattern}')

    def lifted(chunk, *patterns):
        check(root / 'lifted/msmain' / f'chunk_{chunk}.c', *patterns)

    def function(address, *patterns):
        check(root / 'c/gmsv62' / f'FUN_{address}.c', *patterns)

    function('0042ded8', '0x14) / 3', 'uVar3 % uVar2', 'FUN_00861498()', '0x42e163')
    function('00861498', 'iVar1 <= iVar2', '(iVar2 - iVar3)', 'FUN_00518b2e()')
    function('0043093c', 'iVar5 == extraout_ECX[0xc]', 'extraout_ECX[9] + iVar1',
             ' < extraout_ECX[10]', 'uVar3 % 0x29', 'uVar3 % 300 + iVar5 + -0x96')
    lifted('0010c', '00430a46 imul eax, ecx', '00430a49 cdq', '00430a4a idiv esi')
    # Relative move uses a deadline on the layer clock. The alpha target
    # below has a literal deadline of 150, not the birth time plus 150.
    lifted('00109', '00428077 push 0x5ec')
    function('00427eb9', 'puVar4[7] = uVar3;')
    lifted('0010c', '00430a98 call 0x42a378', '00430a9d add eax, edi',
           '00430af3 call dword ptr [ecx + 0x94]', '00430b61 push 0x96',
           '00430b72 mov eax, dword ptr [ebx + 0x1c]', '00430b7b jne 0x430b8f',
           '00430b87 and eax, 0x3f', '00430b8a add eax, 0x80',
           '00430ba9 call 0x4113e5', '00430be8 call dword ptr [ecx + 0x90]')
    function('004113e5', '*param_1 + 0xe4')
    function('004304ea', '0x1a4 - iVar3', 'FUN_004113e5', 'iVar5 + 0x90')
    check(root / 'c/gr2d_dx8/FUN_50409e01.c', 'iVar5 + 0x34', 'uVar2 >> 0x18')
    check(root / 'c/gr2d_dx8/FUN_5040ba25.c', 'this + 0x34', 'iVar2 + 0x90')
    shape = root / 'c/shape2d'
    check(shape / 'FUN_5140809f.c', 'iVar1 - iVar2', 'param_2 - iVar2', 'LAB_514080d6')
    check(root / 'lifted/shape2d/chunk_14502.c', '514082d5 push dword ptr [0x51411afc]',
          '514082f1 call 0x51407fe1', '51408409 call 0x51407fe1',
          '5140812e idiv edi', '5140813c idiv edi')
    check(shape / 'FUN_51408b08.c', '% iVar2', '_DAT_5140d8c0', 'dVar1 + *param_1')
    check(base / 'openms/docs/asset-evidence.md', '5140828f', '51407fe1', '5140809f')
    check(base / 'openms/docs/original-resource-audit.md', '51408b08',
          'degrees = 360 * ((time - start) % period) / period')
    lifted('00173', '005ce3a9 lea ecx, [ebx + 0x98]', '005ce3b2 call 0x5d157a')
    lifted('00174', '005d158e mov dword ptr [esi + 0xc], eax')
    lifted('00171', '005c7a14 mov esi, dword ptr [esi + 0xa4]',
           '005c7ce9 call 0x87af10', '005c7cee fmul qword ptr [0x8e8ad0]',
           '005c7d31 fcomp qword ptr [0x8e8ac8]', '005c7d53 fcomp qword ptr [0x8ecb50]',
           '005c7ed0 push ebx', '005c80a8 call dword ptr [ecx + 0xa0]', '005c80cc neg esi',
           '005c810e call dword ptr [ecx + 0xa0]')
    function('005c775e', '0xaae', 'FUN_0042e5bf(unaff_EBP + -0x54)')
    lifted('0023a', '008e8ac8 add byte ptr [eax], al', '008e8aca add byte ptr [eax], al',
           '008e8acc add byte ptr [eax - 0x20b9bfaa], al', '008e8ad2 popal', '008e8ad3 jle 0x8e8ab1',
           '008e8ad5 movsd', '008e8ad6 dec esp', '008e8ad7 inc eax')
    turn = bytes(5) + bytes([0x80]) + struct.pack('<i', -0x20b9bfaa) + bytes([0x61, 0x7e, 0xdc, 0xa5, 0x4c, 0x40])
    threshold, scale = struct.unpack('<dd', turn)
    require(threshold == 90 and 57.2957 < scale < 57.2958, 'projectile heading')
    print('062 heading', turn.hex(), threshold, scale)
    function('005cb531', '0x9c3 < iVar6 - *(int *)(iVar3 + 0x144)', 'iVar3 * iVar6 + iVar6 / 2')
    function('005cdf7c', 'iVar5 + iVar5 / 2', 'extraout_ECX + 0x144) = *(undefined4 *)(unaff_EBP + -0x10)')
    function('005d0ab2', 'uVar5 = uVar5 % uVar1', 'FUN_005d112f(puVar3)')
    # The packet operand survives in edi through 005c446c. The property
    # read at 005c4408 instead contributes to a separate clock at +0x3c0.
    function('0042459a', 'iVar1 + 4')
    lifted('00170', '005c3efc mov dword ptr [ebp - 0x24], eax', '005c3f99 call 0x42459a',
           '005c3f9e mov dword ptr [ebp - 0x20], eax', '005c43dc push 0x474',
           '005c440d mov edi, dword ptr [ebp - 0x20]', '005c4426 mov dword ptr [ebx + 0x3c0], eax',
           '005c4469 mov eax, dword ptr [ebp - 0x24]', '005c446c add eax, edi',
           '005c4470 lea ecx, [ebx + 0x124]', '005c4476 mov dword ptr [ecx], eax')
    function('005c8974', 'FUN_0042b613()', '0x124) - *(int *)(unaff_EBP + -0x14) < 0',
             '0x488)', '0x48c)')
    function('00423ef1', 'iVar5 == 0x83', '0x424476')
    lifted('00108', '00423f55 push 0x10', '0042444b lea eax, [ebp - 0x6c]', '00424471 call 0x424b14')
    lifted('00109', '00424b5d sar eax, 1', '00424b90 fmul qword ptr [0x8e89d0]',
           '00424ba0 fild dword ptr [edi + 4]', '00424ba5 call 0x87ac9c',
           '00424cd2 push 3', '00424cf9 call 0x425067', '00424d14 call 0x40e53d',
           '00424d22 fmul qword ptr [0x8e89c8]', '00424d28 fadd qword ptr [ebp - 0x38]',
           '00424d2b call 0x87ac9c')
    lifted('0021e', '0087acab or ah, 0xc', '0087acb5 fistp qword ptr [ebp - 0xc]')
    lifted('00132', '004c9e01 fadd qword ptr [0x8e89d0]', '004c9e09 fsub qword ptr [0x8ea300]',
           '004c9e46 fadd qword ptr [0x8e89d0]', '004c9e4e fsub qword ptr [0x8ea300]')
    check(base / 'openms/client/src/world/drop-motion.js', 'value + 0.5 : value - 0.499999999')
    lifted('00109', '00424c23 push 0xa', '00424c2f sub eax, 0x3ff9eb5c', '00424c58 push 2')
    function('0042e5bf', '0x3d2', '*piVar6 + 0xd8', '0x3cc', '*piVar6 + 0xb4')
    function('005c5f49', 'FUN_005c634c(unaff_EBP + -0x18)', '*piVar1 + 0xd8')
    function('005c634c', 'FUN_005c63a6(uVar1,param_2)')
    function('005c63a6', '*param_3 = param_2 & 1')
    lifted('00171', 'fld qword ptr [0x8eacd8]', 'call 0x42dc18')
    lifted('0010b', '0042dc49 and ecx, 0xfffffe0c', '0042dc4f add ecx, 0x7d0',
           '0042dc76 fld qword ptr [0x8e8aa8]', '0042dc84 fstp qword ptr [esi + 0x190]')
    lifted('0010a', '00429050 fmul qword ptr [ebx + 0x180]', '00429065 fcomp qword ptr [0x8e8a78]')
    lifted('00132', '004c9daf fcom qword ptr [0x8e8a78]', '004c9dbc fld1',
           '004c9dcb fcom qword ptr [0x8e8a78]', '004c9dd8 fld1')
    # Data bytes disassembled as instructions. Overlapping entry points at aa4/aa8
    # fix the last two bytes, including the length of the relative jump.
    lifted('0023a', *(f'008eacd{i} add byte ptr [eax], al' for i in (7, 9, 'b')),
           '008eacdd add byte ptr [esi], bh', '008eacdf inc eax',
           *(f'008e8aa{i} xor esi, dword ptr [ebx]' for i in (8, 'a', 'c')),
           '008e8aad xor ebp, ebx', '008e8aaf aas', '008e8aae jmp 0x8e8aef')
    initial = bytes(5) + bytes([0, 0x3e, 0x40])
    factor = bytes([0x33])*6 + bytes([0xeb, 0x8e8aef-0x8e8ab0])
    require(struct.unpack('<dd', initial + factor) == (30., .85), 'quake constants')
    print('062 tremble', initial.hex(), factor.hex(), struct.unpack('<dd', initial + factor))
    check(base / 'openms/docs/hitboxes.md', 'mob projectile types1/2 and terrain/generated types3/4')
    check(base / 'openms/client/src/combat/mob-skill-status.js', 'const state = mob.skillStatus')


def main():
    references()
    parser = Path(os.getenv('WZ_PYTHON_CHECKOUT', ROOT / '.work/tools/wz-python')).resolve()
    pins = load(ROOT / 'projects/world-travel/scripts/source-build/reviewed-pins.json')
    for name, sha in pins['parser']['files'].items():
        require(digest((parser / name).read_bytes()) == sha, name)
    cms.load_dependencies(parser)
    archives = {}
    with ExitStack() as stack:
        mobs = fixed_source(stack, 'Mob', archives)
        skills = fixed_source(stack, 'Skill', archives)['MobSkill.img'].parse()

        def attack(tid, action=1):
            return child(child(mobs[f'{tid}.img'].parse(), f'attack{action}'), 'info')

        def values(node, keys):
            return tuple(prop(node, key) for key in keys.split())

        for tid, delay in [(8800000, 800), (8800001, 0), (8800002, 0)]:
            info = attack(tid)
            require(values(info, 'effectAfter attackAfter') == (delay, delay+1310), str(tid))
            require([prop(c, 'delay') for c in indexed(child(info, 'effect0'))] == [910, 400, 200], 'core')
        for tid, distance, delay in [(8800000, 100, 1100), (8800006, 150, 700)]:
            column = child(attack(tid, 2), 'effect0')
            require(values(column, 'effectType effectDistance randomPos delay') == (1, distance, 1, delay), 'columns')
        for tid, size in [(8800005, 3), (4240000, 4)]:
            node = child(attack(tid), 'effect')
            require(values(node, 'effectType delay x y fall start interval count duration') ==
                    (2, 1000, 105, 130, 400, 150, 90, 25, 500), 'scatter')
            require([[prop(f, 'delay') for f in indexed(c)] for c in indexed(node)] == [[100]*size]*3, 'variants')
            require({c.name for c in node.children() if not c.name.isdigit()} ==
                    set('x y fall start interval count duration effectType delay lt rb'.split()), 'scatter overrides')
            require(all({p.name for p in f.children()} <= {'delay','origin','z'}
                        for c in indexed(node) for f in indexed(c)), 'scatter frame overrides')
        ball = child(attack(4230119), 'ball')
        frame, = indexed(ball)
        require((prop(ball, 'rotatePeriod'), frame.width, frame.height, prop(frame, 'origin')) ==
                (200, 31, 30, (15, 15)), 'rotation')
        for tid, count in [(8143000, 3), (8170000, 5)]:
            require(values(child(attack(tid), 'range'), 'lt rb start areaCount attackCount') ==
                    ((-33, -109), (44, 4), -5, 9, count), 'ground areas')
        for tid, age in [(8800009, 1660), (8800010, 800)]:
            require(values(attack(tid), 'tremble attackAfter') == (1, age), 'tremble')
        buff = child(child(child(skills, '110'), 'level'), '1')
        for kind in ('effect', 'mob0'):
            require([prop(f, 'delay') for f in indexed(child(buff, kind))] == [100]*8, kind)
        for level in ('1', '3', '5', '7'):
            rule = child(child(child(skills, '131'), 'level'), level)
            groups = indexed(child(rule, 'tile'))
            require(len(groups) == 11 and all({c.name for c in g.children()} == {'0', '1'} for g in groups),
                    'mist tile overrides')
        births = fixed_source(stack, 'Effect', archives)['Summon.img'].parse()
        for key, delay, frame_delays in [('1', None, [None]*4), ('5', 660, [90]*12), ('6', 800, [100]*8)]:
            node = child(births, key)
            require(prop(node,'delay') == delay and [prop(f,'delay') for f in indexed(node)] == frame_delays,
                    'birth track ' + key)
        print('079', archives)


if __name__ == '__main__':
    main()
