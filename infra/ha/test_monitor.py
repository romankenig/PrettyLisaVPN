"""Independent monitoring keeps origin counters authoritative and stale data stale."""

import copy
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from http_history import HttpHistory, empty_counts, iso
from monitor import (
    classify_probe,
    merge,
    replica_healthy,
    replica_lag,
    validate_phase,
    validated_origin,
)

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
    def test_automation_setting_is_explicit_and_does_not_invent_node_health(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            history = HttpHistory(Path(directory) / "history.sqlite", "production")
            snapshot = history.snapshot(NOW)
            for setting in (None, True, False):
                result = merge(snapshot, {}, auto_failover=setting)
                self.assertIs(result["auto_failover"], setting)
                self.assertEqual(result["nodes"], snapshot["nodes"])
            self.assertIsNone(snapshot["auto_failover"])
            history.connection.close()

    def test_production_rejects_rehearsal_origin_and_requires_exclusive_marker(self) -> None:
        with self.assertRaisesRegex(ValueError, "origin_phase_mismatch"):
            validated_origin(origin(), "timeweb", NOW, "production")
        value = {**origin(), "deployment_phase": "production"}
        self.assertEqual(validated_origin(value, "timeweb", NOW, "production")["id"], "timeweb")
        with (
            tempfile.TemporaryDirectory() as directory,
            patch("monitor.ROOT", Path(directory) / "monitoring"),
        ):
            root = Path(directory)
            with self.assertRaises(RuntimeError):
                validate_phase("production")
            (root / "PRODUCTION_DATA").touch()
            validate_phase("production")
            with self.assertRaises(RuntimeError):
                validate_phase("rehearsal")
            (root / "REHEARSAL_ONLY").touch()
            with self.assertRaises(RuntimeError):
                validate_phase("production")

    def test_unknown_lag_does_not_become_zero(self) -> None:
        member = {"name": "ha-replica", "role": "sync_standby", "lag": 0}
        self.assertEqual(replica_lag({"members": [member]}, "netcup"), 0)
        for lag in (None, "unknown", -1, True):
            self.assertIsNone(replica_lag({"members": [{**member, "lag": lag}]}, "netcup"))
        self.assertIsNone(replica_lag({"members": [member]}, "timeweb"))

    def test_standby_exemption_requires_fresh_healthy_replica_and_only_api_502(self) -> None:
        value = {"ha_node": "netcup", "ha_service": "api", "status": 502}
        row = {"state": "STANDBY", "observed_at": iso(NOW), "replica_healthy": True}
        self.assertTrue(classify_probe(value, {"netcup": row}, NOW)["expected_standby"])
        for change in [
            {"state": "ACTIVE"},
            {"replica_healthy": False},
            {"observed_at": iso(NOW - 21)},
            {"observed_at": iso(NOW + 1)},
        ]:
            self.assertFalse(
                classify_probe(value, {"netcup": {**row, **change}}, NOW)["expected_standby"]
            )
        self.assertFalse(classify_probe(value, {}, NOW)["expected_standby"])
        for change in [{"status": None}, {"status": 503}, {"ha_service": "website"}]:
            self.assertFalse(
                classify_probe({**value, **change}, {"netcup": row}, NOW)["expected_standby"]
            )

    def test_replica_health_requires_both_stores_and_running_replay(self) -> None:
        pg = {"role": "replica", "state": "running", "xlog": {"paused": False}}
        cache = {
            "role": "slave",
            "master_link_status": "up",
            "master_sync_in_progress": "0",
            "master_host": "10.77.29.1",
        }
        self.assertTrue(replica_healthy(pg, cache, "10.77.29.1"))
        for change in [
            {"role": "primary"},
            {"state": "stopped"},
            {"xlog": {"paused": True}},
            {"xlog": {}},
        ]:
            self.assertFalse(replica_healthy({**pg, **change}, cache, "10.77.29.1"))
        for change in [
            {"role": "master"},
            {"master_link_status": "down"},
            {"master_sync_in_progress": "1"},
            {"master_host": "127.0.0.1"},
        ]:
            self.assertFalse(replica_healthy(pg, {**cache, **change}, "10.77.29.1"))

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
