"""M86 source overlay boundaries; real WZ acceptance via M86_IMPORT_SOURCE_ROOT."""
import copy
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "scripts/wz_fsdb"))
import import_mob_skill_content as skill


class Node:
    def __init__(self, name, parent=None, value=None):
        self.name, self.parent, self.value, self.nodes = name, parent, value, {}
        if parent is not None:
            parent.nodes[name] = self

    def get(self, path):
        node = self
        for part in path.split("/"):
            node = node.parent if part == ".." else node.nodes.get(part)
            if node is None:
                return None
        return node


class Uol(Node):
    pass


def files(root):
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in root.rglob("*") if p.is_file()}


class SkillBoundaries(unittest.TestCase):
    def tree(self):
        root = Node("MobSkill.img")
        levels = Node("level", Node("127", root))
        target = Node("0", Node("affected", Node("1", levels)))
        alias = Uol("0", Node("affected", Node("3", levels)), "../../1/affected/0")
        return root, target, alias

    def test_cross_level_uol_preserves_canonical_resource_identity(self):
        root, target, alias = self.tree()
        self.assertIs(skill.resolve_node(alias, root, Uol, canvas_path=True), target)
        path = "Skill.wz/MobSkill.img/" + skill.relative_node(target, root)
        self.assertEqual(skill.resource_key(path), "mobSkill/127/1/affected/0")
        # The alias is a dependency of 127/3; canonical 127/1 does not become a definition.
        self.assertEqual(skill.relative_node(alias, root), "127/level/3/affected/0")

    def test_tile_variants_keep_both_numeric_dimensions(self):
        self.assertEqual(skill.resource_key("Skill.wz/MobSkill.img/131/level/7/tile/10/1"),
                         "mobSkill/131/7/tile/10/1")
        for path in ("Skill.wz/MobSkill.img/131/level/7/tile/../affected/0", "Skill.wz/Skill.img/1/effect/0"):
            with self.assertRaisesRegex(ValueError, "whitelist"):
                skill.resource_key(path)

    def test_cycle_missing_target_and_nonvisual_hop_rejected(self):
        root, _, alias = self.tree()
        alias.value = "0"
        with self.assertRaisesRegex(ValueError, "cyclic"):
            skill.resolve_node(alias, root, Uol, canvas_path=True)
        alias.value = "missing"
        with self.assertRaisesRegex(ValueError, "missing"):
            skill.resolve_node(alias, root, Uol, canvas_path=True)
        Node("scalar", root)
        alias.value = "../../../../scalar"
        with self.assertRaisesRegex(ValueError, "whitelist"):
            skill.resolve_node(alias, root, Uol, canvas_path=True)
        with self.assertRaisesRegex(ValueError, "unparented"):
            skill.resolve_node(Uol("0", value="x"), root, Uol)

    def test_staging_is_separate_and_nonempty_outputs_are_preserved(self):
        for path in (skill.BASE, skill.BASE / "stage", REPO, REPO / ".work", REPO / "content/new-stage"):
            with self.assertRaisesRegex(ValueError, "separate staging"):
                skill.staging_path(path, skill.BASE, empty=True)
        with tempfile.TemporaryDirectory(dir=REPO / ".work", prefix="m86-import-test-") as temporary:
            root = Path(temporary).resolve(); self.assertTrue(root.is_relative_to((REPO / ".work").resolve()))
            (root / "sentinel").write_bytes(b"keep")
            before = files(root)
            with self.assertRaisesRegex(ValueError, "empty"):
                skill.staging_path(root, skill.BASE, empty=True)
            self.assertEqual(files(root), before)

    def test_wrong_archive_writes_no_partial_output(self):
        with tempfile.TemporaryDirectory(dir=REPO / ".work", prefix="m86-import-test-") as temporary:
            root = Path(temporary).resolve(); self.assertTrue(root.is_relative_to((REPO / ".work").resolve()))
            archive = root / "bad.wz"; archive.write_bytes(b"wrong source")
            with self.assertRaisesRegex(ValueError, "audited CMS079"):
                skill.import_skill_content(archive, archive, root, skill.BASE, root / "out")
            self.assertFalse((root / "out").exists())

    def test_cli_requires_both_archives_and_verification_is_read_only(self):
        command = [sys.executable, str(Path(skill.__file__)), "--out", str(REPO / ".work/nonexistent-m86-test")]
        result = subprocess.run(command, capture_output=True, encoding="utf-8", timeout=10)
        self.assertNotEqual(result.returncode, 0); self.assertIn("source import requires", result.stderr)
        result = subprocess.run(command + ["--verify-only", "--skill-wz", "unused"], capture_output=True, encoding="utf-8", timeout=10)
        self.assertNotEqual(result.returncode, 0); self.assertIn("does not accept", result.stderr)


