"""Opt-in checks of the built runtime and standalone deployment configuration."""

import base64
import json
import os
import runpy
import subprocess
import time
from pathlib import Path
from uuid import uuid4

import pytest

pytestmark = [
    pytest.mark.docker,
    pytest.mark.skipif(os.getenv("RUN_DOCKER_TESTS") != "1", reason="Set RUN_DOCKER_TESTS=1"),
]
ROOT = Path(__file__).resolve().parents[2]
IMAGE = os.getenv("DOCKER_TEST_IMAGE", "prettylisavpn-backend:test")


def docker(*args, env=None, check=True):
    return subprocess.run(
        ["docker", *args], capture_output=True, text=True, check=check, env=env, timeout=60
    )


def test_dashboard_assets_and_metrics_require_password(tmp_path):
    image = (
        "caddy:2.10.2-alpine@sha256:"
        "4c6e91c6ed0e2fa03efd5b44747b625fec79bc9cd06ac5235a779726618e530d"
    )
    source = ROOT / "sites/fleet-dashboard"
    render = runpy.run_path(str(source / "install.py"))["render"]
    password = "dashboard-test-only-password"
    digest = docker(
        "run", "--rm", image, "caddy", "hash-password", "--plaintext", password
    ).stdout.strip()
    token = "dashboard-monitor-test-only-token-32-characters"
    route = render((source / "dashboard.caddy.template").read_text(), "admin", digest, token)
    route = route.replace("backend:8000", "127.0.0.1:8000")
    for port, host in (
        (8081, "api.prettylisavpn.com"),
        (8082, "api.test.prettylisavpn.com"),
    ):
        route = route.replace(f"https://{host}", f"http://127.0.0.1:{port}")
    (tmp_path / "site").mkdir()
    (tmp_path / "site/index.html").write_text("PrettyLisaVPN private dashboard")
    downloads = tmp_path / "downloads"
    snapshot = downloads / "snapshots" / "first"
    snapshot.mkdir(parents=True)
    (snapshot / "index.json").write_text('{"schema":1,"clients":{}}')
    (snapshot / "android.apk").write_text("test-only-apk")
    (snapshot / "windows.exe").write_text("test-only-exe")
    new_downloads = (
        "android-tv.apk",
        "android-tv-arm32.apk",
        "android-tv-x86.apk",
        "android-tv-x64.apk",
        "android-tv-sources.tar.gz",
        "chrome-extension.zip",
        "ios-unsigned.zip",
        "ios-simulator.zip",
        "macos-unsigned.zip",
        "ios-sources.tar.gz",
        "macos-sources.tar.gz",
    )
    for file in new_downloads:
        (snapshot / file).write_text("test-only-archive")
    (downloads / "current").symlink_to("snapshots/first")
    (tmp_path / "Caddyfile").write_text(
        ":8080 {\n" + route + "\nhandle {\nrespond 404\n}\n}\n:8000 {\n"
        "@authorized {\npath /admin/monitoring/availability\nquery days=7\n"
        f'header Authorization "Bearer {token}"\n}}\n'
        'respond @authorized "monitoring-authorized" 200\n'
        "@analytics {\npath /admin/monitoring/product-analytics\n"
        f'header Authorization "Bearer {token}"\n}}\n'
        'respond @analytics "analytics-authorized" 200\n'
        "@speed {\npath /admin/monitoring/active-user-speed\n"
        f'header Authorization "Bearer {token}"\n}}\n'
        'respond @speed "{http.request.uri}" 200\nrespond 403\n}\n'
    )
    authorization = base64.b64encode(f"admin:{password}".encode()).decode()
    with (tmp_path / "Caddyfile").open("a") as config:
        for channel, port in (("production", 8081), ("testing", 8082)):
            config.write(
                f":{port} {{\n@authorized {{\n"
                f'header Authorization "Basic {authorization}"\n'
                "path /dashboard/downloads/index.json /dashboard/downloads/android.apk\n}\n"
                'handle @authorized {\nheader Cache-Control "private, no-store"\n'
                f'respond "{channel}:{{http.request.uri}}" 200\n}}\nrespond 401\n}}\n'
            )
    name = "prettylisa-dashboard-test-" + uuid4().hex[:10]
    docker(
        "run",
        "-d",
        "--name",
        name,
        "--network=none",
        "-v",
        f"{tmp_path}:/etc/caddy/dashboard:ro",
        image,
        "caddy",
        "run",
        "--config",
        "/etc/caddy/dashboard/Caddyfile",
        "--adapter",
        "caddyfile",
    )
    try:

        def request(path, credential=None, post=False):
            args = ["exec", name, "wget", "-S", "-O", "-"]
            if post:
                args += ["--post-data", ""]
            if credential:
                args += [
                    "--header",
                    "Authorization: Basic " + base64.b64encode(credential.encode()).decode(),
                ]
            return docker(*args, "http://127.0.0.1:8080" + path, check=False)

        for _ in range(30):
            if "401 Unauthorized" in request("/dashboard/").stderr:
                break
            time.sleep(0.2)
        for path in (
            "/dashboard/",
            "/dashboard/api/availability",
            "/dashboard/api/active-user-speed",
            "/dashboard/product-analytics",
            "/dashboard/api/product-analytics",
            "/dashboard/downloads/index.json",
            "/dashboard/downloads/android.apk",
            "/dashboard/downloads/windows.exe",
            "/dashboard/downloads/production/index.json",
            "/dashboard/downloads/testing/android.apk",
            *("/dashboard/downloads/" + file for file in new_downloads),
        ):
            assert "401 Unauthorized" in request(path).stderr
            assert "401 Unauthorized" in request(path, "admin:wrong").stderr
        page = request("/dashboard/", "admin:" + password)
        assert page.returncode == 0 and "PrettyLisaVPN private dashboard" in page.stdout
        metrics = request("/dashboard/api/availability?days=1", "admin:" + password)
        assert metrics.returncode == 0 and metrics.stdout == "monitoring-authorized"
        assert "private, no-store" in metrics.stderr
        speed_path = "/dashboard/api/active-user-speed?period=7d&node_ids=one&node_ids=two"
        speed = request(speed_path, "admin:" + password)
        assert speed.returncode == 0
        assert speed.stdout == speed_path.replace("/dashboard/api/", "/admin/monitoring/")
        assert "private, no-store" in speed.stderr
        assert token not in speed.stdout + speed.stderr
        assert request(speed_path, "admin:" + password, post=True).returncode != 0
        for path in ("/dashboard/product-analytics", "/dashboard/product-analytics/"):
            analytics = request(path, "admin:" + password)
            assert analytics.returncode == 0 and analytics.stdout == page.stdout
        analytics = request("/dashboard/api/product-analytics", "admin:" + password)
        assert analytics.returncode == 0 and analytics.stdout == "analytics-authorized"
        assert "private, no-store" in analytics.stderr
        assert token not in analytics.stdout + analytics.stderr
        for file, expected in (
            ("android.apk", "test-only-apk"),
            ("windows.exe", "test-only-exe"),
            *((file, "test-only-archive") for file in new_downloads),
        ):
            binary = request("/dashboard/downloads/" + file, "admin:" + password)
            assert binary.returncode == 0 and binary.stdout == expected
            assert "Content-Disposition: attachment" in binary.stderr
            assert "private, no-store" in binary.stderr
        catalog = request("/dashboard/downloads/index.json", "admin:" + password)
        assert catalog.returncode == 0 and json.loads(catalog.stdout)["schema"] == 1
        for channel in ("production", "testing"):
            for filename in ("index.json", "android.apk"):
                response = request(
                    f"/dashboard/downloads/{channel}/{filename}", "admin:" + password
                )
                assert response.returncode == 0
                assert response.stdout == f"{channel}:/dashboard/downloads/{filename}"
                assert "private, no-store" in response.stderr
        missing = request("/dashboard/downloads/missing.apk", "admin:" + password)
        assert "404 Not Found" in missing.stderr
        assert request("/dashboard/downloads/", "admin:" + password).returncode != 0
        assert token not in page.stdout + page.stderr + metrics.stdout + metrics.stderr
        assert request("/dashboard/monitoring.caddy", "admin:" + password).returncode != 0
        assert request("/dashboard/../monitoring.caddy", "admin:" + password).returncode != 0
    finally:
        docker("rm", "-f", name, check=False)


