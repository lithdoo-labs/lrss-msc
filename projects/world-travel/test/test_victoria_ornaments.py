"""#103. Check the four reviewed Obj groups without converting a WZ archive."""
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/wz_fsdb'))
from import_victoria import mob, normalize_visual_rows, read_rows


def groups(stage):
    result = {}

    def add(mid, index, resource, flag=1):
        rows = result.setdefault(mid, [])
        while len(rows) <= index:
            rows.append({})
        obj_set, l0, l1, l2 = resource.split('/')
        rows[index] = dict(oS=obj_set, l0=l0, l1=l1, l2=l2, r=flag, layer='2', x=index, y=-76, z=9, f=0)

    if stage >= 3:
        for index in (0, 1):
            add('102000004', index, f'acc1/lv200/warrior/{index}')
        for index in (0, 2):
            add('103000008', index, f'acc1/lv200/thief/{index}')
    if stage == 6:
        add('120000000', 61, 'acc9/nautilus/cannon/0')
        for index, variant in enumerate([0, 1, 2, 3, 4, 5, 10, 11], 81):
            add('120000000', index, f'acc9/nautilus/shark/{variant}')
        for index, variant in zip([183, 184, 188, 189], [20, 19, 18, 17]):
            add('120000000', index, f'acc9/nautilus/land/{variant}')
        for index in (1, 3, 5, 7, 10, 12, 15, 17, 19):
            add('120000200', index, 'acc9/inside/back/3', int(index in (3, 7)))
    return result


class OrnamentTests(unittest.TestCase):
    def normalize(self, source, stage):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            paths = {m: root / '[group]map.Obj' / f'map.{m}.jsonl' for m in source}
            for mid, rows in source.items():
                mob.write_rows(root / '[group]map.Back' / f'map.{mid}.jsonl', [])
                mob.write_rows(paths[mid], rows)
            normalize_visual_rows(root, root, list(source), stage)
            audit = json.loads((root / 'visual-adoption.json').read_bytes())['ornaments']
            return {mid: read_rows(path) for mid, path in paths.items()}, audit

    def test_cumulative_scope_preserves_source_and_zero_flags(self):
        for stage, count in [(2, 0), (3, 4), (5, 4), (6, 19)]:
            with self.subTest(stage=stage):
                source = groups(stage)
                actual, audit = self.normalize(source, stage)
                expected = [dict(mapId=mid, index=i, source=row)
                            for mid, rows in source.items() for i, row in enumerate(rows) if row.get('r')]
                self.assertEqual(len(audit), count)
                self.assertEqual(audit, expected)
                for mid, rows in source.items():
                    for i, row in enumerate(rows):
                        retained = dict(row)
                        if row.get('r'):
                            del retained['r']
                        self.assertEqual(actual[mid][i], retained)

    def test_unreviewed_flags_and_source_drift_fail(self):
        for index, changes in [(1, {'r': 1}), (3, {'r': 0}), (3, {'r': 2}),
                               (3, {'r': True}), (7, {'l1': 'other'}), (7, {'l2': '4'})]:
            with self.subTest(index=index, changes=changes):
                source = groups(6)
                source['120000200'][index].update(changes)
                with self.assertRaisesRegex(ValueError, '#103'):
                    self.normalize(source, 6)
        for stage, supplied in [(2, 3), (3, 2), (5, 6), (6, 5)]:
            with self.subTest(stage=stage, supplied=supplied):
                with self.assertRaisesRegex(ValueError, '#103'):
                    self.normalize(groups(supplied), stage)


if __name__ == '__main__':
    unittest.main()
