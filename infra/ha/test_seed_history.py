import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from seed_history import DATABASES, export


class SeedHistoryTests(unittest.TestCase):
    def test_online_backup_preserves_committed_wal_and_never_overwrites(self):
        with tempfile.TemporaryDirectory() as temporary:
            source = Path(temporary)
            connections = []
            try:
                for name in DATABASES:
                    connection = sqlite3.connect(source / name)
                    connections.append(connection)
                    connection.execute("PRAGMA journal_mode=WAL")
                    connection.execute("CREATE TABLE retained (at TEXT, count INTEGER)")
                    connection.execute("INSERT INTO retained VALUES ('2026-12-10', 17)")
                    connection.commit()
                origins = {
                    node: {"deployment_phase": "production", "observed_at": "old", "hours": []}
                    for node in ("timeweb", "netcup")
                }
                (source / "origins.production.json").write_text(json.dumps(origins))
                destination = source / "export"
                proof = export(source, destination)
                self.assertEqual(len(proof["files"]), 3)
                for name in DATABASES:
                    with sqlite3.connect(destination / name) as copied:
                        self.assertEqual(
                            copied.execute("SELECT * FROM retained").fetchall(),
                            [("2026-12-10", 17)],
                        )
                self.assertEqual(
                    json.loads((destination / "origins.production.json").read_text()), origins
                )
                with self.assertRaises(FileExistsError):
                    export(source, destination)
                self.assertFalse((destination / "requests.production.sqlite").exists())
            finally:
                for connection in connections:
                    connection.close()

    def test_missing_source_does_not_create_destination(self):
        with tempfile.TemporaryDirectory() as temporary:
            source = Path(temporary)
            with self.assertRaises(ValueError):
                export(source, source / "export")
            self.assertFalse((source / "export").exists())
