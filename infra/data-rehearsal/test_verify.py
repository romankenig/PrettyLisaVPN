"""Fail-closed controller checks; real data-plane tests are in verify.py."""

import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

import verify


class RehearsalGuardTests(unittest.TestCase):
    def host(self):
        return verify.Host("192.0.2.10", Path("private-key"), Path("known-hosts"))

    def test_rejects_live_hosts_and_same_node_before_ssh(self):
        with patch("verify.subprocess.run") as run:
            for primary, replica in [
                *[(address, "192.0.2.10") for address in verify.LIVE_HOSTS],
                ("192.0.2.10", "192.0.2.10"),
                ("192.0.2.10; echo injection", "192.0.2.11"),
                ("host.example", "192.0.2.11"),
            ]:
                with self.subTest(primary=primary), self.assertRaises(ValueError):
                    verify.validate_hosts(primary, replica)
            run.assert_not_called()

    def test_unverified_host_cannot_run_commands(self):
        with patch("verify.subprocess.run") as run:
            with self.assertRaises(RuntimeError):
                self.host().run("docker compose stop")
            run.assert_not_called()

    def test_wrong_scope_marker_rejects_mutation(self):
        result = subprocess.CompletedProcess([], 0, "production\n", "")
        host = self.host()
        with patch("verify.subprocess.run", return_value=result) as run:
            with self.assertRaises(RuntimeError):
                host.verify_scope()
            self.assertFalse(host.verified)
            self.assertEqual(run.call_count, 1)

    def test_unexpected_application_container_rejects_drill(self):
        results = [
            subprocess.CompletedProcess([], 0, verify.MARKER, ""),
            subprocess.CompletedProcess([], 0, "production-backend-1", ""),
        ]
        with patch("verify.subprocess.run", side_effect=results) as run:
            with self.assertRaises(RuntimeError):
                self.host().verify_scope()
            self.assertEqual(run.call_count, 2)

    def test_ssh_failure_does_not_disclose_output_or_command(self):
        host = self.host()
        host.verified = True
        result = subprocess.CompletedProcess([], 1, "sensitive output", "sensitive error")
        with patch("verify.subprocess.run", return_value=result) as run:
            with self.assertRaises(RuntimeError) as error:
                host.run("command with secret")
            self.assertNotIn("secret", str(error.exception))
            self.assertNotIn("sensitive", str(error.exception))
            argv = run.call_args.args[0]
            self.assertIn("StrictHostKeyChecking=yes", argv)
            self.assertIn("BatchMode=yes", argv)

    def test_temporary_probe_failure_can_recover(self):
        with patch("verify.time.sleep"), patch("verify.time.monotonic", side_effect=[0, 1, 2]):
            check = unittest.mock.Mock(side_effect=[RuntimeError("starting"), True])
            verify.wait_for(check, "startup", timeout=5)
            self.assertEqual(check.call_count, 2)

    def test_failed_probe_cannot_be_reported_as_success(self):
        with patch("verify.time.sleep"), patch("verify.time.monotonic", side_effect=[0, 1, 6]):
            with self.assertRaises(RuntimeError):
                verify.wait_for(lambda: False, "unavailable replica", timeout=5)


if __name__ == "__main__":
    unittest.main()
