import importlib.util
import shutil
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def load_exporter(kind):
    script = ROOT / 'tools/content' / f'export-{kind}-content.py'
    spec = importlib.util.spec_from_file_location(f'{kind}_exporter', script)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ExportTestCase(unittest.TestCase):
    def setUp(self):
        work = ROOT / '.work'
        work.mkdir(exist_ok=True)
        temp = tempfile.TemporaryDirectory(dir=work)
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        original = self.exporter.CANDIDATE
        candidate = shutil.copytree(original, self.root / 'candidate')
        self.addCleanup(setattr, self.exporter, 'CANDIDATE', original)
        self.exporter.CANDIDATE = candidate

    def assert_reproducible_export(self):
        a, b = self.root / 'a', self.root / 'b'
        first = self.exporter.export(a)
        self.assertEqual(first, self.exporter.export(b))

        def paths(root):
            return {p.relative_to(root).as_posix(): p.is_file() for p in root.rglob('*')}

        entries = paths(a)
        self.assertEqual(entries, paths(b))
        for name, is_file in entries.items():
            if is_file:
                self.assertEqual((a / name).read_bytes(), (b / name).read_bytes(), name)
        return first