def test_runtime_image_configuration():
    config = json.loads(docker("image", "inspect", IMAGE).stdout)[0]["Config"]
    assert config["User"] == "10001:10001"
    assert set(config["ExposedPorts"]) == {"8000/tcp"}
    assert config["StopSignal"] == "SIGTERM"
    assert config["Healthcheck"]["Test"][0] == "CMD"
    assert "/health" in config["Healthcheck"]["Test"][-1]
    assert not any(
        key.startswith(("POSTGRES_URL=", "VALKEY_URL=", "EMAIL_SMTP_PASSWORD="))
        for key in config["Env"]
    )
    code = (
        "import importlib.util, os, pathlib, sys; "
        "assert sys.version_info[:2] == (3, 13); assert os.getuid() == 10001; "
        "assert importlib.util.find_spec('alembic') is not None; "
        "assert importlib.util.find_spec('httpx') is not None; "
        "assert all(importlib.util.find_spec(m) is None for m in ('pytest', 'uv', 'mypy')); "
        "assert pathlib.Path('/app/alembic.ini').is_file(); "
        "assert pathlib.Path('/app/migrations/env.py').is_file(); "
        "assert not any(p.name.startswith('.env') or p.suffix in ('.pem', '.key') "
        "for p in pathlib.Path('/app').rglob('*') if not p.is_relative_to('/app/.venv'))"
    )
    docker("run", "--rm", IMAGE, "python", "-c", code)


