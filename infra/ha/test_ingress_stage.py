import copy
import unittest

from ingress_stage import prepare


class IngressStageTests(unittest.TestCase):
    def test_only_public_website_moves_to_independent_private_origins(self):
        source = self.fixture()
        routes = source["apps"]["http"]["servers"]["srv0"]["routes"]
        for root in (
            "/srv/public-website/current",
            "/srv/client-downloads/current",
            "/etc/caddy/dashboard/site",
        ):
            routes.append(
                {"handle": [{"handler": "vars", "root": root}, {"handler": "file_server"}]}
            )
        result, count = prepare(source)
        changed = result["apps"]["http"]["servers"]["srv0"]["routes"]
        self.assertEqual(count, 1)
        self.assertEqual(changed[-2:], routes[-2:])
        proxy = changed[-3]["handle"][1]
        self.assertEqual(
            proxy["upstreams"], [{"dial": "10.77.29.1:18093"}, {"dial": "10.77.29.2:18093"}]
        )
        self.assertEqual(proxy["health_checks"]["active"]["uri"], "/")
        self.assertEqual(proxy["load_balancing"]["try_duration"], 0)

    def fixture(self):
        return {
            "apps": {
                "tls": {"automation": {"policies": [{"subjects": ["api.prettylisavpn.com"]}]}},
                "http": {
                    "servers": {
                        "srv0": {
                            "listen": [":443"],
                            "logs": {"default_logger_name": "access"},
                            "routes": [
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
                                    "handle": [
                                        {
                                            "handler": "reverse_proxy",
                                            "upstreams": [
                                                {"dial": "api.test.prettylisavpn.com:443"}
                                            ],
                                        }
                                    ]
                                },
                                {
                                    "handle": [
                                        {
                                            "handler": "authentication",
                                            "providers": {"http_basic": {}},
                                        }
                                    ]
                                },
                            ],
                        }
                    }
                },
            },
        }

    def test_preserves_tls_routes_and_auth_without_mutating_accepted_source(self):
        source = self.fixture()
        before = copy.deepcopy(source)
        result, count = prepare(source)
        self.assertEqual(source, before)
        self.assertEqual(count, 1)
        self.assertEqual(result["apps"]["tls"], source["apps"]["tls"])
        server = result["apps"]["http"]["servers"]["srv0"]
        self.assertNotIn("logs", server)
        self.assertEqual(
            server["routes"][2:], source["apps"]["http"]["servers"]["srv0"]["routes"][2:]
        )
        proxy = server["routes"][0]["handle"][0]
        self.assertEqual(proxy["load_balancing"]["try_duration"], 0)
        self.assertEqual(proxy["health_checks"]["active"]["uri"], "/_ha/ready")
        self.assertEqual(proxy["health_checks"]["active"]["timeout"], 2_500_000_000)
        self.assertEqual(
            proxy["upstreams"], [{"dial": "10.77.29.1:18092"}, {"dial": "10.77.29.2:18092"}]
        )

    def test_missing_tls_automation_is_not_silently_replaced_with_manual_certificates(self):
        value = self.fixture()
        del value["apps"]["tls"]
        with self.assertRaises(ValueError):
            prepare(value)

    def test_testing_downloads_use_two_private_relays_preserving_auth_and_rewrite(self):
        source = self.fixture()
        route = source["apps"]["http"]["servers"]["srv0"]["routes"][1]
        proxy = route["handle"][0]
        proxy["headers"] = {"request": {"set": {"Host": ["api.test.prettylisavpn.com"]}}}
        proxy["transport"] = {"protocol": "http", "tls": {}}
        route["handle"].insert(0, {"handler": "rewrite", "uri": "/dashboard/downloads{uri}"})
        before = copy.deepcopy(source)
        result, _ = prepare(source)
        actual = result["apps"]["http"]["servers"]["srv0"]["routes"][1]
        self.assertEqual(source, before)
        self.assertEqual(actual["handle"][0], route["handle"][0])
        relay = actual["handle"][1]
        self.assertEqual(relay["headers"], proxy["headers"])
        self.assertEqual(
            relay["upstreams"], [{"dial": "10.77.29.1:18094"}, {"dial": "10.77.29.2:18094"}]
        )
        self.assertNotIn("tls", relay["transport"])
        self.assertEqual(relay["health_checks"]["active"]["uri"], "/_ha/downloads/ready")
        self.assertEqual(relay["load_balancing"]["try_duration"], 0)


if __name__ == "__main__":
    unittest.main()
