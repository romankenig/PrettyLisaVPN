"""Deterministic time accounting and read-only external probe coverage."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from http_history import iso
from reliability_history import DAY, ReliabilityHistory, public_probe, quantile, states

START = 1797076800.0


def snapshot(now, active="timeweb", standby_ok=True):
    return {
        "nodes": [
            {
                "id": n,
                "state": "ACTIVE" if n == active else "STANDBY",
                "observed_at": iso(now),
                "ready": n == active,
                "replica_healthy": standby_ok if n != active else None,
                "replication_lag_bytes": 0,
                "backend_version": "1.6.5" if n == active else None,
            }
            for n in ("timeweb", "netcup")
        ]
    }


def probe(ok=True, status=200):
    return {"ok": ok, "status": status, "ms": 87}


class HistoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / "history.sqlite"
        self.h = ReliabilityHistory(self.path)

    def tearDown(self):
        self.h.db.close()
        self.temp.cleanup()

    def record(self, at, ok=True, active="timeweb"):
        self.h.record(snapshot(at, active), probe(ok, 200 if ok else 503), at)

    def test_gap_is_unknown_not_healthy_and_not_failed(self):
        self.record(START)
        self.record(START + 120)
        rows = self.h.snapshot(START + 120)["intervals"]["service"]
        self.assertEqual(rows, [[START, START + 30, "UP"], [START + 30, START + 120, "UNKNOWN"]])

    def test_shutdown_node_does_not_imply_public_outage(self):
        s = snapshot(START)
        s["nodes"][0]["observed_at"] = iso(START - 120)
        result = states(s, probe(), START, {"timeweb": {"status": None}})
        self.assertEqual(result["timeweb"], "DOWN")
        self.assertEqual(result["service"], "UP")
        self.assertEqual(result["protection"], "DOWN")
        self.assertEqual(states(s, probe(), START)["timeweb"], "UNKNOWN")

    def test_local_readiness_does_not_hide_failed_origin_api(self):
        result = states(
            snapshot(START), probe(), START, {"timeweb": {"status": 503, "content_ok": False}}
        )
        self.assertEqual(result["timeweb"], "DOWN")
        self.assertEqual(result["service"], "UP")

    def test_reserve_is_healthy_without_running_api(self):
        result = states(snapshot(START), probe(), START)
        self.assertEqual(result["netcup"], "STANDBY")
        self.assertEqual(result["protection"], "UP")
        result = states(snapshot(START, standby_ok=False), probe(), START)
        self.assertEqual(result["netcup"], "DEGRADED")
        self.assertEqual(result["protection"], "DOWN")

    def test_failover_persists_across_restart_and_unknown(self):
        self.record(START)
        s = snapshot(START + 15)
        for n in s["nodes"]:
            n["state"] = "UNKNOWN"
        self.h.record(s, probe(False, 503), START + 15)
        self.h.db.close()
        self.h = ReliabilityHistory(self.path)
        self.record(START + 30, active="netcup")
        self.record(START + 45, active="netcup")
        events = self.h.snapshot(START + 45)["events"]
        self.assertEqual(
            events,
            [{"at": START + 30, "kind": "ROLE_CHANGE", "source": "timeweb", "target": "netcup"}],
        )

    def test_duplicate_and_backwards_clock_do_not_count(self):
        self.record(START)
        self.record(START)
        self.record(START - 15)
        self.assertEqual(self.h.snapshot(START)["hours"][0]["checks"], 1)

    def test_incident_is_not_smeared_over_whole_hour(self):
        self.record(START)
        self.record(START + 15, False)
        self.record(START + 30, False)
        self.record(START + 45)
        rows = self.h.snapshot(START + 45)["intervals"]["service"]
        self.assertEqual(rows, [[START, START + 15, "UP"], [START + 15, START + 45, "DOWN"]])
        h = self.h.snapshot(START + 45)["hours"][0]
        self.assertEqual((h["checks"], h["failed"], h["http5xx"], h["p95"]), (4, 2, 2, 100))

    def test_moscow_midnight_and_year_rollup(self):
        midnight = (int((START + 10800) // DAY) + 1) * DAY - 10800
        self.record(midnight - 15)
        self.record(midnight + 15)
        days = [d for d in self.h.snapshot(midnight + 15)["days"] if d["stream"] == "service"]
        self.assertEqual(
            [(d["at"], d["seconds"]) for d in days], [(midnight - DAY, 15), (midnight, 15)]
        )
        self.record(midnight + 91 * DAY)
        view = self.h.snapshot(midnight + 91 * DAY)
        self.assertTrue(any(d["at"] == midnight - DAY for d in view["days"]))
        self.assertFalse(any(h["at"] < midnight + DAY for h in view["hours"]))
        self.assertTrue(all(r[0] >= midnight + DAY for r in view["intervals"]["service"]))

    def test_version_change_is_not_inferred_restart(self):
        self.record(START)
        s = snapshot(START + 15)
        s["nodes"][0]["backend_version"] = "1.6.6"
        self.h.record(s, probe(), START + 15)
        self.assertEqual(self.h.snapshot(START + 15)["events"][0]["kind"], "VERSION_CHANGE")

    def test_no_p95_without_success(self):
        self.record(START, False)
        self.assertIsNone(self.h.snapshot(START)["hours"][0]["p95"])
        self.assertIsNone(quantile([0] * 10, 0.95))

    def test_public_probe_checks_content_and_keeps_failures(self):
        with patch("reliability_history.http.client.HTTPSConnection") as cls:
            response = cls.return_value.getresponse.return_value
            response.status = 200
            response.getheader.return_value = "application/json"
            response.read.return_value = (
                b'{"status":"ready","dependencies":{"postgresql":true,"valkey":true}}'
            )
            self.assertTrue(public_probe()["ok"])
            cls.assert_called_with("api.prettylisavpn.com", timeout=4)
            response.read.return_value = b"{}"
            self.assertFalse(public_probe()["ok"])
            cls.return_value.request.side_effect = TimeoutError()
            self.assertIsNone(public_probe()["status"])


if __name__ == "__main__":
    unittest.main()
