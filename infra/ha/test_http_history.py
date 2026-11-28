from __future__ import annotations

import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from http_history import HttpHistory, observation, write_snapshot

NOW = 1795867200.0


def event(**changes: object) -> dict[str, object]:
    return {
        "ts": NOW,
        "duration": 0.125,
        "status": 200,
        "ha_node": "timeweb",
        "ha_service": "api",
        "ha_source": "requests",
        **changes,
    }


class HistoryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory()
        self.root = Path(self.directory.name)
        self.history = HttpHistory(self.root / "history.sqlite")
        self.log = self.root / "access.jsonl"

    def tearDown(self) -> None:
        self.history.close()
        self.directory.cleanup()

    def append(self, value: dict[str, object]) -> None:
        with self.log.open("a", encoding="utf-8") as stream:
            stream.write(json.dumps(value) + "\n")

    def test_rehearsal_history_cannot_be_presented_as_production(self) -> None:
        with self.history.connection:
            self.history.record(event(), NOW)
        with self.assertRaisesRegex(ValueError, "phase_mismatch"):
            HttpHistory(self.root / "history.sqlite", "production")
        with self.history.connection:
            self.history.connection.execute("DELETE FROM metadata WHERE name='deployment_phase'")
        with self.assertRaisesRegex(ValueError, "phase_mismatch"):
            HttpHistory(self.root / "history.sqlite", "production")
        clean = HttpHistory(self.root / "production.sqlite", "production")
        try:
            self.assertEqual(clean.snapshot(NOW)["deployment_phase"], "production")
            self.assertTrue(all(not row["hours"] for row in clean.snapshot(NOW)["nodes"]))
        finally:
            clean.close()

    def test_expected_standby_never_becomes_success_or_masks_real_requests(self) -> None:
        for change, expected in [
            ({}, "standby"),
            ({"ha_source": "requests"}, "failed"),
            ({"ha_service": "website"}, "failed"),
            ({"status": None}, "failed"),
            ({"status": 503}, "failed"),
        ]:
            row = event(ha_source="probes", status=502, expected_standby=True)
            row.update(change)
            self.assertEqual(observation(row, NOW)[4], expected)

    def test_existing_database_migrates_without_reclassifying_failures(self) -> None:
        path = self.root / "old.sqlite"
        with sqlite3.connect(path) as connection:
            connection.executescript("""
                CREATE TABLE hours (node TEXT, service TEXT, source TEXT, hour INTEGER,
                ok INTEGER, failed INTEGER, rejected INTEGER, latency_sum_ms REAL,
                latency_max_ms REAL, PRIMARY KEY(node,service,source,hour));
            """)
            connection.execute(
                "INSERT INTO hours VALUES (?,?,?,?,?,?,?,?,?)",
                ("netcup", "api", "probes", int(NOW), 0, 17, 0, 170, 10),
            )
        migrated = HttpHistory(path)
        try:
            before = migrated.snapshot(NOW)
            self.assertIsNotNone(before["role_accounting_since"])
            with migrated.connection:
                migrated.record(
                    event(ha_node="netcup", ha_source="probes", status=502, expected_standby=True),
                    NOW,
                )
            counts = migrated.snapshot(NOW)["nodes"][1]["hours"][0]["probes"]["api"]
            self.assertEqual((counts["failed"], counts["standby"], counts["ok"]), (17, 1, 0))
        finally:
            migrated.close()

    def test_restart_and_rename_rotation_do_not_double_count(self) -> None:
        self.append(event())
        self.assertEqual(self.history.ingest(self.log, NOW), 1)
        self.history.close()
        self.history = HttpHistory(self.root / "history.sqlite")
        self.assertEqual(self.history.ingest(self.log, NOW), 0)
        rotated = self.root / "rotated.jsonl"
        self.log.rename(rotated)
        self.assertEqual(self.history.ingest(rotated, NOW), 0)
        self.append(event(status=503))
        self.assertEqual(self.history.ingest(self.log, NOW), 1)
        counts = self.history.snapshot(NOW)["nodes"][0]["hours"][0]["requests"]["api"]
        self.assertEqual((counts["ok"], counts["failed"]), (1, 1))

    def test_partial_record_waits_and_malformed_record_does_not_block_next(self) -> None:
        row = json.dumps(event()).encode()
        self.log.write_bytes(row[:20])
        self.assertEqual(self.history.ingest(self.log, NOW), 0)
        with self.log.open("ab") as stream:
            stream.write(row[20:] + b"\ninvalid-json\n" + row + b"\n")
        self.assertEqual(self.history.ingest(self.log, NOW), 2)
        self.assertEqual(self.history.ingest(self.log, NOW), 0)

    def test_sources_services_and_hosts_remain_separate(self) -> None:
        for row in [
            event(),
            event(ha_node="netcup", status=500),
            event(ha_service="website", status=302),
            event(ha_source="probes", content_ok=False),
        ]:
            self.append(row)
        self.history.ingest(self.log, NOW)
        a, b = self.history.snapshot(NOW)["nodes"]
        self.assertEqual(a["hours"][0]["requests"]["api"]["ok"], 1)
        self.assertEqual(a["hours"][0]["requests"]["website"]["ok"], 1)
        self.assertEqual(a["hours"][0]["probes"]["api"]["failed"], 1)
        self.assertEqual(b["hours"][0]["requests"]["api"]["failed"], 1)

    def test_client_rejection_is_not_an_outage_but_failed_probe_is(self) -> None:
        for row in [
            event(status=401),
            event(ha_source="probes", status=401, content_ok=False),
            event(ha_source="probes", status=None, content_ok=False),
        ]:
            self.append(row)
        self.history.ingest(self.log, NOW)
        hour = self.history.snapshot(NOW)["nodes"][0]["hours"][0]
        self.assertEqual(hour["requests"]["api"]["rejected"], 1)
        self.assertEqual(hour["requests"]["api"]["failed"], 0)
        self.assertEqual(hour["probes"]["api"]["failed"], 2)

    def test_boundary_retention_and_unknown_gaps(self) -> None:
        for row in [event(ts=NOW - 167 * 3600), event(ts=NOW - 168 * 3600), event(ts=NOW + 11)]:
            self.append(row)
        self.assertEqual(self.history.ingest(self.log, NOW), 1)
        self.assertEqual(len(self.history.snapshot(NOW)["nodes"][0]["hours"]), 1)
        self.assertEqual(self.history.snapshot(NOW + 3600)["nodes"][0]["hours"], [])

    def test_no_request_data_or_guessed_authority_reaches_storage(self) -> None:
        self.append(
            event(
                request={
                    "uri": "private-url-marker",
                    "headers": {"Authorization": "secret-marker"},
                },
                user_id="private-user-marker",
            )
        )
        self.history.ingest(self.log, NOW)
        snapshot = self.history.snapshot(NOW)
        write_snapshot(self.root / "snapshot.json", snapshot)
        dump = (
            "\n".join(self.history.connection.iterdump())
            + (self.root / "snapshot.json").read_text()
        )
        for secret in ["private-url-marker", "secret-marker", "private-user-marker"]:
            self.assertNotIn(secret, dump)
        self.assertIsNone(snapshot["auto_failover"])
        self.assertEqual(snapshot["nodes"][0]["state"], "UNKNOWN")
        self.assertIsNone(snapshot["nodes"][0]["backend_version"])
        self.assertIsNone(snapshot["nodes"][0]["ready"])

    def test_invalid_or_unattributed_input_cannot_be_assigned_to_primary(self) -> None:
        for row in [
            event(ha_node=""),
            event(ha_node="untrusted"),
            event(ts=True),
            event(duration=float("nan")),
            event(duration=-1),
            event(status=200.0),
            event(ha_source="forged"),
            event(ha_service="private-url"),
        ]:
            self.assertIsNone(observation(row, NOW))


if __name__ == "__main__":
    unittest.main()
