"""Ownership transitions use fake effects; no remote fault injection."""

import unittest

from node_guard import reconcile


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


if __name__ == "__main__":
    unittest.main()
