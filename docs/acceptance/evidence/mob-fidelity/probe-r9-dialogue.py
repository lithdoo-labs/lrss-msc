"""#48. Compare numbered speech conditions with quest and pet definitions."""
from collections import Counter
from contextlib import ExitStack

from probe import ROOT, child, cms, digest, fixed_source, indexed, load, prop, require


def audit(images, quests, pets):
    rows = {}
    for key, image in images.items():
        info = child(image.parse(), 'info')
        talk = child(info, 'speak')
        groups = indexed(child(talk, 'con'))
        if groups:
            rows[key[:-4]] = [(prop(child(g,'quest'),'questID'), prop(child(g,'quest'),'state'),
                              prop(g, 'pet')) for g in groups]
        for line in indexed(talk):
            hp = prop(line, 'hp')
            if hp is not None and int(hp) >= prop(info, 'maxHP'):
                print('HP >= maxHP', key, hp, prop(info, 'maxHP'))
    print('numbered conditions', len(rows), Counter(len(v) for v in rows.values()))
    print('multiple conditions', {k:v for k,v in rows.items() if len(v)>1})
    require(rows['8220001'] == [(3105,2,None),(None,None,5000020)], 'quest/pet groups')
    require(prop(child(pets,'5000020'),'name') == '小白雪人', 'pet')
    require(rows['8220006'] == [(3515,2,None),(3530,2,None)], 'parallel quests')
    check = quests['Check.img'].parse()
    names = quests['QuestInfo.img'].parse()
    for key in ('3515','3530','3105','3106','3107','3109'):
        quest = child(check, key)
        start, end = child(quest,'0'), child(quest,'1')
        prior = [(prop(x,'id'),prop(x,'state')) for x in indexed(child(start,'quest'))]
        goals = [(prop(x,'id'),prop(x,'count')) for x in indexed(child(end,'mob'))]
        print(key, prop(child(names,key),'name'), prop(start,'lvmin'), prior,
              len(indexed(child(start,'job'))), goals)
        if key in ('3515','3530'):
            require(prior == [(3514,2)] and goals == [(8200009,999)], key)
        if key == '3109':
            require(prior == [(3107,2)] and goals == [(8220001,1)], key)


if __name__ == '__main__':
    parser = ROOT / '.work/tools/wz-python'
    pins = load(ROOT / 'projects/world-travel/scripts/source-build/reviewed-pins.json')
    for file, sha in pins['parser']['files'].items():
        require(digest((parser / file).read_bytes()) == sha, file)
    cms.load_dependencies(parser)
    with ExitStack() as stack:
        archives = {}
        audit(fixed_source(stack, 'Mob', archives), fixed_source(stack, 'Quest', archives),
              fixed_source(stack, 'String', archives)['Pet.img'].parse())