class SkillRealSource(unittest.TestCase):
    def test_two_imports_serialized_roundtrip_and_tamper_rejection(self):
        source = os.environ.get("M86_IMPORT_SOURCE_ROOT")
        if not source:
            self.skipTest("set M86_IMPORT_SOURCE_ROOT for real CMS079 source acceptance")
        parser = Path(os.environ.get("M86_IMPORT_PARSER_ROOT", REPO / ".work/tools/wz-python")).resolve()
        # Verify against the same frozen FSDB tree used by the source-build overlay.
        view = os.environ.get("SOURCE_VIEW_ROOT")
        baseline = Path(view).resolve() / "formal/[FSDB]adventure" if view else skill.BASE
        with tempfile.TemporaryDirectory(dir=REPO / ".work", prefix="m86-acceptance-") as temporary:
            temp = Path(temporary).resolve(); self.assertTrue(temp.is_relative_to((REPO / ".work").resolve()))
            parent = Path(os.environ.get("M86_IMPORT_ACCEPTANCE_OUT", temporary)).resolve()
            self.assertTrue(parent.is_relative_to((REPO / ".work").resolve()))
            first, second = parent / "first/[FSDB]adventure", parent / "second/[FSDB]adventure"
            for output in (first, second):
                self.assertFalse(output.exists(), "use a new acceptance directory")
                result = subprocess.run([sys.executable, str(Path(skill.__file__)),
                    "--mob-wz", str(Path(source) / "Mob.wz"), "--skill-wz", str(Path(source) / "Skill.wz"),
                    "--source-fsdb", str(baseline),
                    "--wzpy-root", str(parser), "--out", str(output)], cwd=REPO,
                    capture_output=True, encoding="utf-8", timeout=180)
                self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(files(first), files(second), "all metadata, source rows, PNGs and manifest bytes")
            report = skill.verify_stage(first, baseline)
            self.assertEqual([report[k] for k in ("definitions", "definitionGroups", "repairedTemplates", "references", "bodyFramesVerified", "canvasReferences", "resources", "missingDelay", "publicationBlockers")],
                             [22, 17, 16, 24, 172, 202, 202, 9, 9])
            audit = skill.read_json(skill.AUDIT); registry = skill.read_json(skill.REGISTRY)
            rows = [r for path in sorted((first / "[group]mob.SkillLevel").glob("*.jsonl")) for r in skill.read_rows(path)]
            expected = {(d["skillId"], d["level"]): d for d in audit["definitions"]}
            self.assertEqual({(r["skillId"], r["level"]) for r in rows}, set(expected))
            self.assertNotIn((127, 1), expected)
            for row in rows:
                self.assertEqual(row["properties"], expected[row["skillId"], row["level"]]["raw"])
            alias = next(r for r in rows if (r["skillId"], r["level"]) == (127, 3))["canvases"][0]
            self.assertEqual(alias["resource"], "mobSkill/127/1/affected/0")
            self.assertEqual(alias["uol"], "../../1/affected/0")
            summon = next(r for r in rows if r["skillId"] == 200)["properties"]
            self.assertEqual([summon["0"], summon["1"], summon["summonEffect"]], [5100000, 5100000, 1])
            # Linked artwork does not replace own skill references, or fix unrelated nested losses.
            for template in audit["templates"]:
                if not template["sourceSkillReferences"]: continue
                path = f"[struct]mob.Mob/mob.{template['templateId']}.json"
                old, new = skill.read_json(baseline / path), skill.read_json(first / path)
                correct = copy.deepcopy(old); correct["info"]["skill"] = template["sourceSkillReferences"]
                self.assertEqual(new, correct)
            linked = skill.read_json(first / "[struct]mob.Mob/mob.3000002.json")
            self.assertEqual([r["skill"] for r in linked["info"]["skill"].values()], [111, 120])
            self.assertEqual(linked["artworkId"], "3000001")
            self.assertEqual(len([d for d in registry["definitions"] if d["status"] == "BLOCK"]), 9)
            # Even a recomputed content hash must not conceal tampered raw properties or blockers.
            damaged = temp / "damaged"; shutil.copytree(first, damaged)
            path = damaged / "[group]mob.SkillLevel/skill.100.jsonl"
            row = skill.read_rows(path)[0]; row["properties"]["time"] = 999
            skill.write_rows(path, [row])
            manifest = skill.read_json(damaged / skill.MANIFEST)
            manifest["contentIdentity"] = skill.tree_identity(damaged, (skill.MANIFEST,))
            skill.write_json(damaged / skill.MANIFEST, manifest)
            with self.assertRaisesRegex(ValueError, "serialized source definition"):
                skill.verify_stage(damaged, baseline)
            manifest = skill.read_json(first / skill.MANIFEST); manifest["blockedDefinitions"] = []
            skill.write_json(damaged / skill.MANIFEST, manifest)
            # Restore the damaged definition so the explicit blocker check is the failing boundary.
            shutil.copyfile(first / "[group]mob.SkillLevel/skill.100.jsonl", path)
            with self.assertRaisesRegex(ValueError, "lost publication blockers"):
                skill.verify_stage(damaged, baseline)


if __name__ == "__main__":
    unittest.main()