def test_liveness_without_dependencies_and_graceful_shutdown():
    name = f"prettylisa-smoke-{uuid4().hex[:12]}"
    docker(
        "run",
        "-d",
        "--name",
        name,
        "--read-only",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges:true",
        "--tmpfs",
        "/tmp:rw,noexec,nosuid,size=16m",
        "--health-interval=1s",
        "--health-start-period=1s",
        "--network=none",
        IMAGE,
    )
    try:
        for _ in range(30):
            state = json.loads(docker("inspect", name).stdout)[0]["State"]
            if state["Health"]["Status"] == "healthy":
                break
            time.sleep(0.25)
        else:
            pytest.fail("Container liveness did not become healthy without dependencies")
        # The image's healthcheck must stay healthy when readiness returns 503.
        code = (
            "import urllib.error, urllib.request; "
            "\ntry: urllib.request.urlopen('http://127.0.0.1:8000/ready', timeout=5)"
            "\nexcept urllib.error.HTTPError as exc: assert exc.code == 503"
            "\nelse: raise AssertionError('Expected 503 without dependencies')"
        )
        docker("exec", name, "python", "-c", code)
        docker("stop", "--time", "30", name)
        state = json.loads(docker("inspect", name).stdout)[0]["State"]
        assert state["ExitCode"] == 0
        logs = docker("logs", name)
        assert "application_stopped" in logs.stdout + logs.stderr
    finally:
        docker("rm", "-f", name, check=False)


def production_env():
    return {
        **os.environ,
        "BACKEND_IMAGE": IMAGE,
        "APPLICATION_VERSION": "0.1.0",
        "POSTGRES_URL": "postgresql+asyncpg://example:example@external-postgres/example",
        "VALKEY_URL": "redis://external-valkey/0",
        "OTP_HMAC_SECRET": "docker-test-otp-hmac-secret-at-least-32-characters",
    }


def deployment_env():
    return {
        **production_env(),
        "API_DOMAIN": "api.example.invalid",
        "ACME_EMAIL": "ops@example.invalid",
        "HTTP_PORT": "18080",
        "HTTPS_PORT": "18443",
    }


