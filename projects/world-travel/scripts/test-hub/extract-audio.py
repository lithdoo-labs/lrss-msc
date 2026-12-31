"""Extract the final hub's reachable MP3s using the reviewed CMS079 parser."""
from contextlib import ExitStack
from hashlib import file_digest, sha256
from pathlib import Path
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'wz_fsdb'))
import convert_cms as cms

# Audited exceptions in the pinned archive. Never substitute a nearby template.
NO_BANK = {'9300101', '9500200', '9500201', '9500202', '9500203', '9500204'}
NO_BANK.update({'4090000', '9400505', '9400614', '9400615', '9400616', '9400617', '9400618',
                '9400619', '9400620', '9400621', '9400622', '9400655', '9400656', '9400657'})
NO_CLIP = {'Mob/8220001/Skill2', 'Mob/4130103/CharDam1', 'Mob/4240000/Skill1', 'Mob/7130100/CharDam1'}
NO_CLIP.update('Mob/' + tid + '/Skill1' for tid in ('3230300', '3230301', '4230103', '5130101', '5130102', '5150000'))
DANGLING = {'Attack1', 'CharDam1', 'Damage', 'Die', 'Skill1'}


def extract(selection, parser, root, out):
    cms.load_dependencies(parser)
    manifest = json.loads((root / 'manifest.json').read_text(encoding='utf8'))
    expected = {row['path']: row['sha256'] for row in manifest['archives']}
    hashes, coverage, resources = {}, [], {}
    plan = dict(formatVersion=1, maps={}, mobs={}, skills={})
    codec = cms.Codec(None, ['Sound'])

    def images(stack, name):
        with (root / name).open('rb') as source:
            hashes[name] = file_digest(source, 'sha256').hexdigest()
        if hashes[name] != expected[name]:
            raise ValueError('Unexpected archive ' + name)
        archive = cms.open_package(root, name)
        stack.callback(archive.close)
        return dict(archive.root.walk_images())

    def sound(node, path, dest, key):
        row = dict(path=path, key=key)
        coverage.append(row)
        if node is None:
            if path.split('/')[1] in NO_BANK or path in NO_CLIP:
                row['silent'] = 'absent'
                return
            raise ValueError('Missing sound ' + path)
        if cms.is_uol(node):
            row['link'] = node.value
        source, status = cms.resolve_uol(node)
        if status == 'dangling' and (path == 'Mob/6230300/CharDam1' or
                                     (path.startswith('Mob/9410051/') and key in DANGLING)):
            row['silent'] = status
            return
        if status != 'ok' or not isinstance(source, cms.WzSoundProperty):
            raise ValueError('Invalid audio link ' + path)
        data = codec.sound_bytes(source)
        digest = sha256(data).hexdigest()
        row.update(sha256=digest, bytes=len(data), durationMs=source.length_ms)
        if path in ('Mob/8141300/Die', 'Mob/6130200/CharDam1') and codec.sound_ext(data) == 'bin':
            row['silent'] = 'unsupported-format'
            return
        if codec.sound_ext(data) != 'mp3' or len(data) != source.value:
            raise ValueError('Invalid MP3 ' + path)
        if digest not in resources:
            resources[digest] = path
            (out / (digest + '.mp3')).write_bytes(data)
        dest[key] = digest

    with ExitStack() as stack:
        maps = images(stack, 'Map.wz')
        sounds = images(stack, 'Sound.wz')
        songs = {}
        for mid in selection['maps']:
            info = maps[f'Map/Map{mid[0]}/{mid}.img'].parse().get('info')
            track = info.get('bgm').value
            if track not in songs:
                book, title = track.split('/')
                sound(sounds[book + '.img'].parse().get(title), track, songs, track)
            plan['maps'][mid] = songs[track]
        if selection['mode'] == 'full':
            skills = sounds['Skill.img'].parse()
            for skill in selection['skills']:
                sound(skills.get(skill).get('Use'), 'Skill/' + skill + '/Use', plan['skills'], skill)
                if skills.get(skill).get('Hit'):
                    sound(skills.get(skill).get('Hit'), 'Skill/' + skill + '/Hit', plan['skills'], 'hit' + skill)
                if skill == '5101004':
                    sound(skills.get(skill).get('Loop'), 'Skill/' + skill + '/Loop', plan['skills'], 'loop' + skill)
            mobs = sounds['Mob.img'].parse()
            for tid, names in selection['mobs'].items():
                bank = mobs.get(tid)
                clips = plan['mobs'][tid] = {}
                for name in names:
                    actual = 'skill1' if name == 'Skill1' and tid in ('8140600', '8141300') else name
                    node = bank.get(actual) if bank is not None else None
                    sound(node, 'Mob/' + tid + '/' + actual, clips, name)
    plan['resources'] = {h: dict(namespace='resource.Sound', key=path, contentVersion='sha256:' + h)
                         for h, path in resources.items()}
    return dict(plan=plan, archives=hashes, coverage=coverage)


if __name__ == '__main__':
    parser, root, out = map(Path, sys.argv[1:])
    result = extract(json.loads((out / 'selection.json').read_text('utf8')), parser, root, out)
    (out / 'catalog.json').write_text(json.dumps(result, sort_keys=True), encoding='utf8')
