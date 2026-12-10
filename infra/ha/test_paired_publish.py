import json
import tempfile
import unittest
from pathlib import Path

from paired_publish import manifest


class PairTests(unittest.TestCase):
    def test_identity_and_every_file_are_checked_before_promotion(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            identity = {"source_sha": "a" * 40, "run_id": 100, "run_attempt": 2}
            (root / "build-identity.json").write_text(json.dumps(identity))
            (root / "index.html").write_text("PrettyLisaVPN")
            before = manifest(root, "a" * 40, 100, 2, "dashboard", "android")
            with self.assertRaises(ValueError):
                manifest(root, "b" * 40, 100, 2, "dashboard", "android")
            with self.assertRaises(ValueError):
                manifest(root, "a" * 40, 100, 1, "dashboard", "android")
            (root / "index.html").write_text("different")
            after = manifest(root, "a" * 40, 100, 2, "dashboard", "android")
            self.assertNotEqual(before["files"], after["files"])

    def test_missing_index_cannot_be_a_publishable_static_artifact(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "build-identity.json").write_text(
                json.dumps({"source_sha": "a" * 40, "run_id": 100, "run_attempt": 2})
            )
            with self.assertRaises(ValueError):
                manifest(root, "a" * 40, 100, 2, "website", "android")
