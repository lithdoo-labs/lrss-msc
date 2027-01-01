"""Check only residual 37/39/40/42 against pinned CMS079 metadata."""
import json
import os
import subprocess
from contextlib import ExitStack
from pathlib import Path

from probe import ROOT, child, cms, digest, fixed_source, indexed, load, prop, require


def main():
    parser = Path(os.environ.get('WZ_PYTHON_CHECKOUT', ROOT / '.work/tools/wz-python')).resolve()
    pins = load(ROOT / 'projects/world-travel/scripts/source-build/reviewed-pins.json')
    for name, sha in pins['parser']['files'].items():
        require(digest((parser / name).read_bytes()) == sha, name)
    cms.load_dependencies(parser)
    module = './projects/world-travel/systems/adventure-map/combat/mob/mob-removal.mjs'
    with ExitStack() as stack:
        archives = {}
        mobs = fixed_source(stack, 'Mob', archives)
        skills = fixed_source(stack, 'Skill', archives)['MobSkill.img'].parse()
        timed = {}
        for tid in ('4090000', '5090000', '6090001', '6090003', '9300101', '9410051',
                    '9500200', '9500201', '9500202', '9500203', '9500204', '8520000'):
            info = child(mobs[tid+'.img'].parse(), 'info')
            raw = prop(info, 'removeAfter')
            require(not indexed(child(info, 'revive')) and child(info, 'selfDestruction') is None, tid)
            if tid == '8520000':
                require(raw == '129600', tid)
            else:
                timed[tid] = int(raw)
        script = f"import {{removalRows}} from '{module}';console.log(JSON.stringify(removalRows({json.dumps(list(timed))})))"
        rows = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', script], cwd=ROOT))
        require(rows == [dict(templateId=k, removeAfter=v) for k, v in timed.items()], 'WT timed placements')
        print('removeAfter', timed, '8520000 string 129600')

        parent = mobs['6400004.img'].parse()
        parts = [str(n.value) for n in indexed(child(child(parent, 'info'), 'revive'))]
        require(parts == ['6300004', '6300004'], 'split')
        print('6400004 die1', [prop(n, 'delay') for n in indexed(child(parent, 'die1'))], 'revive', parts)
        mob = mobs['6300004.img'].parse()
        info = child(mob, 'info')
        trigger = child(info, 'selfDestruction')
        require([prop(trigger, k) for k in ('action', 'hp')] == [1, 5000], 'selfDestruction')
        require(prop(info, 'maxHP') == 38000 and prop(child(child(mob, 'attack1'), 'info'), 'attackAfter') == 480,
                '6300004 stats/ordinary attack')

        def frames(action):
            result = []
            for node in indexed(child(mob, action)):
                with cms.decode_scaled_canvas(node, cms.decode_canvas) as image:
                    result.append((prop(node, 'delay'), prop(node, 'origin'), image.size,
                                   digest(image.convert('RGBA').tobytes())))
            return result
        death = frames('die1')
        require(death == frames('attack1') and [f[0] for f in death] == [120]*8+[300], '6300004 presentation')
        print('6300004 attack1 and die1 same nine frames, origin, duration, pixels')
        skill = skills.get('110').get('level').get('1')
        for kind in ('effect', 'mob0'):
            delays = [prop(n, 'delay') for n in indexed(child(skill, kind))]
            require(sum(delays) == 800, kind)
            print('110/1', kind, delays)


if __name__ == '__main__':
    main()
