import json
import ssl
import subprocess
import unittest
from unittest.mock import MagicMock, patch

from topology import (
    attach,
    authority,
    cache_observations,
    fresh,
    inventory,
    observation,
    public_check,
)


class TopologyTests(unittest.TestCase):
    def example(self):
        return {
            "schema_version": 1,
            "nodes": [
                {
                    "id": "netcup",
                    "logical_name": "B",
                    "lifecycle": "active",
                    "public_ip": "192.0.2.1",
                    "secret": "must-not-export",
                }
            ],
            "links": [],
        }

    def test_inventory_replacement_does_not_change_physical_history(self):
        value = self.example()
        value["nodes"][0]["lifecycle"] = "retired"
        value["nodes"].append(
            {
                "id": "netcup-new",
                "logical_name": "B",
                "lifecycle": "prepared",
                "public_ip": "192.0.2.2",
            }
        )
        result = attach(
            value, {"netcup": {"operations": [observation("disk", "1 GiB", "local:test", 100)]}}
        )
        self.assertEqual(len(result["nodes"][0]["observations"]), 1)
        self.assertEqual(result["nodes"][1]["observations"], [])
        self.assertNotIn("secret", result["nodes"][0])

    def test_stale_future_missing_observations_are_not_fresh(self):
        row = observation("role", "replica", "peer:Patroni", 100)
        self.assertTrue(fresh(row, 101))
        self.assertFalse(fresh(row, 221))
        self.assertFalse(fresh(row, 99))
        self.assertFalse(fresh({}, 100))

    def test_invalid_or_duplicate_identity_rejected(self):
        value = self.example()
        value["nodes"].append(value["nodes"][0])
        with self.assertRaises(ValueError):
            inventory(value)

    def test_unobserved_target_links_cannot_appear_observed(self):
        value = self.example()
        value["links"] = [
            {
                "from": "netcup",
                "to": "netcup",
                "kind": "origin",
                "lifecycle": "prepared",
                "evidence": "planned",
            }
        ]
        self.assertEqual(inventory(value)["links"][0]["evidence"], "planned")
        value["links"][0]["to"] = "invented"
        with self.assertRaises(ValueError):
            inventory(value)

    def test_loss_of_each_member_and_majority_are_distinct(self):
        endpoints = [f"https://10.77.29.{i}:2379" for i in (1, 2, 3)]
        for missing in (set(), {0}, {1}, {2}, {0, 1}, {0, 2}, {1, 2}):
            with self.subTest(missing=missing):
                rows = [
                    {"endpoint": endpoint, "health": i not in missing}
                    for i, endpoint in enumerate(endpoints)
                ]
                result = subprocess.CompletedProcess(
                    [], bool(missing), json.dumps(rows).encode(), b""
                )
                with patch("topology.subprocess.run", return_value=result):
                    observed = authority(100)
                expected = "OK" if not missing else "DEGRADED" if len(missing) == 1 else "FAILED"
                self.assertEqual(observed[0]["state"], expected)
                self.assertEqual(
                    len([o for o in observed[1:] if o["state"] == "FAILED"]), len(missing)
                )
                self.assertFalse(any(o["key"] == "backend" for o in observed))

    def test_cache_disconnect_catching_up_and_write_failure_do_not_look_healthy(self):
        observed = cache_observations(
            {
                "role": "slave",
                "master_link_status": "down",
                "master_sync_in_progress": "1",
                "aof_last_write_status": "err",
                "used_memory": "123",
                "secret": "do-not-export",
            },
            100,
        )
        states = {row["key"]: row["state"] for row in observed}
        self.assertEqual(states["valkey_master_link_status"], "FAILED")
        self.assertEqual(states["valkey_master_sync_in_progress"], "DEGRADED")
        self.assertEqual(states["valkey_aof_last_write_status"], "FAILED")
        self.assertNotIn("do-not-export", json.dumps(observed))
        self.assertEqual(cache_observations({}, 100), [])
        self.assertEqual(
            cache_observations({"master_link_status": "new-value"}, 100)[0]["state"], "UNKNOWN"
        )

    def test_public_readiness_requires_dependencies_and_tls_is_verified(self):
        connection = MagicMock()
        connection.sock.getpeername.return_value = ("192.0.2.1", 443)
        connection.sock.getpeercert.return_value = {"notAfter": "Jan 1 00:00:00 2027 GMT"}
        response = connection.getresponse.return_value
        response.status = 200
        for available in (True, False):
            response.read.return_value = json.dumps(
                {"status": "ready", "dependencies": {"postgresql": True, "valkey": available}}
            ).encode()
            with patch(
                "topology.http.client.HTTPSConnection", return_value=connection
            ) as constructor:
                observed = public_check(("api-a.prettylisavpn.com", "/ready", "ready"), 100)
            self.assertEqual(observed[0]["state"], "OK" if available else "FAILED")
            context = constructor.call_args.kwargs["context"]
            self.assertTrue(context.check_hostname)
            self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        self.assertEqual(connection.request.call_args.args[:2], ("GET", "/ready"))
        for failure in (ssl.SSLCertVerificationError(), OSError("DNS unavailable")):
            connection.connect.side_effect = failure
            with patch("topology.http.client.HTTPSConnection", return_value=connection):
                observed = public_check(("api-a.prettylisavpn.com", "/ready", "ready"), 100)
            self.assertEqual(observed[0]["state"], "FAILED")


if __name__ == "__main__":
    unittest.main()
