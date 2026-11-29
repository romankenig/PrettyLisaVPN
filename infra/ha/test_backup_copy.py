"""Backup verification rejects corruption, wrong owners and filesystem escapes."""

import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from backup_copy import FILES, prune, retention_keep, verify


class BackupTests(unittest.TestCase):
    def test_production_verification_cannot_accept_rehearsal_backup(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            directory = self.fixture(Path(temporary))
            with self.assertRaises(ValueError):
                verify(directory, "timeweb", "production")
            path = directory / "manifest.json"
            value = json.loads(path.read_text())
            value["deployment_phase"] = "production"
            path.write_text(json.dumps(value))
            with self.assertRaises(ValueError):
                verify(directory, "timeweb", "production")
            value["database"] = "ha_production_app"
            path.write_text(json.dumps(value))
            self.assertEqual(
                verify(directory, "timeweb", "production")["deployment_phase"], "production"
            )
            with self.assertRaises(ValueError):
                verify(directory, "timeweb", "rehearsal")

    def fixture(self, root: Path, name: str = "20261128T170000Z-12345678") -> Path:
        directory = root / name
        directory.mkdir()
        files = {}
        for filename in FILES:
            value = ("encrypted fixture " + filename).encode()
            (directory / filename).write_bytes(value)
            files[filename] = {"bytes": len(value), "sha256": hashlib.sha256(value).hexdigest()}
        (directory / "manifest.json").write_text(
            json.dumps(
                {
                    "schema_version": 1,
                    "deployment_phase": "rehearsal",
                    "node": "timeweb",
                    "id": name,
                    "database": "ha_rehearsal_app",
                    "created_at": "2026-11-28T17:00:00Z",
                    "files": files,
                }
            )
        )
        return directory

    def test_verifies_both_files_and_rejects_changed_data_and_wrong_owner(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            directory = self.fixture(Path(temporary))
            self.assertEqual(verify(directory, "timeweb")["node"], "timeweb")
            with self.assertRaises(ValueError):
                verify(directory, "netcup")
            path = directory / "postgres.dump.age"
            path.write_bytes(b"x" * path.stat().st_size)
            with self.assertRaisesRegex(ValueError, "digest"):
                verify(directory, "timeweb")

    def test_manifest_cannot_choose_arbitrary_files(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            directory = self.fixture(Path(temporary))
            path = directory / "manifest.json"
            value = json.loads(path.read_text())
            value["files"]["../../secret"] = value["files"].pop("postgres.dump.age")
            path.write_text(json.dumps(value))
            with self.assertRaises(ValueError):
                verify(directory, "timeweb")

    def test_retains_hourly_and_daily_history_without_removing_unknown_files(self) -> None:
        names = [
            f"202611{day:02d}T{hour:02d}0000Z-12345678"
            for day in range(10, 20)
            for hour in range(24)
        ]
        keep = retention_keep(names)
        self.assertTrue(set(names[-24:]) <= keep)
        self.assertEqual(len(keep), 30)
        self.assertIn("20261113T230000Z-12345678", keep)
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            for name in names:
                self.fixture(root, name)
            protected = root / names[0]
            (protected / "owner-file").write_text("preserve")
            prune(root)
            self.assertEqual({p.name for p in root.iterdir()}, keep | {names[0]})
            self.assertTrue((protected / "owner-file").exists())


if __name__ == "__main__":
    unittest.main()
