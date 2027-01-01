"""Extract the final hub's reachable sound resources from CMS079."""
from contextlib import ExitStack
from hashlib import file_digest, sha256
from pathlib import Path
import json
import io
import struct
import sys
import wave

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'wz_fsdb'))
import convert_cms as cms

# #104. An absent bank only excuses actions reviewed for that bank in CMS079.
# New actions and missing clips in a recovered bank need a fresh review.
NO_BANK_CLIPS = {
    f'Mob/{tid}/{action}'
    for tid in ('9300101', '9500200', '9500201', '9500202', '9500203', '9500204',
                '4090000', '9400505', '9400614', '9400615', '9400616', '9400617', '9400618',
                '9400619', '9400620', '9400621', '9400622', '9400655', '9400656', '9400657')
    for action in ('Damage', 'Die')
} | {'Mob/4090000/Skill1', 'Mob/9400505/Attack1', 'Mob/9400505/CharDam1'}
NO_CLIP = {'Mob/8220001/Skill2', 'Mob/4130103/CharDam1', 'Mob/4240000/Skill1', 'Mob/7130100/CharDam1'}
NO_CLIP.update('Mob/' + tid + '/Skill1' for tid in ('3230300', '3230301', '4230103', '5130101', '5130102', '5150000'))
# Reviewed 079 banks have Attack1 / CharDam1 / Damage / Die only.
NO_CLIP.update('Mob/' + tid + '/Skill1' for tid in ('4230106', '5120000', '6300000'))
SHARK_EVENTS = {'Attack1', 'CharDam1', 'Damage', 'Die', 'Skill1'}
PCM = {
    'Mob/6130200/CharDam1': '812170c4cb375d6952b61411fbab35342f5fded93b6f92ce0a7fcf9dd6652ff8',
    'Mob/8141300/Die': '326338ea090fdaf3948096cdcd8d97806e110e71414058114413f64fb9c9d30a',
}


def wrap_pcm(source, data):
    if struct.unpack('<HHIIHHH', source.header[52:]) != (1, 2, 44100, 176400, 4, 16, 0) or len(data) % 4:
        raise ValueError('Unreviewed PCM format')
    result = io.BytesIO()
    with wave.open(result, 'wb') as wav:
        wav.setparams((2, 2, 44100, 0, 'NONE', 'not compressed'))
        wav.writeframes(data)
    return result.getvalue()


def missing_sound(path, bank_absent):
    if path not in (NO_BANK_CLIPS if bank_absent else NO_CLIP):
        raise ValueError('Missing sound ' + path)
    return 'bank' if bank_absent else 'clip'


def extract(selection, parser, root, out):
    cms.load_dependencies(parser)
    manifest = json.loads((root / 'manifest.json').read_text(encoding='utf8'))
    expected = {row['path']: row['sha256'] for row in manifest['archives']}
    hashes, coverage, resources = {}, [], {}
    wave_hashes = set()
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

    def sound(node, path, dest, key, *, bank_absent=False):
        row = dict(path=path, key=key)
        coverage.append(row)
        if node is None:
            row.update(silent='absent', missing=missing_sound(path, bank_absent))
            return
        if cms.is_uol(node):
            row['link'] = node.value
        source, status = cms.resolve_uol(node)
        if status == 'dangling' and path == 'Mob/6230300/CharDam1' and node.value == '../6130200/Chardam1':
            bank = mobs.get('6130200')
            if [c.name for c in bank.children() if c.name.lower() == 'chardam1'] != ['CharDam1']:
                raise ValueError('Ambiguous 6230300 audio link')
            source, status = cms.resolve_uol(bank.get('CharDam1'))
            row['resolved'] = 'Mob/6130200/CharDam1'
        # The 079 UOL has two bank IDs. Only 8150100 has the full event set,
        # matching attack geometry, timings and both skill slots (r8-shark.py).
        if status == 'dangling' and key in SHARK_EVENTS and path == 'Mob/9410051/' + key:
            if node.value != '../9600005/8150100/' + key:
                raise ValueError('Changed shark audio link ' + path)
            candidates = [tid for tid in ('9600005', '8150100')
                          if SHARK_EVENTS <= {n.name for n in mobs.get(tid).children()}]
            if candidates != ['8150100']:
                raise ValueError('Ambiguous shark audio bank')
            source, status = cms.resolve_uol(mobs.get('8150100').get(key))
            row.update(resolved='Mob/8150100/' + key, sourceStatus='dangling',
                       inference='reviewed-shark-bank')
        if status != 'ok' or not isinstance(source, cms.WzSoundProperty):
            raise ValueError('Invalid audio link ' + path)
        data = codec.sound_bytes(source)
        digest = sha256(data).hexdigest()
        if len(data) != source.value:
            raise ValueError('Invalid sound length ' + path)
        resolved = row.get('resolved', path)
        ext = codec.sound_ext(data)
        if resolved in PCM:
            if PCM[resolved] != digest:
                raise ValueError('Changed PCM source ' + path)
            row.update(sourceSha256=digest, sourceBytes=len(data))
            data = wrap_pcm(source, data)
            digest = sha256(data).hexdigest()
            wave_hashes.add(digest)
            ext = 'wav'
        elif ext != 'mp3':
            raise ValueError('Invalid MP3 ' + path)
        row.update(sha256=digest, bytes=len(data), durationMs=source.length_ms)
        if digest not in resources:
            resources[digest] = resolved
            (out / (digest + '.' + ext)).write_bytes(data)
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
                    sound(node, 'Mob/' + tid + '/' + actual, clips, name, bank_absent=bank is None)
    plan['resources'] = {h: dict(namespace='resource.Sound', key=path, contentVersion='sha256:' + h)
                         for h, path in resources.items()}
    return dict(plan=plan, archives=hashes, coverage=coverage, waveHashes=sorted(wave_hashes))


if __name__ == '__main__':
    parser, root, out = map(Path, sys.argv[1:])
    result = extract(json.loads((out / 'selection.json').read_text('utf8')), parser, root, out)
    (out / 'catalog.json').write_text(json.dumps(result, sort_keys=True), encoding='utf8')
