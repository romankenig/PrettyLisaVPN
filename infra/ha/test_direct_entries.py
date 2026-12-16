import copy
import json
import unittest

from direct_entries import prepare, validate


class DirectEntryTests(unittest.TestCase):
    def test_dashboard_uses_atomic_publisher_pointer(self):
        source = self.fixture()
        routes = source["apps"]["http"]["servers"]["accepted"]["routes"]
        routes[2]["handle"][0]["root"] = "/etc/caddy/dashboard/site"
        result = prepare(source, "timeweb")
        for server in result["apps"]["http"]["servers"].values():
            self.assertEqual(
                server["routes"][2]["handle"][0]["root"],
                "/etc/caddy/dashboard/static/current",
            )

    def test_external_certificates_keep_admin_private_and_bind_redirect_to_public_ip(self):
        result = prepare(self.fixture(), "netcup", dns01_certificates=True)
        self.assertEqual(result["admin"], {"listen": "unix//run/caddy-admin.sock"})
        servers = result["apps"]["http"]["servers"]
        self.assertEqual(servers["public_redirect"]["listen"], ["62.83.149.83:80"])
        self.assertTrue(servers["accepted"]["automatic_https"]["disable_certificates"])
        self.assertEqual(servers["private_front"]["automatic_https"], {"disable": True})
        cert = result["apps"]["tls"]["certificates"]["load_files"][0]
        self.assertTrue(cert["certificate"].endswith("api-b.prettylisavpn.com.crt"))
        self.assertNotIn("automation", result["apps"]["tls"])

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
            self.assertEqual(
                server["listen"],
                [f"{ {'timeweb': '72.56.83.148', 'netcup': '62.83.149.83'}[node] }:443"],
            )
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
            self.assertIn('"timeout": 2500000000', json.dumps(server))
        self.assertEqual(source, unchanged)

    def test_unrecognized_dependency_and_retry_are_rejected(self):
        for dial in ["10.77.29.3:9999", "130.0.234.51:443", "api-b.prettylisavpn.com:443"]:
            with self.assertRaises(ValueError):
                validate({"handler": "reverse_proxy", "upstreams": [{"dial": dial}]})
        with self.assertRaises(ValueError):
            validate({"handler": "reverse_proxy", "load_balancing": {"try_duration": 100}})

    def test_www_uses_accepted_website_without_rewriting_callback(self):
        source = self.fixture()
        routes = source["apps"]["http"]["servers"]["accepted"]["routes"]
        routes.append(
            {
                "match": [{"host": ["prettylisavpn.com"]}],
                "handle": [{"handler": "subroute", "routes": [copy.deepcopy(routes[1])]}],
            }
        )
        result = prepare(source, "timeweb")["apps"]["http"]["servers"]["accepted"]
        self.assertEqual(
            result["routes"][-1]["match"][0]["host"], ["prettylisavpn.com", "www.prettylisavpn.com"]
        )
        callback = result["routes"][-1]["handle"][0]["routes"][0]
        self.assertEqual(callback["match"], routes[1]["match"])
        self.assertEqual(callback["handle"], result["routes"][1]["handle"])
        proxy = result["named_routes"][callback["handle"][0]["name"]]["handle"][0]
        self.assertEqual(proxy["handler"], "reverse_proxy")
        self.assertEqual(proxy["load_balancing"]["try_duration"], 0)
        self.assertNotIn("rewrite", proxy)
