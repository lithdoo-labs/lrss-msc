"""CMS079 #104. Exercise the extraction policy without WZ files or a game build."""
from hashlib import sha256
import json
from pathlib import Path
from runpy import run_path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

audio = run_path(str(Path(__file__).resolve().parents[1] / 'scripts/test-hub/extract-audio.py'))


class MissingMobSounds(unittest.TestCase):
    def test_reviewed_silence_reports_the_missing_level(self):
        banks = ['4090000', '9400505', *map(str, range(9400614, 9400623)), *map(str, range(9400655, 9400658))]
        clips = dict.fromkeys(['3230300', '3230301', '4230103', '5130101', '5130102', '5150000'], 'Skill1')
        clips['7130100'] = 'CharDam1'
        actions = {tid: ['Damage', 'Die'] for tid in banks}
        actions['4090000'].append('Skill1')
        actions['9400505'].extend(['Attack1', 'CharDam1'])
        actions.update({tid: [action] for tid, action in clips.items()})

        # Empty but present banks must be distinguishable from absent banks.
        mobs = {tid: {} for tid in clips}
        images = {'Mob.img': SimpleNamespace(parse=lambda: mobs), 'Skill.img': SimpleNamespace(parse=dict)}
        package = SimpleNamespace(root=SimpleNamespace(walk_images=lambda: images), close=lambda: None)
        with TemporaryDirectory() as tmp, patch.object(audio['cms'], 'load_dependencies'), \
                patch.object(audio['cms'], 'open_package', return_value=package):
            root = Path(tmp)
            archives = []
            for name in ('Map.wz', 'Sound.wz'):
                (root / name).write_bytes(b'')
                archives.append(dict(path=name, sha256=sha256(b'').hexdigest()))
            (root / 'manifest.json').write_text(json.dumps(dict(archives=archives)), encoding='utf8')
            result = audio['extract'](dict(mode='full', maps=[], skills=[], mobs=actions), None, root, root)
        self.assertEqual(result['plan']['resources'], {})
        self.assertEqual(result['plan']['mobs'], {tid: {} for tid in actions})
        self.assertEqual(result['coverage'], [
            dict(path=f'Mob/{tid}/{key}', key=key, silent='absent', missing='bank' if tid in banks else 'clip')
            for tid, keys in actions.items() for key in keys
        ])

    def test_unreviewed_paths_and_changes_in_missing_level_fail(self):
        for path in ('Skill/4090000/Use', 'Bgm00/9400505', 'Mob/4090000/Attack1', 'Mob/9400614/Skill1',
                     'Mob/3230300/Die', 'Mob/7130100/Attack1', 'Mob/9400658/Damage',
                     *(f'Mob/8130100/{action}{n}' for n in (1, 2, 3) for action in ('Attack', 'CharDam'))):
            for absent in (True, False):
                with self.assertRaisesRegex(ValueError, 'Missing sound ' + path):
                    audio['missing_sound'](path, absent)
        with self.assertRaisesRegex(ValueError, 'Missing sound'):
            audio['missing_sound']('Mob/4090000/Damage', False)
        with self.assertRaisesRegex(ValueError, 'Missing sound'):
            audio['missing_sound']('Mob/3230300/Skill1', True)


if __name__ == '__main__':
    unittest.main()
