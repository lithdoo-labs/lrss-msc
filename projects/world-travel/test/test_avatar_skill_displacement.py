"""Injected skill redirects keep their authored `move`; Soul Blade's hop depends on it.

wzpy hands vector properties back as tuples, while JSON-loaded looks carry lists. The FSDB
writer used to accept lists only, so every skill displacement injected through
extract_avatar(additional_actions=body_frames(...)) was dropped from the installed content.
"""
import importlib.util
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
PRESETS = REPO / "projects/shared/avatar-presets"


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Node:
    def __init__(self, name, value=None, children=()):
        self.name, self.value, self._children = name, value, list(children)

    def children(self):
        return self._children

    def get(self, name):
        return next((child for child in self._children if child.name == name), None)


class SkillRedirectDisplacement(unittest.TestCase):
    def test_tuple_moves_become_lists_and_reach_the_fsdb_rows(self):
        presets = load("extract_presets", PRESETS / "extract_presets.py")
        fsdb = load("build_adventure_fsdb", REPO / "projects/world-travel/scripts/wz_fsdb/build_adventure_fsdb.py")
        body = {"swingTF": Node("swingTF", children=[Node(str(i)) for i in range(4)]), "blade": Node("blade", children=[
            Node("0", children=[Node("action", "swingTF"), Node("frame", 2), Node("delay", -120), Node("move", (11, -34))]),
            Node("1", children=[Node("action", "swingTF"), Node("frame", 3), Node("delay", 360), Node("move", (16, 0))]),
        ])}
        rows = presets.body_frames(body, ["blade"])["blade"]
        self.assertEqual([row["move"] for row in rows], [[11, -34], [16, 0]])
        for index, row in enumerate(rows):
            written = fsdb.frame_row(row, "blade", index, "body", "avatar.part.body.0", {}, set(), None)
            self.assertEqual(written["move"], row["move"])
            self.assertEqual(written["redirect"], {"action": row["action"], "frame": row["frame"]})
            self.assertEqual(written["delay"], abs(row["delay"]))

    def test_fsdb_writer_also_accepts_a_plain_tuple(self):
        fsdb = load("build_adventure_fsdb", REPO / "projects/world-travel/scripts/wz_fsdb/build_adventure_fsdb.py")
        written = fsdb.frame_row({"action": "swingTF", "frame": 2, "move": (11, -34)}, "blade", 5, "body", "p", {}, set(), None)
        self.assertEqual(written["move"], [11, -34])


if __name__ == "__main__":
    unittest.main()
