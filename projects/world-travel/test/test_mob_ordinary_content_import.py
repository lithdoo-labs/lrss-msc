"""M85-DR-01 boundaries and real source acceptance (opt in with WZ_IMPORT_SOURCE_ROOT)."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "scripts/wz_fsdb"))
import import_mob_ordinary_content as ordinary


class Node:
    def __init__(self, name, parent=None, value=None):
        self.name, self.parent, self.value = name, parent, value
        self.nodes = {}
        if parent is not None:
            parent.nodes[name] = self

    def get(self, path):
        node = self
        for part in path.split("/"):
            node = node.parent if part == ".." else node.nodes.get(part)
            if node is None:
                return None
        return node


class Canvas(Node):
    pass


class Uol(Node):
    pass


def snapshot(root):
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in root.rglob("*") if p.is_file()}


class OrdinaryBoundaries(unittest.TestCase):
    def tree(self):
        root = Node("artwork")
        hit = Node("hit", Node("info", Node("attack1", root)))
        return root, hit

    def test_explicit_alias_resolves_to_canonical_canvas(self):
        root, hit = self.tree()
        canvas = Canvas("0", hit)
        alias = Uol("1", hit, "0")
        self.assertIs(ordinary.resolve_ordinary_canvas(alias, root, Uol, Canvas), canvas)
        self.assertIs(ordinary.resolve_ordinary_canvas(canvas, root, Uol, Canvas), canvas)

    def test_cycles_and_skill_branch_aliases_are_rejected(self):
        root, hit = self.tree()
        Uol("0", hit, "1")
        alias = Uol("1", hit, "0")
        with self.assertRaisesRegex(ValueError, "cyclic"):
            ordinary.resolve_ordinary_canvas(alias, root, Uol, Canvas)
        Canvas("0", Node("skill", root))
        alias.value = "../../../skill/0"
        with self.assertRaisesRegex(ValueError, "whitelist"):
            ordinary.resolve_ordinary_canvas(alias, root, Uol, Canvas)

    def test_body_alias_permission_does_not_open_auxiliary_paths(self):
        root, hit = self.tree()
        canvas = Canvas("0", Node("stand", root))
        alias = Uol("0", root.nodes["attack1"], "../stand/0")
        self.assertIs(ordinary.resolve_ordinary_canvas(alias, root, Uol, Canvas, ordinary.BODY_SOURCE), canvas)
        with self.assertRaises(ValueError):
            ordinary.resolve_ordinary_canvas(alias, root, Uol, Canvas)

    def test_escape_from_artwork_and_unparented_uol_are_rejected(self):
        root, hit = self.tree()
        alien = Node("other")
        with self.assertRaisesRegex(ValueError, "leaves"):
            ordinary.relative_node_path(Canvas("0", alien), root)
        with self.assertRaisesRegex(ValueError, "unparented"):
            ordinary.resolve_ordinary_canvas(Uol("0", value="1"), root, Uol, Canvas)

    def test_wrong_archive_and_overlapping_staging_write_nothing(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary)
            archive = base / "Mob.wz"
            archive.write_bytes(b"not the pinned source")
            source, output = base / "source", base / "output"
            source.mkdir()
            with self.assertRaisesRegex(ValueError, "audited CMS079"):
                ordinary.import_ordinary_content(archive, base, source, output)
            self.assertFalse(output.exists())
            for overlap in (source, source / "stage", base):
                with self.assertRaisesRegex(ValueError, "separate"):
                    ordinary.import_ordinary_content(archive, base, source, overlap)
            self.assertEqual(list(source.iterdir()), [])

    def test_cli_mode_guards_and_nonempty_output(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary)
            output = base / "output"
            args = [sys.executable, str(REPO / "scripts/wz_fsdb/import_mob_content.py"),
                    "--mob-wz", str(base / "missing.wz"), "--wzpy-root", str(base), "--out", str(output)]
            cases = [((), "full import requires"), (("--ordinary-only", "--map-wz", "unused"), "does not accept")]
            for extra, message in cases:
                result = subprocess.run(args + list(extra), capture_output=True, encoding="utf-8", timeout=10)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(message, result.stderr)
                self.assertFalse(output.exists())
            output.mkdir()
            (output / "sentinel").write_bytes(b"keep")
            result = subprocess.run(args + ["--ordinary-only"], capture_output=True, encoding="utf-8", timeout=10)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("output must be empty", result.stderr)
            self.assertEqual(snapshot(output), {"sentinel": hashlib.sha256(b"keep").hexdigest()})


class OrdinaryRealSource(unittest.TestCase):
    def test_two_imports_match_audit_raw_fields_and_original_rgba(self):
        source = os.environ.get("WZ_IMPORT_SOURCE_ROOT")
        if not source:
            self.skipTest("set WZ_IMPORT_SOURCE_ROOT for real CMS079 acceptance")
        parser = Path(os.environ.get("WZ_IMPORT_PARSER_ROOT", REPO / ".work/tools/wz-python")).resolve()
        # The audited 122-map baseline excludes the Free Market overlay.
        view = os.environ.get("SOURCE_VIEW_ROOT")
        baseline = Path(view).resolve() / "formal/[FSDB]adventure" if view else REPO / "content/[FSDB]adventure"
        # Optional persistent outputs retain the exact two acceptance artifacts for publication.
        with tempfile.TemporaryDirectory(prefix="ordinary-acceptance-") as temporary:
            parent = Path(os.environ.get("M85_IMPORT_ACCEPTANCE_OUT", temporary)).resolve()
            parent.mkdir(parents=True, exist_ok=True)
            first, second = parent / "first", parent / "second"
            self.assertFalse(first.exists())
            self.assertFalse(second.exists())
            for output in (first, second):
                result = subprocess.run([sys.executable, str(REPO / "scripts/wz_fsdb/import_mob_content.py"),
                                         "--ordinary-only", "--mob-wz", str(Path(source) / "Mob.wz"),
                                         "--source-fsdb", str(baseline),
                                         "--wzpy-root", str(parser), "--out", str(output)], cwd=REPO,
                                        capture_output=True, encoding="utf-8", timeout=180)
                self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(snapshot(first), snapshot(second), "every byte, including manifest and PNGs")
            manifest = json.loads((first / "mob-ordinary-import-manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(manifest["contentSha256"], ordinary.ordinary_digest(first))
            self.assertEqual([manifest[k] for k in ("actions", "bodyFramesVerified", "auxiliaryFrameReferences", "resources")],
                             [35, 461, 160, 144])
            for flag in ("mobSkillRead", "skillWzOpened", "adoptedDelayValuesWritten", "existingBodyFilesWritten"):
                self.assertIs(manifest[flag], False)
            audit = json.loads((REPO / "design/references/M8.5-CONTENT-AUDIT.json").read_text(encoding="utf-8"))
            facts = {(t["id"], a["action"]): a for t in audit["templates"] for a in t["attacks"]}
            sys.path.insert(0, str(parser))
            from PIL import Image
            from wzpy import WzFile, WzUolProperty
            from wzpy.canvas import decode_canvas
            wz = WzFile.open(str(Path(source) / "Mob.wz"), region="EMS")
            try:
                images = dict(wz.root.walk_images())
                referenced, observed, missing, pixel_groups = set(), set(), 0, set()
                for file in sorted((first / "[group]mob.Attack").glob("*.jsonl")):
                    for row in ordinary.read_rows(file):
                        key = (row["templateId"], row["action"])
                        observed.add(key)
                        self.assertEqual(row["properties"], {k: v for k, v in facts[key]["info"].items() if k not in ordinary.CLIPS})
                        for clip, entry in row["clips"].items():
                            info = facts[key]["info"][clip]
                            self.assertEqual(entry["properties"], {k: v for k, v in info.items() if not k.isdigit()})
                self.assertEqual(observed, set(facts))
                for file in sorted((first / "[group]mob.AttackVisualFrame").glob("*.jsonl")):
                    for row in ordinary.read_rows(file):
                        fact = next(f for f in facts[(row["templateId"], row["action"])]["auxiliaryCanvases"]
                                    if f["path"] == f"info/{row['clip']}/{row['frame']}")
                        self.assertEqual(row["properties"], fact["properties"])
                        self.assertEqual(row["uol"], fact["uol"])
                        self.assertEqual((row["width"], row["height"]), (fact["width"], fact["height"]))
                        self.assertEqual(row["sourceDelay"], fact["properties"].get("delay"))
                        missing += row["sourceDelay"] is None
                        self.assertEqual(row["delayStatus"], "source-absent" if row["sourceDelay"] is None else "source")
                        node = images[f"{row['artworkId']}.img"].parse().get(f"{row['action']}/info/{row['clip']}/{row['frame']}")
                        # Independent resolution, not the exporter's whitelist helper.
                        while isinstance(node, WzUolProperty):
                            node = node.parent.get(str(node.value))
                        resolved = []
                        ancestor = node
                        while ancestor.parent is not None:
                            resolved.append(ancestor.name)
                            ancestor = ancestor.parent
                        # Source path below the image root; wzpy's image root has no parent.
                        resolved_path = "/".join(reversed(resolved))
                        self.assertEqual(row["resolvedSource"], f"Mob.wz/{row['artworkId']}.img/{resolved_path}")
                        self.assertEqual(row["resource"], f"mob/{row['artworkId']}/{resolved_path.replace('/info/', '/')}")
                        png = first / "[resource]Mob" / (row["resource"] + ".png")
                        referenced.add(png)
                        with Image.open(png) as actual, decode_canvas(node, region="EMS") as original:
                            self.assertEqual(actual.mode, "RGBA")
                            self.assertEqual(actual.size, original.size)
                            self.assertEqual(actual.tobytes(), original.convert("RGBA").tobytes())
                            self.assertEqual(hashlib.sha256(actual.tobytes()).hexdigest(), fact["rgbaSha256"])
                            pixel_groups.add((actual.size, fact["rgbaSha256"]))
                self.assertEqual((missing, len(pixel_groups)), (32, 124))
                self.assertEqual(referenced, set((first / "[resource]Mob").rglob("*.png")))
                self.assertGreater(len(referenced), len(pixel_groups), "equal pixels retain distinct source identities")
                body = {(f["templateId"], f["action"], f["frame"]): f for f in manifest["bodyFacts"]}
                self.assertEqual(len(body), 461)
                for (template, action), attack in facts.items():
                    for frame in attack["bodyFrames"]:
                        self.assertEqual(body[(template, action, frame["frame"])]["rgbaSha256"], frame["rgbaSha256"])
                for name, expected in manifest["inputFilesSha256"].items():
                    self.assertEqual(hashlib.sha256((baseline / name).read_bytes()).hexdigest(), expected, name)
            finally:
                wz.close()


if __name__ == "__main__":
    unittest.main()
