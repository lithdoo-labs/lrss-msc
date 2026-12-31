import json
import unittest

if __package__:
    from .export_fixture import ROOT, ExportTestCase, load_exporter
else:
    from export_fixture import ROOT, ExportTestCase, load_exporter

module = load_exporter('player')


class PlayerContentTests(ExportTestCase):
    exporter = module

    def test_reproducible_avatar_and_skill_closure(self):
        first = self.assert_reproducible_export()
        self.assertEqual((first['avatarFrames'], first['images']), (13, 34))
        skills = json.loads((self.root/'a/player-skills.json').read_text(encoding='utf-8'))
        appearance = json.loads((self.root/'a/avatar-appearance.json').read_text(encoding='utf-8'))['plan']
        self.assertEqual(appearance['locomotionActions']['climb'], 'rope')
        self.assertEqual([len(appearance['actions'][a]['frames']) for a in ['rope','ladder']], [2,2])
        self.assertTrue(all(frame['showFace'] is False for name in ['rope','ladder'] for frame in appearance['actions'][name]['frames']))
        self.assertEqual(skills['5121005']['maxTargets'], 6)
        self.assertEqual(skills['5121005']['nodeTimesMs'], [270])
        self.assertFalse(any(k in json.dumps(skills) for k in ['mpCon', 'damage', 'cooltime']))
        visuals = json.loads((self.root/'a/visuals.json').read_text(encoding='utf-8'))
        self.assertEqual(len(visuals['5121005']), 16)
        self.assertEqual(len(visuals['basic.Transform']), 7)
        self.assertEqual((visuals['5121005'][0]['width'], visuals['5121005'][0]['properties']['delay']), (1, 270))

    def data(self):
        root = ROOT/'projects/world-travel/content/[FSDB]adventure'
        names = ['[struct]skill.Skill/skill.5121003.json', '[struct]skill.Skill/skill.5121005.json',
                 '[group]skill.Level/skill.5121003.jsonl', '[group]skill.Level/skill.5121005.jsonl',
                 '[group]skill.VisualNode/skill.5121005.jsonl']
        return {name: [json.loads(line) for line in (root/name).read_text(encoding='utf-8').splitlines()]
                if name.endswith('jsonl') else json.loads((root/name).read_text(encoding='utf-8')) for name in names}

    def test_skill_level_selection_is_source_checked(self):
        adoption = json.loads((module.CANDIDATE/'adoption.json').read_text(encoding='utf-8'))
        adoption['skills']['5121005']['sourceLevel'] = 1
        with self.assertRaisesRegex(ValueError, 'selected source level'):
            module.derive_skills(adoption, self.data())

    def test_unadopted_multiple_nodes_rejected(self):
        adoption = json.loads((module.CANDIDATE/'adoption.json').read_text(encoding='utf-8'))
        adoption['skills']['5121005']['nodeTimesMs'] = [270, 500]
        with self.assertRaisesRegex(ValueError, 'single-node'):
            module.derive_skills(adoption, self.data())

    def test_locked_source_tampering_rejected_before_output(self):
        lock = json.loads((module.CANDIDATE/'source-lock.json').read_text(encoding='utf-8'))
        lock['records'][0]['contentSha256'] = '0'*64
        module.dump(module.CANDIDATE/'source-lock.json', lock)
        with self.assertRaisesRegex(ValueError, 'digest'):
            module.export(self.root/'out')
        self.assertFalse((self.root/'out').exists())

    def test_output_is_never_overwritten(self):
        with self.assertRaisesRegex(ValueError, 'empty'):
            module.export(self.root)
        self.assertTrue((self.root/'candidate/source-lock.json').exists())


if __name__ == '__main__':
    unittest.main()