def test_production_compose_has_only_backend():
    result = docker(
        "compose",
        "-f",
        str(ROOT / "infra/docker/compose.production.yaml"),
        "config",
        "--format",
        "json",
        env=production_env(),
    )
    config = json.loads(result.stdout)
    assert set(config["services"]) == {"backend"}
    backend = config["services"]["backend"]
    assert "build" not in backend
    assert "depends_on" not in backend
    assert backend["read_only"]
    assert backend["environment"]["ENVIRONMENT"] == "production"
    assert backend["environment"]["POSTGRES_URL"] == production_env()["POSTGRES_URL"]
    assert backend["environment"]["VALKEY_URL"] == production_env()["VALKEY_URL"]
    assert backend["environment"]["OTP_HMAC_SECRET"] == production_env()["OTP_HMAC_SECRET"]
    assert len(backend["ports"]) == 1
    assert backend["ports"][0]["target"] == 8000


@pytest.mark.parametrize("missing", ["POSTGRES_URL", "VALKEY_URL", "OTP_HMAC_SECRET"])
def test_production_compose_rejects_missing_dependency_urls(missing):
    env = production_env()
    env[missing] = ""
    result = docker(
        "compose",
        "-f",
        str(ROOT / "infra/docker/compose.production.yaml"),
        "config",
        "--quiet",
        env=env,
        check=False,
    )
    assert result.returncode != 0
    assert missing in result.stderr


def test_vps_compose_exposes_only_caddy_and_uses_external_dependencies():
    result = docker(
        "compose",
        "--project-name",
        "prettylisavpn-test",
        "--env-file",
        str(ROOT / "infra/deployment/.env.example"),
        "-f",
        str(ROOT / "infra/deployment/compose.yaml"),
        "config",
        "--format",
        "json",
        env=deployment_env(),
    )
    config = json.loads(result.stdout)
    assert set(config["services"]) == {"backend", "caddy", "product-analytics"}

    backend = config["services"]["backend"]
    assert "ports" not in backend
    assert backend["expose"] == ["8000"]
    assert backend["restart"] == "unless-stopped"
    assert backend["read_only"]
    assert backend["environment"]["POSTGRES_URL"] == deployment_env()["POSTGRES_URL"]
    assert backend["environment"]["VALKEY_URL"] == deployment_env()["VALKEY_URL"]
    assert backend["environment"]["OTP_HMAC_SECRET"] == deployment_env()["OTP_HMAC_SECRET"]
    assert "volumes" not in backend

    analytics = config["services"]["product-analytics"]
    assert analytics["image"] == backend["image"]
    assert analytics["command"] == ["python", "-m", "prettylisavpn.product_analytics.worker"]
    assert analytics["read_only"] and analytics["cap_drop"] == ["ALL"]
    assert analytics["restart"] == "unless-stopped"
    assert analytics["environment"]["POSTGRES_URL"] == backend["environment"]["POSTGRES_URL"]
    assert "ports" not in analytics and "volumes" not in analytics

    caddy = config["services"]["caddy"]
    assert caddy["restart"] == "unless-stopped"
    assert {port["target"] for port in caddy["ports"]} == {80, 443}
    volume_targets = {volume["target"] for volume in caddy["volumes"]}
    assert {"/config", "/data", "/etc/caddy/Caddyfile"} <= volume_targets


@pytest.mark.parametrize("public_domain", [None, "test.prettylisavpn.com"])
def test_caddyfile_is_valid(public_domain):
    domain_args = ["--env", f"PUBLIC_WEBSITE_DOMAIN={public_domain}"] if public_domain else []
    docker(
        "run",
        "--rm",
        "--env",
        "API_DOMAIN=api.example.invalid",
        "--env",
        "ACME_EMAIL=ops@example.invalid",
        *domain_args,
        "--volume",
        f"{ROOT / 'infra/deployment/Caddyfile'}:/etc/caddy/Caddyfile:ro",
        "caddy:2.10.2-alpine@sha256:4c6e91c6ed0e2fa03efd5b44747b625fec79bc9cd06ac5235a779726618e530d",
        "caddy",
        "validate",
        "--config",
        "/etc/caddy/Caddyfile",
    )


