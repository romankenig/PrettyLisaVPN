"""Independent monitoring keeps origin counters authoritative and stale data stale."""

import copy
import tempfile
import unittest
from pathlib import Path

from http_history import HttpHistory, empty_counts, iso
from monitor import merge, validated_origin

NOW = 1795874400.0


def origin() -> dict:
    value = empty_counts()
    value.update(ok=9, failed=1, latency_sum_ms=100, latency_max_ms=20)
    return {
        "schema_version": 1,
        "node": {
            "id": "timeweb",
            "state": "ACTIVE",
            "observed_at": iso(NOW),
            "ready": True,
            "backend_version": "1.2.0+fixture",
            "hours": [
                {
                    "at": iso(NOW // 3600 * 3600),
                    "requests": {"api": value, "website": empty_counts()},
                }
            ],
            "private_extra": "must-not-be-forwarded",
        },
    }


class MonitorTests(unittest.TestCase):
    def test_wrong_host_stale_and_malformed_evidence_are_rejected(self) -> None:
        for node, now in [("netcup", NOW), ("timeweb", NOW + 121)]:
            with self.assertRaises(ValueError):
                validated_origin(origin(), node, now)
        for invalid in [-1, True, float("inf"), 1.5]:
            value = origin()
            value["node"]["hours"][0]["requests"]["api"]["ok"] = invalid
            with self.assertRaises(ValueError):
                validated_origin(value, "timeweb", NOW)

    def test_validation_discards_private_extra_fields(self) -> None:
        result = validated_origin(origin(), "timeweb", NOW)
        self.assertNotIn("private_extra", result)
        self.assertEqual(result["ready"], True)

    def test_repeated_remote_snapshots_replace_counts_without_inflating_probes(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            history = HttpHistory(Path(directory) / "history.sqlite")
            try:
                with history.connection:
                    history.record(
                        {
                            "ha_node": "timeweb",
                            "ha_service": "api",
                            "ha_source": "probes",
                            "ts": NOW,
                            "duration": 0.01,
                            "status": None,
                            "content_ok": False,
                        },
                        NOW,
                    )
                snapshot = history.snapshot(NOW)
                remote = {"timeweb": validated_origin(origin(), "timeweb", NOW)}
                once = merge(snapshot, remote)
                repeated = merge(once, remote)
                self.assertEqual(once, repeated)
                hour = once["nodes"][0]["hours"][0]
                self.assertEqual(hour["requests"]["api"]["ok"], 9)
                self.assertEqual(hour["probes"]["api"]["failed"], 1)
                self.assertEqual(snapshot["nodes"][0]["hours"][0]["requests"]["api"]["ok"], 0)
            finally:
                history.close()

    def test_offline_origin_never_gets_a_fresh_observation_timestamp(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            history = HttpHistory(Path(directory) / "history.sqlite")
            try:
                remote = validated_origin(origin(), "timeweb", NOW)
                result = merge(history.snapshot(NOW + 600), {"timeweb": copy.deepcopy(remote)})
                self.assertEqual(result["nodes"][0]["observed_at"], iso(NOW))
                self.assertEqual(result["nodes"][1]["state"], "UNKNOWN")
                self.assertIsNone(result["auto_failover"])
            finally:
                history.close()


if __name__ == "__main__":
    unittest.main()
