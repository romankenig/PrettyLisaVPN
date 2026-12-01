"""Ownership transitions use fake effects; no remote fault injection."""

import json
import unittest
from unittest.mock import patch

from node_guard import Runtime, reconcile


class Effects:
    def __init__(self, armed: bool = True) -> None:
        self.events: list[str] = []
        self.armed = armed

    def stop_application(self) -> None:
        self.events.append("stop")

    def start_application(self) -> bool:
        self.events.append("start")
        return self.armed

    def follow(self, address: str) -> None:
        self.events.append("follow:" + address)

    def promote(self) -> None:
        self.events.append("promote")


class GuardTests(unittest.TestCase):
    def test_only_confirmed_local_primary_can_activate_application(self) -> None:
        ops = Effects()
        self.assertEqual(reconcile(True, False, "10.77.29.2", ops), "ACTIVE")
        self.assertEqual(ops.events, ["promote", "start"])

    def test_unarmed_candidate_does_not_claim_active_application(self) -> None:
        self.assertEqual(reconcile(True, False, "10.77.29.2", Effects(False)), "DATA_PRIMARY")

    def test_stop_precedes_cache_following(self) -> None:
        ops = Effects()
        self.assertEqual(reconcile(False, True, "10.77.29.2", ops), "STANDBY")
        self.assertEqual(ops.events, ["stop", "follow:10.77.29.2"])

    def test_no_authority_and_contradictory_authority_both_close_writers(self) -> None:
        for local, peer in [(False, False), (True, True)]:
            ops = Effects()
            self.assertEqual(reconcile(local, peer, "10.77.29.2", ops), "UNKNOWN")
            self.assertEqual(ops.events, ["stop", "follow:127.0.0.1"])

    def test_cache_promotion_error_cannot_start_application(self) -> None:
        class Broken(Effects):
            def promote(self) -> None:
                raise RuntimeError("unavailable")

        ops = Broken()
        with self.assertRaises(RuntimeError):
            reconcile(True, False, "10.77.29.2", ops)
        self.assertEqual(ops.events, [])