def test_test_data_services_are_private_and_separate():
    result = docker(
        "compose",
        "-f",
        str(ROOT / "infra/testing/compose.yaml"),
        "config",
        "--format",
        "json",
        env={
            **os.environ,
            "TEST_POSTGRES_IMAGE": "postgres:17-alpine",
            "TEST_VALKEY_IMAGE": "valkey/valkey:8-alpine",
            "TEST_POSTGRES_PASSWORD": "test-only-compose-validation",
        },
    )
    config = json.loads(result.stdout)
    assert config["name"] == "prettylisavpn-test-data"
    assert set(config["services"]) == {"test-postgres", "test-valkey"}
    for service in config["services"].values():
        assert not service.get("ports")
    assert config["networks"]["application"]["external"] is True


def test_public_host_rejects_removed_provider_and_private_paths(tmp_path):
    source = (ROOT / "infra/deployment/Caddyfile").read_text()
    public = source.split("{$PUBLIC_WEBSITE_DOMAIN:prettylisavpn.com} {", 1)[1].split(
        "{$API_DOMAIN}", 1
    )[0]
    (tmp_path / "Caddyfile").write_text(":8080 {" + public)
    name = "prettylisa-public-host-test-" + uuid4().hex[:10]
    docker(
        "run",
        "-d",
        "--name",
        name,
        "--network=none",
        "-v",
        f"{tmp_path}:/etc/caddy/public-test:ro",
        "caddy:2.10.2-alpine@sha256:"
        "4c6e91c6ed0e2fa03efd5b44747b625fec79bc9cd06ac5235a779726618e530d",
        "caddy",
        "run",
        "--config",
        "/etc/caddy/public-test/Caddyfile",
        "--adapter",
        "caddyfile",
    )
    try:

        def request(path, *extra):
            return docker(
                "exec",
                name,
                "wget",
                "-S",
                "-O",
                "-",
                *extra,
                "http://127.0.0.1:8080" + path,
                check=False,
            )

        for _ in range(30):
            response = request("/1plat.txt")
            if "404 Not Found" in response.stderr:
                break
            time.sleep(0.2)
        assert "404 Not Found" in response.stderr
        for path in (
            "/",
            "/private.txt",
            "/Caddyfile",
            "/1plat.txt",
            "/1plat.txt/",
            "/dashboard/",
            "/api/payments/1plat/callback",
        ):
            assert "404 Not Found" in request(path).stderr
            assert "404 Not Found" in request(path, "--post-data=x").stderr
    finally:
        docker("rm", "--force", name, check=False)


def test_fleet_profile_mounts_credentials_only_in_worker(tmp_path):
    fleet_env = tmp_path / "fleet.env"
    fleet_env.write_text(
        "FLEET_ENABLED=true\n"
        "FLEET_ADMIN_TOKEN=administrator-test-token-32-characters\n"
        "FLEET_MONITOR_TOKEN=monitoring-test-token-distinct-32-characters\n"
    )
    result = docker(
        "compose",
        "--profile",
        "fleet",
        "-f",
        str(ROOT / "infra/deployment/compose.yaml"),
        "config",
        "--format",
        "json",
        env={**deployment_env(), "FLEET_ENV_FILE": str(fleet_env)},
    )
    services = json.loads(result.stdout)["services"]
    assert set(services) == {"backend", "caddy", "fleet-worker", "product-analytics"}
    assert "volumes" not in services["backend"]
    assert "volumes" not in services["product-analytics"]
    assert "FLEET_ADMIN_TOKEN" not in services["product-analytics"]["environment"]
    worker = services["fleet-worker"]
    assert worker["command"] == ["python", "-m", "prettylisavpn.fleet.worker"]
    assert worker["read_only"] and worker["cap_drop"] == ["ALL"]
    assert worker["volumes"][0]["target"] == "/run/fleet"
    assert worker["volumes"][0]["read_only"]
    assert "ports" not in worker
