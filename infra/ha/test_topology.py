import unittest

from topology import attach, fresh, inventory, observation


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


if __name__ == "__main__":
    unittest.main()
