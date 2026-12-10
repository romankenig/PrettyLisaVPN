"""Exercise ownership against a new, empty, loopback-only etcd instance."""

import os
import socket
import ssl
import subprocess
import time
import unittest
from uuid import uuid4

from dns_controller import Authority

IMAGE = (
    "gcr.io/etcd-development/etcd@sha256:"
    "47d217be8ec4ca943954b5f4bf8029ee9bc0ffb05fbe2a44d579a1f640e03ed4"
)


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@unittest.skipUnless(os.environ.get("HA_DNS_DOCKER_TEST") == "1", "isolated Docker opt-in")
class DNSAuthorityIntegrationTests(unittest.TestCase):
    def test_only_lease_owner_writes_and_intent_survives_owner_loss(self):
        name = "pl-dns-acceptance-" + uuid4().hex
        client_port, peer_port = free_port(), free_port()
        while peer_port == client_port:
            peer_port = free_port()
        client = f"http://127.0.0.1:{client_port}"
        peer = f"http://127.0.0.1:{peer_port}"
        subprocess.run(
            [
                "docker",
                "run",
                "--detach",
                "--name",
                name,
                "--network",
                "host",
                "--read-only",
                "--cap-drop",
                "ALL",
                "--security-opt",
                "no-new-privileges:true",
                "--memory",
                "256m",
                "--cpus",
                "0.5",
                "--tmpfs",
                "/etcd-data:rw,nosuid,size=64m",
                IMAGE,
                "/usr/local/bin/etcd",
                "--name",
                "isolated",
                "--data-dir",
                "/etcd-data",
                "--listen-client-urls",
                client,
                "--advertise-client-urls",
                client,
                "--listen-peer-urls",
                peer,
                "--initial-advertise-peer-urls",
                peer,
                "--initial-cluster",
                "isolated=" + peer,
                "--initial-cluster-token",
                name,
            ],
            check=True,
            capture_output=True,
            timeout=120,
        )
        try:

            def authority():
                value = Authority.__new__(Authority)
                value.endpoint = client
                value.context = ssl.create_default_context()
                value.owner = uuid4().hex
                value.lease = ""
                value.deadline = 0
                return value

            first, second = authority(), authority()
            deadline = time.monotonic() + 30
            while time.monotonic() < deadline:
                try:
                    first.post("kv/range", {"key": "dGVzdA=="})
                    break
                except OSError:
                    time.sleep(0.2)
            else:
                logs = subprocess.run(
                    ["docker", "logs", "--tail", "20", name],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )
                self.fail("isolated_etcd_did_not_start: " + logs.stderr[-2000:])
            self.assertTrue(first.acquire())
            first.save({"current": "A", "intent": "B"})
            self.assertFalse(second.acquire())
            with self.assertRaisesRegex(ValueError, "lease_lost"):
                second.save({"current": "B"})
            second.release()
            first.release()
            self.assertTrue(second.acquire())
            self.assertEqual(second.read(), {"current": "A", "intent": "B"})
            with self.assertRaisesRegex(ValueError, "lease_lost"):
                first.check()
            second.release()
        finally:
            # Only the unique disposable container created by this test.
            subprocess.run(
                ["docker", "rm", "--force", name], check=True, capture_output=True, timeout=30
            )


if __name__ == "__main__":
    unittest.main()
