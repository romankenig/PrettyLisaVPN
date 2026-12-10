"""Standalone Docker acceptance of the private read-only HA dashboard endpoint."""

import base64
import json
import runpy
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from uuid import uuid4

IMAGE = (
    "caddy:2.10.2-alpine@sha256:4c6e91c6ed0e2fa03efd5b44747b625fec79bc9cd06ac5235a779726618e530d"
)
ROOT = Path(__file__).parent


def docker(*args: str, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["docker", *args], check=check, capture_output=True, text=True, timeout=90
    )


class DashboardRouteTests(unittest.TestCase):
    def test_campaign_proxy_is_private_and_uses_a_scoped_credential(self) -> None:
        import hashlib
        import hmac

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "site").mkdir()
            (root / "site/index.html").write_text("PrettyLisaVPN dashboard fixture")
            password = "isolated-campaign-fixture-password"
            digest = docker("run", "--rm", "--network=none", IMAGE, "caddy", "hash-password", "--plaintext", password).stdout.strip()
            admin = "a" * 48
            expected = hmac.new(admin.encode(), b"PrettyLisaVPN/message-campaigns/v1", hashlib.sha256).hexdigest()
            render = runpy.run_path(str(ROOT / "install.py"))["render"]
            route = render((ROOT / "dashboard.caddy.template").read_text(), "admin", digest, "m" * 48, admin)
            self.assertNotIn(admin, route)
            # An isolated in-process Caddy upstream verifies the substituted credential.
            route = route.replace("backend:8000", "127.0.0.1:8081")
            upstream = ':8081 {\n @scoped header Authorization "Bearer ' + expected + '"\n handle @scoped {\n respond "scoped {http.request.method} {http.request.uri}"\n }\n respond "forbidden" 403\n}\n'
            (root / "Caddyfile").write_text(":8080 {\n" + route + "\n}\n" + upstream)
            name = "prettylisavpn-campaign-route-" + uuid4().hex[:12]
            docker("run", "-d", "--name", name, "--network=none", "-v", f"{root}:/etc/caddy/dashboard:ro", IMAGE, "caddy", "run", "--config", "/etc/caddy/dashboard/Caddyfile", "--adapter", "caddyfile")
            try:
                def request(path, authenticated=True, post=False):
                    args = ["exec", name, "wget", "-S", "-O", "-"]
                    if authenticated:
                        args += ["--header", "Authorization: Basic " + base64.b64encode(("admin:" + password).encode()).decode()]
                    if post:
                        args += ["--post-data", "{}", "--header", "Content-Type: application/json", "--header", "X-PrettyLisaVPN-Action: campaigns"]
                    return docker(*args, "http://127.0.0.1:8080" + path, check=False)

                endpoint = "/dashboard/api/message-campaigns"
                for _ in range(40):
                    if "401 Unauthorized" in request(endpoint, False).stderr:
                        break
                    time.sleep(0.1)
                self.assertIn("401 Unauthorized", request(endpoint, False, True).stderr)
                self.assertEqual(request(endpoint).stdout, "scoped GET /admin/message-campaigns")
                self.assertEqual(request(endpoint, post=True).stdout, "scoped POST /admin/message-campaigns")
                identity = str(uuid4())
                self.assertEqual(request(endpoint + "/" + identity + "/publish", post=True).stdout, "scoped POST /admin/message-campaigns/" + identity + "/publish")
                for page in ["/dashboard/messages", "/dashboard/messages/"]:
                    self.assertIn("401 Unauthorized", request(page, False).stderr)
                    self.assertEqual(request(page).stdout, "PrettyLisaVPN dashboard fixture")
                self.assertIn("404 Not Found", request(endpoint + "/nodes", post=True).stderr)
            finally:
                docker("rm", "-f", name, check=False)

    def test_production_private_origins_accept_original_public_host_headers(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            templates = ROOT.parents[1] / "infra/ha/templates"
            config = (
                (templates / "production-api.Caddyfile.j2")
                .read_text()
                .replace("{{ ha_ip }}", "127.0.0.1")
            )
            config = config.replace("/etc/caddy/observations.caddy", "/fixture/observations.caddy")
            config = config.replace("/srv/website", "/fixture/website")
            config += '\nhttp://:18000 {\nbind 127.0.0.1\nrespond "api-fixture" 200\n}\n'
            config += '\nhttp://:18091 {\nbind 127.0.0.1\nrespond "ready" 200\n}\n'
            (root / "Caddyfile").write_text(config)
            observations = (templates / "http-observations.caddy.j2").read_text()
            observations = observations.replace("{{ ha_node_id }}", "timeweb").replace(
                "{{ ha_http_log_directory | default('/var/log/prettylisavpn-ha') }}",
                "/var/log/prettylisavpn-ha/production",
            )
            (root / "observations.caddy").write_text(observations)
            (root / "website").mkdir()
            (root / "website/index.html").write_text("PrettyLisaVPN website fixture")
            name = "prettylisavpn-ha-origins-test-" + uuid4().hex[:12]
            docker(
                "run",
                "-d",
                "--name",
                name,
                "--network=none",
                "-v",
                f"{root}:/fixture:ro",
                IMAGE,
                "caddy",
                "run",
                "--config",
                "/fixture/Caddyfile",
                "--adapter",
                "caddyfile",
            )
            try:
                for port, host, path, body in [
                    (18092, "api.prettylisavpn.com", "/ready", "api-fixture"),
                    (18092, "10.77.29.1:18092", "/_ha/ready", "ready"),
                    (18093, "prettylisavpn.com", "/", "PrettyLisaVPN website fixture"),
                    (18093, "10.77.29.1:18093", "/", "PrettyLisaVPN website fixture"),
                ]:
                    with self.subTest(port=port, host=host, path=path):
                        for _ in range(40):
                            response = docker(
                                "exec",
                                name,
                                "wget",
                                "-q",
                                "-O",
                                "-",
                                "--header",
                                "Host: " + host,
                                f"http://127.0.0.1:{port}{path}",
                                check=False,
                            )
                            if response.returncode == 0:
                                break
                            time.sleep(0.1)
                        self.assertEqual(response.returncode, 0)
                        self.assertEqual(response.stdout, body)
            finally:
                docker("rm", "-f", name, check=False)

    def test_origin_observations_remove_request_and_response_private_data(self) -> None:
        for log_directory in (
            "/var/log/prettylisavpn-ha",
            "/var/log/prettylisavpn-ha/production",
        ):
            with self.subTest(log_directory=log_directory):
                self.check_origin_privacy(log_directory)

    def check_origin_privacy(self, log_directory: str) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            template = ROOT.parents[1] / "infra/ha/templates/http-observations.caddy.j2"
            snippet = template.read_text().replace("{{ ha_node_id }}", "timeweb")
            snippet = snippet.replace(
                "{{ ha_http_log_directory | default('/var/log/prettylisavpn-ha') }}",
                log_directory,
            )
            self.assertNotIn("{{", snippet, "Fixture must render every template parameter")
            (root / "Caddyfile").write_text(
                snippet + "\n:8080 {\nimport ha_http_observations api\n"
                'header Set-Cookie "response-secret-fixture"\nrespond "ok" 200\n}\n'
            )
            name = "prettylisavpn-ha-log-test-" + uuid4().hex[:12]
            docker(
                "run",
                "-d",
                "--name",
                name,
                "--network=none",
                "-v",
                f"{root}:/fixture:ro",
                IMAGE,
                "caddy",
                "run",
                "--config",
                "/fixture/Caddyfile",
                "--adapter",
                "caddyfile",
            )
            try:
                for _ in range(40):
                    response = docker(
                        "exec",
                        name,
                        "wget",
                        "-q",
                        "-O",
                        "-",
                        "--header",
                        "Authorization: Bearer header-secret-fixture",
                        "http://127.0.0.1:8080/private-path-fixture?otp=query-secret-fixture",
                        check=False,
                    )
                    if response.returncode == 0:
                        break
                    time.sleep(0.1)
                self.assertEqual(response.returncode, 0)
                logged = docker("exec", name, "cat", log_directory + "/http-api.jsonl").stdout
                rows = [json.loads(line) for line in logged.splitlines()]
                self.assertTrue(rows)
                for row in rows:
                    self.assertEqual(
                        (row["ha_node"], row["ha_service"], row["ha_source"]),
                        ("timeweb", "api", "requests"),
                    )
                    self.assertEqual(row["status"], 200)
                    self.assertNotIn("request", row)
                    self.assertNotIn("resp_headers", row)
                for marker in [
                    "header-secret-fixture",
                    "response-secret-fixture",
                    "query-secret-fixture",
                    "private-path-fixture",
                    "127.0.0.1",
                ]:
                    self.assertNotIn(marker, logged)
            finally:
                docker("rm", "-f", name, check=False)

    def test_authentication_json_read_only_route_and_direct_page(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "site").mkdir()
            (root / "site/index.html").write_text("PrettyLisaVPN dashboard fixture")
            (root / "ha-monitoring").mkdir()
            payload = json.dumps({"schema_version": 1, "nodes": [], "fixture": True})
            (root / "ha-monitoring/availability.json").write_text(payload)
            password = "isolated-ci-fixture-password"
            digest = docker(
                "run",
                "--rm",
                "--network=none",
                IMAGE,
                "caddy",
                "hash-password",
                "--plaintext",
                password,
            ).stdout.strip()
            render = runpy.run_path(str(ROOT / "install.py"))["render"]
            route = render(
                (ROOT / "dashboard.caddy.template").read_text(), "admin", digest, "m" * 48
            )
            (root / "Caddyfile").write_text(":8080 {\n" + route + "\n}")
            name = "prettylisavpn-ha-dashboard-test-" + uuid4().hex[:12]
            docker(
                "run",
                "-d",
                "--name",
                name,
                "--network=none",
                "-v",
                f"{root}:/etc/caddy/dashboard:ro",
                IMAGE,
                "caddy",
                "run",
                "--config",
                "/etc/caddy/dashboard/Caddyfile",
                "--adapter",
                "caddyfile",
            )
            try:

                def request(
                    path: str, credentials: str | None = None, post: bool = False
                ) -> subprocess.CompletedProcess[str]:
                    args = ["exec", name, "wget", "-S", "-O", "-"]
                    if credentials:
                        args += [
                            "--header",
                            "Authorization: Basic "
                            + base64.b64encode(credentials.encode()).decode(),
                        ]
                    if post:
                        args += ["--post-data", ""]
                    return docker(*args, "http://127.0.0.1:8080" + path, check=False)

                endpoint = "/dashboard/api/backend-availability"
                for _ in range(40):
                    if "401 Unauthorized" in request(endpoint).stderr:
                        break
                    time.sleep(0.1)
                for path in [
                    endpoint,
                    "/dashboard/backend-availability",
                    "/dashboard/backend-availability/",
                ]:
                    self.assertIn("401 Unauthorized", request(path).stderr)
                    self.assertIn("401 Unauthorized", request(path, "admin:wrong").stderr)
                authorized = request(endpoint, "admin:" + password)
                self.assertEqual(authorized.returncode, 0)
                self.assertEqual(authorized.stdout, payload)
                self.assertIn("private, no-store", authorized.stderr)
                self.assertIn("application/json", authorized.stderr)
                self.assertNotEqual(request(endpoint, "admin:" + password, post=True).returncode, 0)
                self.assertNotEqual(
                    request(
                        "/dashboard/ha-monitoring/availability.json", "admin:" + password
                    ).returncode,
                    0,
                )
                for path in ["/dashboard/backend-availability", "/dashboard/backend-availability/"]:
                    self.assertEqual(
                        request(path, "admin:" + password).stdout, "PrettyLisaVPN dashboard fixture"
                    )
                (root / "ha-monitoring/availability.json").unlink()
                self.assertIn("404 Not Found", request(endpoint, "admin:" + password).stderr)
            finally:
                docker("rm", "-f", name, check=False)


if __name__ == "__main__":
    unittest.main()
