import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from paired_publish import manifest, verify_client


class PairTests(unittest.TestCase):
    def test_receipt_requires_actual_published_binary_and_companions(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            current = root / "current"
            current.mkdir()
            entry = {"source_sha": "a" * 40, "run_id": 100, "run_attempt": 2}
            (current / "index.json").write_text(json.dumps({"clients": {"android": entry}}))
            (current / "android.apk").write_bytes(b"binary")
            (current / "android-sources.tar.gz").write_bytes(b"source")
            publisher = SimpleNamespace(
                DOWNLOADS={"android": "android.apk"},
                validate=lambda *args: (entry, b"binary", {"android-sources.tar.gz": b"source"}),
            )
            with patch("paired_publish.importlib.import_module", return_value=publisher):
                verify_client(root, root, "android", "a" * 40, 100, 2)
                (current / "android-sources.tar.gz").write_bytes(b"corrupt")
                with self.assertRaisesRegex(ValueError, "published_client_bytes_mismatch"):
                    verify_client(root, root, "android", "a" * 40, 100, 2)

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
