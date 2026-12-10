import copy
import unittest

from direct_entries import prepare, validate


class DirectEntryTests(unittest.TestCase):
    def fixture(self):
        return {
            "apps": {
                "http": {
                    "servers": {
                        "accepted": {
                            "listen": [":443"],
                            "routes": [
                                {
                                    "match": [{"host": ["api.prettylisavpn.com"]}],
                                    "handle": [
                                        {
                                            "handler": "authentication",
                                            "providers": {
                                                "http_basic": {
                                                    "accounts": [
                                                        {
                                                            "username": "fixture",
                                                            "password": "fixture-hash",
                                                        }
                                                    ]
                                                }
                                            },
                                        },
                                        {
                                            "handler": "reverse_proxy",
                                            "upstreams": [
                                                {"dial": "10.77.29.1:18092"},
                                                {"dial": "10.77.29.2:18092"},
                                            ],
                                        },
                                    ],
                                },
                                {
                                    "match": [{"path": ["/api/payments/platega/callback"]}],
                                    "handle": [
                                        {
                                            "handler": "reverse_proxy",
                                            "upstreams": [{"dial": "backend:8000"}],
                                        }
                                    ],
                                },
                                {
                                    "match": [{"path": ["/dashboard/*"]}],
                                    "handle": [
                                        {"handler": "file_server", "root": "/srv/dashboard/current"}
                                    ],
                                },
                            ],
                        }
                    }
                }
            }
        }

    def test_paired_entries_preserve_auth_callback_and_static_routes(self):
        source = self.fixture()
        unchanged = copy.deepcopy(source)
        for node, host in [
            ("timeweb", "api-a.prettylisavpn.com"),
            ("netcup", "api-b.prettylisavpn.com"),
        ]:
            result = prepare(source, node)
            server = result["apps"]["http"]["servers"]["accepted"]
            self.assertIn(host, server["routes"][0]["match"][0]["host"])
            self.assertEqual(
                server["routes"][0]["handle"][0],
                source["apps"]["http"]["servers"]["accepted"]["routes"][0]["handle"][0],
            )
            self.assertEqual(
                server["routes"][1]["match"][0]["path"], ["/api/payments/platega/callback"]
            )
            self.assertEqual(
                server["routes"][2], source["apps"]["http"]["servers"]["accepted"]["routes"][2]
            )
            validate(result)
        self.assertEqual(source, unchanged)

    def test_unrecognized_dependency_and_retry_are_rejected(self):
        for dial in ["10.77.29.3:9999", "130.0.234.51:443", "api-b.prettylisavpn.com:443"]:
            with self.assertRaises(ValueError):
                validate({"handler": "reverse_proxy", "upstreams": [{"dial": dial}]})
        with self.assertRaises(ValueError):
            validate({"handler": "reverse_proxy", "load_balancing": {"try_duration": 100}})
