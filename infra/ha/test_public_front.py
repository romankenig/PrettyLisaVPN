import copy
import unittest
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, StrictUndefined
from public_front import private_ingress, share_health_handlers

ROOT = Path(__file__).resolve().parent


class PublicFrontTests(unittest.TestCase):
    def test_identical_health_checks_are_shared_without_changing_auth_or_policy(self):
        proxy = {
            "handler": "reverse_proxy",
            "upstreams": [{"dial": "10.77.29.1:18092"}, {"dial": "10.77.29.2:18092"}],
            "health_checks": {"active": {"uri": "/_ha/ready", "fails": 2, "passes": 2}},
            "load_balancing": {"try_duration": 0},
        }
        auth = {"handler": "authentication", "providers": {"http_basic": {}}}
        server = {
            "routes": [{"handle": [copy.deepcopy(auth), copy.deepcopy(proxy)]} for _ in range(13)]
        }
        share_health_handlers(server)
        self.assertEqual(len(server["named_routes"]), 1)
        name, route = next(iter(server["named_routes"].items()))
        self.assertEqual(route, {"handle": [proxy]})
        for row in server["routes"]:
            self.assertEqual(row["handle"], [auth, {"handler": "invoke", "name": name}])
        before = copy.deepcopy(server)
        share_health_handlers(server)
        self.assertEqual(server, before)

    def test_download_alias_reenters_local_route_without_public_dns(self):
        proxy = {
            "handler": "reverse_proxy",
            "upstreams": [{"dial": "api.prettylisavpn.com:443"}],
            "rewrite": {"uri": "/dashboard/downloads/index.json"},
            "headers": {"request": {"set": {"Host": ["api.prettylisavpn.com"]}}},
            "transport": {"protocol": "http", "tls": {}},
        }
        source = {
            "apps": {
                "http": {
                    "servers": {
                        "public": {
                            "listen": [":443"],
                            "routes": [{"handle": [proxy]}],
                        }
                    }
                }
            }
        }
        result = private_ingress(source)
        for server in result["apps"]["http"]["servers"].values():
            actual = server["routes"][-1]["handle"][0]
            self.assertEqual(actual["upstreams"], [{"dial": "10.77.29.3:18095"}])
            self.assertNotIn("tls", actual["transport"])
            self.assertEqual(actual["rewrite"], proxy["rewrite"])
            self.assertEqual(actual["headers"], proxy["headers"])

    def test_preserves_auth_routes_and_old_tls_while_binding_only_wireguard(self):
        source = {
            "apps": {
                "http": {
                    "servers": {
                        "public": {
                            "listen": [":443"],
                            "routes": [{"handle": [{"handler": "authentication"}]}],
                            "tls_connection_policies": [{}],
                        }
                    }
                }
            }
        }
        before = copy.deepcopy(source)
        result = private_ingress(source)
        self.assertEqual(source, before)
        servers = result["apps"]["http"]["servers"]
        self.assertEqual(servers["public"], before["apps"]["http"]["servers"]["public"])
        private = servers["private_front"]
        self.assertEqual(private["routes"][1:], servers["public"]["routes"])
        health = private["routes"][0]
        self.assertEqual(health["match"], [{"path": ["/_ha/front-ready"]}])
        self.assertEqual(health["handle"][0]["handler"], "static_response")
        self.assertEqual(health["handle"][0]["status_code"], 200)
        self.assertEqual(private["listen"], ["10.77.29.3:18095"])
        self.assertNotIn("tls_connection_policies", private)
        self.assertEqual(private["trusted_proxies"]["ranges"], ["10.77.29.1/32", "10.77.29.2/32"])

    def test_front_uses_both_encrypted_paths_without_retrying_writes(self):
        env = Environment(loader=FileSystemLoader(ROOT / "templates"), undefined=StrictUndefined)
        front = env.get_template("public-front.Caddyfile.j2").render(
            http_port=18085, https_port=18445
        )
        self.assertIn("127.0.0.1:21443 127.0.0.1:22443", front)
        self.assertEqual(front.count("lb_try_duration 0"), 2)
        self.assertNotIn("trusted_proxies", front)
        self.assertNotIn("tls_insecure_skip_verify", front)
        self.assertNotIn("95.140.152.42", front)
        self.assertIn("/.well-known/acme-challenge/*", front)
        self.assertIn("tls_server_name api.test.prettylisavpn.com", front)
        tunnel = env.get_template("public-front-tunnel.service.j2").render(
            data_node="netcup", public_ip="62.83.149.83", relay_port=22443
        )
        self.assertIn("StrictHostKeyChecking=yes", tunnel)
        self.assertIn("127.0.0.1:22443:10.77.29.3:18095", tunnel)
        self.assertIn(
            "PermitOpen 10.77.29.3:18095", (ROOT / "templates/public-front.sshd.j2").read_text()
        )
