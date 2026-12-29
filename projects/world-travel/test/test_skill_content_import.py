"""Real CMS079 importer acceptance; set WZ_IMPORT_SOURCE_ROOT to the audited WZ directory."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "scripts/wz_fsdb/import_skill_content.py"
spec = importlib.util.spec_from_file_location("skill_import", SCRIPT)
importer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(importer)


class SkillImportAcceptance(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = os.environ.get("WZ_IMPORT_SOURCE_ROOT")
        if not source:
            raise unittest.SkipTest("set WZ_IMPORT_SOURCE_ROOT for real CMS079 acceptance")
        cls.source = Path(source).resolve()
        cls.parser = Path(os.environ.get("WZ_IMPORT_PARSER_ROOT", REPO / ".work/tools/wz-python")).resolve()
        cls.args = [sys.executable, str(SCRIPT)]
        for name in ("Skill", "Morph", "String", "Effect"):
            cls.args += [f"--{name.lower()}-wz", str(cls.source / f"{name}.wz")]
        cls.args += ["--wzpy-root", str(cls.parser)]

    def run_import(self, output, extra=()):
        return subprocess.run(self.args + ["--out", str(output), *extra], cwd=REPO,
                              capture_output=True, text=True, encoding="utf-8", timeout=120)

    def test_real_import_is_repeatable_and_preserves_legacy_and_effect_pixels(self):
        from PIL import Image
        sys.path.insert(0, str(self.parser))
        from wzpy import WzFile
        from wzpy.canvas import decode_canvas

        with tempfile.TemporaryDirectory(prefix="skill-import-") as temporary:
            first, second = Path(temporary) / "first", Path(temporary) / "second"
            for output in (first, second):
                result = self.run_import(output)
                self.assertEqual(result.returncode, 0, result.stderr)
            snapshot = lambda root: {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
                                     for p in root.rglob("*") if p.is_file()}
            self.assertEqual(snapshot(first), snapshot(second), "all output bytes, including PNGs and metadata")
            manifest = json.loads((first / "skill-import-manifest.json").read_text(encoding="utf-8"))
            self.assertEqual((manifest["effectSequences"], manifest["effectFrames"], manifest["effectResources"]), (2, 14, 14))
            baseline = json.loads((REPO / "research/result/m8/skill-import-manifest-snatch.json").read_text(encoding="utf-8"))
            self.assertEqual(manifest, baseline)
            self.assertEqual(manifest["contentSha256"], importer.content_digest(first))
            legacy_tables = [table for table in importer.TABLES if table not in {"[group]effect.Frame", "[resource]Effect"}]
            self.assertEqual(importer.content_digest(first, legacy_tables), baseline["skillContentSha256"])
            # Original tables, metadata and PNG bytes remain exactly as published.
            published = REPO / "content/[FSDB]adventure"
            for table in legacy_tables:
                self.assertEqual(snapshot(first / table), snapshot(published / table), table)

            schema = json.loads((first / "[group]effect.Frame/.info.meta").read_text(encoding="utf-8"))
            self.assertFalse(schema["additionalProperties"])
            self.assertFalse(schema["properties"]["properties"]["additionalProperties"])
            wz = WzFile.open(str(self.source / "Effect.wz"), region="EMS")
            try:
                root = next(image for path, image in wz.root.walk_images() if path == "BasicEff.img").parse()
                referenced = set()
                for name in ("Transform", "TransformOnLadder"):
                    text = (first / f"[group]effect.Frame/basic.{name}.jsonl").read_text(encoding="utf-8")
                    self.assertTrue(text.endswith("\n"))
                    rows = [json.loads(line) for line in text.splitlines()]
                    self.assertEqual([row["frame"] for row in rows], list(map(str, range(7))))
                    self.assertEqual(sum(row["properties"]["delay"] for row in rows), 700)
                    for row in rows:
                        self.assertEqual(set(row), set(schema["required"]))
                        self.assertEqual(row["resource"], f"BasicEff/{name}/{row['frame']}")
                        self.assertEqual(row["source"], f"Effect.wz/BasicEff.img/{name}/{row['frame']}")
                        canvas = root.child(name).child(row["frame"])
                        self.assertEqual(row["properties"], {"origin": list(canvas.child("origin").value),
                                                             "delay": canvas.child("delay").value})
                        file = first / "[resource]Effect" / f"{row['resource']}.png"
                        referenced.add(file)
                        with Image.open(file) as png, decode_canvas(canvas, region="EMS") as original:
                            self.assertEqual(png.mode, "RGBA")
                            self.assertEqual(png.size, (row["width"], row["height"]))
                            self.assertEqual(png.size, (canvas.width, canvas.height))
                            self.assertEqual(png.tobytes(), original.convert("RGBA").tobytes())
                self.assertEqual(referenced, set((first / "[resource]Effect").rglob("*.png")))
            finally:
                wz.close()

    def test_wrong_effect_archive_is_rejected_before_any_output(self):
        with tempfile.TemporaryDirectory(prefix="skill-import-reject-") as temporary:
            output = Path(temporary) / "output"
            result = self.run_import(output, ["--effect-wz", str(self.source / "Skill.wz")])
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("Effect.wz differs from the audited CMS079 source", result.stderr)
            self.assertFalse(output.exists())


if __name__ == "__main__":
    unittest.main()
