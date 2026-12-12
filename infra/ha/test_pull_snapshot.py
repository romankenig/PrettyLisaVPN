import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from pull_snapshot import attach_independent_history, validate


class PullTests(unittest.TestCase):
    def test_an_authenticated_snapshot_still_requires_exact_scope_and_nodes(self) -> None:
        value = {
            "schema_version": 1,
            "deployment_phase": "rehearsal",
            "nodes": [{"id": "timeweb", "hours": []}, {"id": "netcup", "hours": []}],
        }
        self.assertEqual(validate(json.dumps(value).encode()), value)
        for invalid in [
            dict(value, deployment_phase=None),
            dict(value, schema_version=2),
            dict(value, nodes=[]),
            dict(value, unknown=float("nan")),
        ]:
            with self.assertRaises(ValueError):
                validate(json.dumps(invalid).encode())
        with self.assertRaises(ValueError):
            validate(b" " * 1048577)

    def test_independent_history_preserves_age_on_fetch_failure(self) -> None:
        cached = {
            "schema_version": 1,
            "deployment_phase": "production",
            "nodes": [{"id": "timeweb", "hours": []}, {"id": "netcup", "hours": []}],
            "reliability": {"schema": 1, "generated_at": 100},
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "snapshot.json"
            path.write_text(json.dumps(cached))
            value = {
                "deployment_phase": "production",
                "reliability": {"schema": 1, "generated_at": 999},
            }
            with (
                patch("pull_snapshot.OUTPUT", path),
                patch("pull_snapshot.fetch_snapshot", side_effect=RuntimeError()),
            ):
                attach_independent_history(value)
            self.assertEqual(value["reliability"]["generated_at"], 100)
            remote = {**cached, "reliability": {"schema": 1, "generated_at": 120}}
            with patch("pull_snapshot.fetch_snapshot", return_value=remote):
                attach_independent_history(value)
            self.assertEqual(value["reliability"]["generated_at"], 120)


if __name__ == "__main__":
    unittest.main()