class ApplicationServicesTests(unittest.TestCase):
    def setUp(self) -> None:
        self.runtime = Runtime(
            "unused", "10.77.29.1", ("backend", "fleet-worker", "product-analytics")
        )
        self.services = set(self.runtime.services)

    @patch("node_guard.Path.is_file", return_value=True)
    @patch("node_guard.primary", return_value=True)
    @patch("node_guard.command", return_value="")
    def test_missing_worker_is_started_even_when_backend_is_running(self, cmd, *_):
        with patch.object(
            self.runtime,
            "application_state",
            side_effect=[({"backend"}, {"backend"}), (self.services, self.services)],
        ):
            self.assertTrue(self.runtime.start_application())
        args = cmd.call_args.args[0]
        self.assertNotIn("--no-recreate", args)
        self.assertIn("--no-build", args)
        self.assertEqual(args[args.index("--pull") + 1], "never")
        self.assertIn("--no-deps", args)
        self.assertEqual(set(args[-3:]), self.services)

    @patch("node_guard.Path.is_file", return_value=True)
    @patch("node_guard.primary", return_value=True)
    @patch("node_guard.command")
    def test_running_backend_with_unhealthy_status_cannot_claim_active(self, cmd, *_):
        with patch.object(
            self.runtime,
            "application_state",
            return_value=(self.services, {"fleet-worker", "product-analytics"}),
        ):
            self.assertFalse(self.runtime.start_application())
        cmd.assert_not_called()

    @patch("node_guard.Path.is_file", return_value=True)
    @patch("node_guard.primary", side_effect=[True, False])
    @patch("node_guard.command", return_value="")
    def test_authority_expiry_after_start_closes_every_application_service(self, *_):
        with (
            patch.object(self.runtime, "application_state", return_value=(set(), set())),
            patch.object(self.runtime, "stop_application") as stop,
        ):
            with self.assertRaisesRegex(RuntimeError, "authority_expired"):
                self.runtime.start_application()
        stop.assert_called_once()

    def test_starting_paused_and_short_lived_workers_cannot_claim_readiness(self):
        def row(service, **updates):
            return {
                "Service": service,
                "Running": True,
                "Paused": False,
                "Restarting": False,
                "Health": None,
                "StartedAt": "2026-11-28T10:00:00Z",
                "ConfigHash": "a" * 64,
                **updates,
            }

        rows = [
            row("backend", Health="starting"),
            row("fleet-worker", Paused=True),
            row("product-analytics", StartedAt="2026-11-28T10:00:59Z"),
        ]
        with (
            patch.object(
                self.runtime,
                "configuration_hashes",
                return_value=dict.fromkeys(self.services, "a" * 64),
            ),
            patch(
                "node_guard.command", side_effect=["id1 id2 id3", "\n".join(map(json.dumps, rows))]
            ),
            patch("node_guard.time.time", return_value=1795860060),
        ):
            self.assertEqual(
                self.runtime.application_state(), ({"backend", "product-analytics"}, set())
            )
        rows[0]["Health"] = "healthy"
        rows[1]["Paused"] = False
        rows[2]["StartedAt"] = "2026-11-28T10:00:00Z"
        with (
            patch.object(
                self.runtime,
                "configuration_hashes",
                return_value=dict.fromkeys(self.services, "a" * 64),
            ),
            patch(
                "node_guard.command", side_effect=["id1 id2 id3", "\n".join(map(json.dumps, rows))]
            ),
            patch("node_guard.time.time", return_value=1795860060),
        ):
            self.assertEqual(self.runtime.application_state(), (self.services, self.services))

    def test_healthy_stale_container_is_not_ready_or_current(self):
        for digest in [None, "b" * 64]:
            with (
                self.subTest(digest=digest),
                patch.object(
                    self.runtime,
                    "configuration_hashes",
                    return_value=dict.fromkeys(self.services, "a" * 64),
                ),
                patch(
                    "node_guard.command",
                    side_effect=[
                        "id1",
                        json.dumps(
                            {
                                "Service": "backend",
                                "ConfigHash": digest,
                                "Running": True,
                                "Paused": False,
                                "Restarting": False,
                                "Health": "healthy",
                                "StartedAt": "2026-11-28T10:00:00Z",
                            }
                        ),
                    ],
                ),
            ):
                self.assertEqual(self.runtime.application_state(), (set(), set()))

    def test_configuration_hashes_require_every_approved_service(self):
        valid = "\n".join(f"{name} {'a' * 64}" for name in self.services)
        with patch("node_guard.command", return_value=valid):
            self.assertEqual(
                self.runtime.configuration_hashes(), dict.fromkeys(self.services, "a" * 64)
            )
        for output in [
            "",
            "backend secret",
            "backend " + "a" * 64,
            valid + "\nbackend " + "b" * 64,
        ]:
            with self.subTest(output=output), patch("node_guard.command", return_value=output):
                with self.assertRaises(RuntimeError):
                    self.runtime.configuration_hashes()

    @patch("node_guard.Path.is_file", return_value=True)
    @patch("node_guard.primary", return_value=True)
    @patch("node_guard.command", return_value="")
    def test_recreation_must_produce_current_healthy_containers(self, cmd, *_):
        with patch.object(self.runtime, "application_state", return_value=(set(), set())):
            self.assertFalse(self.runtime.start_application())
        self.assertNotIn("--no-recreate", cmd.call_args.args[0])

    def test_service_configuration_cannot_select_data_or_duplicate_workers(self):
        for services in [("backend", "postgres"), ("fleet-worker",), ("backend", "backend")]:
            with self.assertRaises(ValueError):
                Runtime("unused", "10.77.29.1", services)


if __name__ == "__main__":
    unittest.main()
