"""Read-only source probes for the residual review. Never export media."""
import csv
import io
import os
import struct
import wave
from collections import Counter
from contextlib import ExitStack
from pathlib import Path

from probe import HERE, ROOT, child, cms, digest, fixed_source, indexed, load, prop, require


def audio_probe(banks):
    codec = cms.Codec(None, ['Sound'])
    for tid, key in [('6130200', 'CharDam1'), ('8141300', 'Die')]:
        sound, status = cms.resolve_uol(banks.get(tid).get(key))
        require(status == 'ok' and isinstance(sound, cms.WzSoundProperty), tid)
        data = codec.sound_bytes(sound)
        fmt = struct.unpack('<HHIIHHH', sound.header[52:])
        require(fmt == (1, 2, 44100, 176400, 4, 16, 0), f'{tid}: unexpected wave format {fmt}')
        require(len(data) == sound.value and len(data) % 4 == 0 and any(data), tid)
        # A lossless in-memory container round trip checks the interpretation.
        stream = io.BytesIO()
        with wave.open(stream, 'wb') as out:
            out.setparams((2, 2, 44100, 0, 'NONE', ''))
            out.writeframes(data)
        stream.seek(0)
        with wave.open(stream, 'rb') as src:
            require(src.readframes(src.getnframes()) == data, tid)
            print(tid, key, fmt, len(data), src.getnframes(), sound.length_ms, digest(data))
    for tid in ['6230300', '9410051']:
        for n in banks.get(tid).children():
            _, status = cms.resolve_uol(n)
            if status == 'dangling':
                print(tid, n.name, status, n.value)
    print('6130200 case candidates', [n.name for n in banks.get('6130200').children()
                                      if n.name.casefold() == 'chardam1'])


def main():
    parser = Path(os.environ.get('WZ_PYTHON_CHECKOUT', ROOT / '.work/tools/wz-python')).resolve()
    for name, sha in load(ROOT / 'projects/world-travel/scripts/source-build/reviewed-pins.json')['parser']['files'].items():
        require(digest((parser / name).read_bytes()) == sha, name)
    cms.load_dependencies(parser)
    archives = {}
    rows = list(csv.DictReader((HERE / 'template-census.csv').read_text(encoding='utf-8-sig').splitlines()))
    with ExitStack() as stack:
        images = fixed_source(stack, 'Mob', archives)
        skills = fixed_source(stack, 'Skill', archives)['MobSkill.img'].parse()
        summons = fixed_source(stack, 'Effect', archives)['Summon.img'].parse()
        audio_probe(fixed_source(stack, 'Sound', archives)['Mob.img'].parse())
        missing, timed, destruction, linked, z = Counter(), {}, {}, [], []
        bindings = []
        for row in rows:
            tid = row['模板'].split('/')[1]
            art = row['画面来源'].split('/')[1]
            info = child(images[tid+'.img'].parse(), 'info')
            for slot in indexed(child(info, 'skill')):
                bindings.append((prop(slot, 'skill'), prop(slot, 'level')))
            root = images[art+'.img'].parse()
            if prop(info, 'removeAfter') is not None:
                timed[tid] = prop(info, 'removeAfter')
                if indexed(child(info, 'revive')):
                    linked.append(tid)
            event = child(info, 'selfDestruction')
            if event is not None:
                destruction[tid] = [prop(event, name) for name in ('action', 'hp')]
            for node in root.children():
                if node.name == 'info':
                    continue
                frames = indexed(child(root, node.name))
                delays = [prop(f, 'delay') for f in frames]
                if not row['BB地图'] and None in delays:
                    missing[node.name] += delays.count(None)
                    if len(frames) > 1:
                        print('partial clock', tid, node.name, delays)
                for i, frame in enumerate(frames):
                    if prop(frame, 'z') is not None:
                        z.append((tid, node.name, i, prop(frame, 'z')))
        print('WT missing', missing, 'frame z', z)
        print('removeAfter', timed, 'also revive', linked, 'selfDestruction', destruction)
        print('slots and distinct levels', len(bindings), len(set(bindings)))
        for k, level in sorted(set(bindings)):
            rule = child(child(child(skills, str(k)), 'level'), str(level))
            if k == 131:
                print(k, level, prop(rule, 'lt'), prop(rule, 'rb'),
                      [len(indexed(tile)) for tile in indexed(child(rule, 'tile'))])
            if k == 200:
                effect = str(prop(rule, 'summonEffect'))
                clip = child(summons, effect)
                print(k, level, effect, prop(clip, 'delay'), [prop(f, 'delay') for f in indexed(clip)])
    print(archives)


if __name__ == '__main__':
    main()
