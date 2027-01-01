"""Derive WT loops, names and conditional speech from the pinned CMS079 archives."""
import csv
import json
import os
import re
import sys
from contextlib import ExitStack
from pathlib import Path

from probe import HERE, ROOT, child, cms, digest, fixed_source, indexed, inspect, load, prop, require


def check_dialogue(images):
    # Count direct definitions once per template. Do not inherit speech via info/link.
    total = deaths = conditional = 0
    for key in sorted(images):
        if not re.fullmatch(r'\d{7}\.img', key):
            continue
        root = images[key].parse()
        actions = [node.name for node in root.children()
                   if node.name != 'info' and node.child('speak') is not None]
        if not actions:
            continue
        total += 1
        info = child(child(root, 'info'), 'speak')
        require(info is not None, f'{key}: missing speech definition')
        con = child(info, 'con')
        if any(name.startswith('die') for name in actions):
            deaths += 1
            conditional += int(con is not None)
        if key == '8220001.img':
            quest = child(child(con, '0'), 'quest')
            hp, death = child(info, '0'), child(child(root, 'die1'), 'speak')
            speech = dict(questId=prop(quest, 'questID'), state=prop(quest, 'state'), petId=prop(child(con, '1'), 'pet'),
                          hp=prop(hp, 'hp'), prob=prop(death, 'prob'), chatBalloon=prop(info, 'chatBalloon'))
            require(list(speech.values()) == [3105, 2, 5000020, 100000, 100, 0], 'Recheck speech conditions')
            speech['death'] = prop(death, '0')
            speech['lines'] = [s.value for s in indexed(hp)]
            require(len(speech['lines']) == 2 and len(indexed(death)) == 1, 'Recheck speech lines')
    print('action speech, death speech, death with conditions:', total, deaths, conditional)
    require((total, deaths, conditional) == (37, 35, 16), 'Recheck direct speech definitions')
    # Alternative pets and quests occur in the same indexed structure. This
    # supports comparing OR, without claiming the caller's boolean operation.
    for tid, expected in {
        '5220002': [(2222, 2, None), (None, None, 5000011), (None, None, 5000026)],
        '6220000': [(2213, 2, None), (None, None, 5000009), (None, None, 5000010)],
        '8220001': [(3105, 2, None), (None, None, 5000020)],
        '8220006': [(3515, 2, None), (3530, 2, None)],
    }.items():
        conditions = images[tid + '.img'].parse().get('info').get('speak').get('con')
        rows = [(prop(child(c, 'quest'), 'questID'), prop(child(c, 'quest'), 'state'), prop(c, 'pet'))
                for c in indexed(conditions)]
        require(rows == expected, 'Recheck speech condition groups ' + tid)
    return speech


def catalog():
    parser = Path(os.environ.get('WZ_PYTHON_CHECKOUT', ROOT / '.work/tools/wz-python')).resolve()
    for name, sha in load(ROOT / 'projects/world-travel/scripts/source-build/reviewed-pins.json')['parser']['files'].items():
        require(digest((parser / name).read_bytes()) == sha, name)
    cms.load_dependencies(parser)
    names, hidden, loops, archives = {}, {}, {}, {}
    with ExitStack() as stack:
        images = fixed_source(stack, 'Mob', archives)
        speech = check_dialogue(images)
        bubble = fixed_source(stack, 'UI', archives)['ChatBalloon.img'].parse().get(str(speech['chatBalloon']))
        require(prop(bubble, 'clr') == -16777216 and
                [(bubble.get(k).width, bubble.get(k).height) for k in ('nw', 'c', 'arrow')]
                == [(6, 6), (12, 14), (13, 13)], 'Recheck dialogue presentation')
        strings = fixed_source(stack, 'String', archives)['Mob.img'].parse()
        for row in csv.DictReader((HERE / 'template-census.csv').read_text(encoding='utf8').splitlines()):
            if row['BB地图']:
                continue
            tid = row['模板'].removeprefix('Mob/')
            info = child(images[tid + '.img'].parse(), 'info')
            names[tid] = prop(child(strings, str(int(tid))), 'name')
            require(names[tid] and names[tid] == row['079名称'], tid)
            flags = [key for key in ('hideName', 'HPgaugeHide', 'damagedByMob') if prop(info, key) == 1]
            if flags:
                hidden[tid] = flags
            art = inspect(images, tid)['art']
            for action in ('stand', 'move', 'fly'):
                pose = child(images[art + '.img'].parse(), action)
                if prop(pose, 'zigzag') != 1:
                    continue
                delays = [prop(frame, 'delay') for frame in indexed(pose)]
                require(tid not in loops and len(delays) > 2 and all(type(ms) is int and ms > 0 for ms in delays), tid)
                loops[tid] = [action, *delays]
    require((len(names), len(loops), len(hidden)) == (207, 13, 4), 'Recheck WT coverage')
    text = '// Generated from CMS079 Mob.wz and String.wz by docs/acceptance/evidence/mob-fidelity/wt-display.py.\n'
    for name, rows in [('mobNames', names), ('hiddenNames', hidden), ('zigzagActions', loops)]:
        text += f'export const {name} = Object.freeze({{\n'
        for tid, value in sorted(rows.items()):
            raw = json.dumps(value, ensure_ascii=False)
            text += f"  '{tid}': " + (raw if type(value) is str else f'Object.freeze({raw})') + ',\n'
        text += '});\n'
    lines = json.dumps(speech.pop('lines'), ensure_ascii=False)
    text += 'export const speech8220001 = Object.freeze({\n'
    for name, value in speech.items():
        text += f'  {name}: {json.dumps(value, ensure_ascii=False)},\n'
    return text + f'  lines: Object.freeze({lines}),\n}});\n'


if __name__ == '__main__':
    target = ROOT / 'projects/world-travel/systems/adventure-map/combat/mob/mob-display-source.mjs'
    output = catalog()
    if '--write' in sys.argv:
        target.write_text(output, encoding='utf8')
    else:
        require(target.read_text(encoding='utf8') == output, 'Stale WT mob display metadata')
    print('CMS079 checked 207 WT names, 4 hidden templates, 13 zigzag actions, 8220001 speech and balloon')
