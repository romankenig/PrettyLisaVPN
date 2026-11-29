"""Persistent observations deduplicate incidents; email failure retains the outbox."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from http_history import iso
from incidents import Incidents, TunnelSMTP, backup_summary, deliver

NOW = 1795874400.0


def snapshot() -> dict:
    return {
        "deployment_phase": "rehearsal",
        "backup": {"state": "UNKNOWN"},
        "nodes": [
            {"id": "timeweb", "state": "ACTIVE", "ready": True, "observed_at": iso(NOW)},
            {
                "id": "netcup",
                "state": "STANDBY",
                "ready": False,
                "observed_at": iso(NOW),
                "replica_healthy": True,
            },
        ],
    }


class IncidentTests(unittest.TestCase):
    def test_production_has_separate_baseline_and_does_not_publish_rehearsal_events(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            store = Incidents(Path(directory) / "events.sqlite")
            value = snapshot()
            value["backup"]["state"] = "OK"
            for _ in range(3):
                store.update(value, NOW)
            value["deployment_phase"] = "production"
            value["backup"]["state"] = "UNKNOWN"
            value["nodes"][0].update(state="STANDBY", ready=False, replica_healthy=True)
            value["nodes"][1].update(state="ACTIVE", ready=True)
            for _ in range(3):
                self.assertEqual(store.update(value, NOW), [])
            self.assertEqual(store.db.execute("SELECT count(*) FROM events").fetchone()[0], 1)
            store.db.close()

    def test_tunnel_keeps_smtp_certificate_hostname_and_fixed_local_destination(self) -> None:
        context = MagicMock()
        with patch("incidents.socket.create_connection") as connect:
            smtp = TunnelSMTP(context=context)
            smtp._get_socket("smtp.timeweb.ru", 465, 10)
            connect.assert_called_once_with(("127.0.0.1", 1465), timeout=3)
            context.wrap_socket.assert_called_once_with(
                connect.return_value, server_hostname="smtp.timeweb.ru"
            )

    def test_reachable_standby_with_broken_replication_raises_an_incident(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            store = Incidents(Path(directory) / "events.sqlite")
            value = snapshot()
            for _ in range(3):
                store.update(value, NOW)
            value["nodes"][1]["replica_healthy"] = False
            for _ in range(3):
                events = store.update(value, NOW)
            self.assertEqual([row["kind"] for row in events], ["NODE_UNAVAILABLE"])
            self.assertEqual(events[0]["node_id"], "netcup")
            store.db.close()

    def test_restart_deduplicates_and_three_observations_confirm_failover(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "events.sqlite"
            value = snapshot()
            store = Incidents(path)
            for _ in range(3):
                self.assertEqual(store.update(value, NOW), [])
            value["nodes"][0]["state"] = "UNAVAILABLE"
            self.assertEqual(store.update(value, NOW), [])
            self.assertEqual(store.update(value, NOW), [])
            events = store.update(value, NOW)
            self.assertEqual([e["kind"] for e in events], ["NODE_UNAVAILABLE"])
            value["nodes"][1].update(state="ACTIVE", ready=True)
            events = store.update(value, NOW)
            self.assertEqual({e["kind"] for e in events}, {"NODE_UNAVAILABLE", "FAILOVER"})
            store.db.close()
            store = Incidents(path)
            self.assertEqual(store.update(value, NOW), events)
            store.db.close()

    def test_second_private_mail_path_is_used_when_first_tls_path_fails(self) -> None:
        context = MagicMock()
        context.wrap_socket.side_effect = [OSError("tunnel unavailable"), MagicMock()]
        with patch("incidents.socket.create_connection") as connect:
            smtp = TunnelSMTP(context=context, tunnel_hosts=["10.77.29.2", "10.77.29.1"])
            smtp._get_socket("smtp.timeweb.ru", 465, 10)
            self.assertEqual(
                [call.args[0] for call in connect.call_args_list],
                [("10.77.29.2", 1465), ("10.77.29.1", 1465)],
            )
            self.assertEqual(context.wrap_socket.call_count, 2)

    def test_backup_requires_other_provider_fresh_copy_and_reports_latest_failure(self) -> None:
        origins = {row["id"]: row for row in snapshot()["nodes"]}
        origins["netcup"]["backup_offsite"] = {
            "state": "VERIFIED",
            "source_node": "timeweb",
            "created_at": iso(NOW - 600),
            "verified_at": iso(NOW),
        }
        self.assertEqual(backup_summary(origins, NOW)["state"], "OK")
        self.assertEqual(backup_summary(origins, NOW, "production")["state"], "UNKNOWN")
        origins["netcup"]["backup_offsite"]["deployment_phase"] = "production"
        self.assertEqual(backup_summary(origins, NOW, "production")["state"], "OK")
        self.assertEqual(backup_summary(origins, NOW)["state"], "UNKNOWN")
        origins["netcup"]["backup_offsite"]["deployment_phase"] = "rehearsal"
        origins["netcup"]["backup_offsite"]["verified_at"] = iso(NOW - 601)
        self.assertEqual(backup_summary(origins, NOW)["state"], "FAILED")
        origins["timeweb"]["backup_local"] = {"state": "FAILED"}
        self.assertEqual(backup_summary(origins, NOW)["state"], "FAILED")

    def test_smtp_failure_keeps_same_message_id_until_acceptance(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            store = Incidents(Path(directory) / "events.sqlite")
            value = snapshot()
            value["backup"]["state"] = "OK"
            store.update(value, NOW)
            config = {
                "host": "smtp.example.invalid",
                "port": 465,
                "sender": "alert@example.invalid",
                "recipient": "help@prettylisavpn.com",
                "username": "fixture",
                "password": "fixture",
            }
            smtp = MagicMock()
            with patch("incidents.smtplib.SMTP_SSL") as factory:
                factory.return_value.__enter__.return_value = smtp
                smtp.send_message.side_effect = OSError("temporary failure")
                with self.assertRaises(OSError):
                    deliver(store.db, config)
                message_id = smtp.send_message.call_args.args[0]["Message-ID"]
                self.assertIsNone(store.db.execute("SELECT sent_at FROM events").fetchone()[0])
                smtp.send_message.side_effect = None
                smtp.send_message.return_value = {}
                self.assertTrue(deliver(store.db, config))
                self.assertEqual(smtp.send_message.call_args.args[0]["Message-ID"], message_id)
                self.assertFalse(deliver(store.db, config))
            store.db.close()


if __name__ == "__main__":
    unittest.main()
