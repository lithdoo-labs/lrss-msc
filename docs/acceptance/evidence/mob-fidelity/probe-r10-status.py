"""#36. Verify CMS079 player skill ranks, target affinities and shield slots."""
from contextlib import ExitStack

from probe import ROOT, child, cms, digest, fixed_source, indexed, load, prop, require


def audit(images, skills):
    for tid, element, expected in (
        ('8140600', 'F2H3', [(140, 3, None), (141, 3, None)]),
        ('8140555', 'F2I2L2S2', [(140, 4, 0)]),
    ):
        info = child(images[tid + '.img'].parse(), 'info')
        require(prop(info, 'elemAttr') == element and prop(info, 'boss') is None, tid)
        slots = [(prop(s, 'skill'), prop(s, 'level'), prop(s, 'effectAfter'))
                 for s in indexed(child(info, 'skill'))]
        require(slots == expected, 'shields')
        print(tid, element, slots)
    for sid, expected in (
        ('2211002', ('i', 90, None, 2, 6, (-200, -150), (200, 150))),
        ('5121005', (None, None, 600, 1, 6, (-300, -100), (-50, 15))),
    ):
        entry = child(child(skills[sid[:3] + '.img'].parse(), 'skill'), sid)
        rank = child(child(entry, 'level'), '30')
        fields = ('mad', 'damage', 'time', 'mobCount', 'lt', 'rb')
        result = (prop(entry, 'elemAttr'), *(prop(rank, k) for k in fields))
        require(result == expected, sid)
        print(sid, result)


if __name__ == '__main__':
    parser = ROOT / '.work/tools/wz-python'
    pins = load(ROOT / 'projects/world-travel/scripts/source-build/reviewed-pins.json')
    for file, sha in pins['parser']['files'].items():
        require(digest((parser / file).read_bytes()) == sha, file)
    cms.load_dependencies(parser)
    with ExitStack() as stack:
        archives = {}
        audit(fixed_source(stack, 'Mob', archives), fixed_source(stack, 'Skill', archives))
