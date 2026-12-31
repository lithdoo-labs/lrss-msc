import copy
import json
import unittest

if __package__:
    from .export_fixture import ROOT, ExportTestCase, load_exporter
else:
    from export_fixture import ROOT, ExportTestCase, load_exporter

module = load_exporter('morph')


class MorphExportTests(ExportTestCase):
    exporter = module

    def setUp(self):
        super().setUp()
        self.profile = json.loads((module.CANDIDATE / 'profile.json').read_text(encoding='utf-8'))
        self.lock = json.loads((module.CANDIDATE / 'source-lock.json').read_text(encoding='utf-8'))
        self.morph = json.loads(module.source_bytes(self.lock['records'][0]))
        self.rows = [json.loads(line) for line in module.source_bytes(self.lock['records'][1]).splitlines() if line.strip()]
        self.resources = {r['resource']: {'width': r['width'], 'height': r['height']}
                          for r in self.rows if r['action'] in self.profile['actions']}

    def test_repeat_export_retains_linked_images_and_source_timing(self):
        first = self.assert_reproducible_export()
        self.assertEqual((first['logicalFrames'], first['resources']), (58, 52))
        body = json.loads((self.root / 'a/body.candidate.json').read_text(encoding='utf-8'))
        self.assertEqual(set(body['actions']), {'stand', 'walk', 'jump', 'prone', 'snatch'})
        prone = body['actions']['prone']['frames'][0]
        self.assertEqual(prone['source']['uol'], '../proneStab/0')
        self.assertEqual(prone['resource']['key'], 'morph/1001/proneStab/0')
        self.assertTrue((self.root / 'a/resources/Skill/morph/1001/proneStab/0.png').exists())
        self.assertEqual(body['actions']['jump']['frames'][-1]['source']['properties']['delay'], 600000)

    def test_missing_geometry_is_not_replaced_by_canvas(self):
        rows = copy.deepcopy(self.rows)
        del rows[0]['properties']['lt']
        with self.assertRaisesRegex(ValueError, 'Missing source geometry'):
            module.select_actions(self.morph, rows, self.profile, self.resources)

    def test_missing_linked_resource_rejected(self):
        del self.resources['morph/1001/proneStab/0']
        with self.assertRaisesRegex(ValueError, 'Missing resource dependency'):
            module.select_actions(self.morph, self.rows, self.profile, self.resources)

    def test_duplicate_source_frame_rejected(self):
        with self.assertRaisesRegex(ValueError, 'Duplicate'):
            module.select_actions(self.morph, self.rows + [self.rows[0]], self.profile, self.resources)

    def test_image_digest_tampering_rejected_without_output(self):
        self.lock['resources'][0]['contentSha256'] = '0' * 64
        module.dump(module.CANDIDATE / 'source-lock.json', self.lock)
        with self.assertRaisesRegex(ValueError, 'digest'):
            module.export(self.root / 'out')
        self.assertFalse((self.root / 'out').exists())

    def test_output_must_be_dedicated_and_empty(self):
        with self.assertRaisesRegex(ValueError, 'dedicated'):
            module.export(ROOT / '.work')
        with self.assertRaisesRegex(ValueError, 'empty'):
            module.export(self.root)
        self.assertTrue((self.root / 'candidate/source-lock.json').exists())


if __name__ == '__main__':
    unittest.main()
