import json
import unittest

from pull_snapshot import validate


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


if __name__ == "__main__":
    unittest.main()
