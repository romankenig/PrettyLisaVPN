"""Persist owner-managed configuration paths and verify running container settings.

Never print Compose output, environment values or provider credentials.
"""

import argparse
import json
import os
import stat
import subprocess
import tempfile
from ipaddress import ip_address, ip_network
from pathlib import Path

ENV_FILES = ("FLEET", "DEMO", "CARDLINK", "PLATEGA")


def read_values(path: Path) -> dict[str, str]:
    values = {}
    for line in path.read_text().splitlines():
        key, separator, value = line.partition("=")
        if separator and not key.startswith("#"):
            values[key] = value.strip().strip("'\"")
    return values


def prepare(environment_file: Path, previous: Path | None, root: Path) -> None:
    if stat.S_IMODE(environment_file.stat().st_mode) != 0o600:
        raise ValueError("Deployment environment file must have mode 600")
    defaults = {
        "DASHBOARD_DIR": str(root / "dashboard"),
        "FLEET_ENV_FILE": str(root / "fleet.env"),
        "FLEET_CREDENTIALS_DIR": str(root / "fleet"),
        "CARDLINK_ENV_FILE": str(root / "cardlink.env"),
        "DEMO_ENV_FILE": "/etc/prettylisavpn/demo.env",
        "PLATEGA_ENV_FILE": "/etc/prettylisavpn/platega.env",
        "PUBLIC_WEBSITE_DIR": "/opt/prettylisavpn/public-website",
    }
    old = read_values(previous) if previous and previous.is_file() else {}
    current = read_values(environment_file)
    selected = {}
    # A separate public front owns 80/443 on the shared test host. Preserve the
    # inner listener and exact proxy trust across ordinary application releases.
    listeners = {
        "HTTP_BIND_ADDRESS": "0.0.0.0",
        "HTTPS_BIND_ADDRESS": "0.0.0.0",
        "HTTP_PORT": "80",
        "HTTPS_PORT": "443",
        "CADDY_TRUSTED_PROXIES": "127.0.0.1/32",
    }
    for key, default in listeners.items():
        # Generated release defaults must never reclaim the public front's ports.
        # An explicit operator environment override can still change the binding.
        value = os.environ.get(key) or old.get(key) or current.get(key) or default
        if key.endswith("BIND_ADDRESS"):
            if ip_address(value).version != 4:
                raise ValueError(f"{key} must be a literal IPv4 address")
        elif key.endswith("PORT"):
            if not value.isdecimal() or not 1 <= int(value) <= 65535:
                raise ValueError(f"{key} must be a valid port")
        else:
            proxies = value.split()
            if not 1 <= len(proxies) <= 8:
                raise ValueError("CADDY_TRUSTED_PROXIES requires explicit addresses")
            for proxy in proxies:
                network = ip_network(proxy)
                if network.prefixlen != network.max_prefixlen:
                    raise ValueError("CADDY_TRUSTED_PROXIES must not trust a whole subnet")
            value = " ".join(str(ip_network(proxy)) for proxy in proxies)
        selected[key] = value
    for key, default in defaults.items():
        value = os.environ.get(key) or current.get(key) or old.get(key) or default
        if not Path(value).is_absolute() or any(char in value for char in "\r\n\0'\"$\\"):
            raise ValueError(f"{key} must be an absolute, literal path")
        selected[key] = value
    for prefix in ENV_FILES:
        key = f"{prefix}_ENV_REQUIRED"
        path = Path(selected[f"{prefix}_ENV_FILE"])
        # A previously present file must never silently become optional on update.
        required = path.exists() or current.get(key) == "true" or old.get(key) == "true"
        if required and not path.is_file():
            raise ValueError(f"Required {prefix} environment file is missing")
        if path.is_file() and stat.S_IMODE(path.stat().st_mode) != 0o600:
            raise ValueError(f"{prefix} environment file must have mode 600")
        selected[key] = str(required).lower()
    lines = [
        line
        for line in environment_file.read_text().splitlines()
        if line.partition("=")[0] not in selected
    ]
    lines.extend(f"{key}='{value}'" for key, value in selected.items())
    # Keep secret content and permissions; failed validation leaves the original intact.
    descriptor, temporary = tempfile.mkstemp(dir=environment_file.parent)
    try:
        with os.fdopen(descriptor, "w") as output:
            output.write("\n".join(lines) + "\n")
        os.replace(temporary, environment_file)
    finally:
        Path(temporary).unlink(missing_ok=True)


def docker_json(arguments: list[str]) -> object:
    result = subprocess.run(
        ["docker", *arguments], capture_output=True, text=True, timeout=30, check=False
    )
    if result.returncode:
        raise ValueError("Docker configuration inspection failed (details suppressed)")
    return json.loads(result.stdout.strip() or "[]")


def verify(environment_file: Path, compose_file: Path, project: str) -> None:
    values = read_values(environment_file)
    compose = [
        "compose",
        "--project-name",
        project,
        "--env-file",
        str(environment_file),
    ]
    compose += ["--file", str(compose_file)]
    worker_enabled = values.get("FLEET_WORKER_ENABLED", "true") == "true"
    fleet = values.get("FLEET_ENV_REQUIRED") == "true" and worker_enabled
    if fleet:
        compose += ["--profile", "fleet"]
    config = docker_json([*compose, "config", "--format", "json"])
    assert isinstance(config, dict)
    for service in ("backend", "fleet-worker") if fleet else ("backend",):
        containers = docker_json([*compose, "ps", "--format", "json", service])
        # Compose emits one object for a single container, an array in older versions.
        if isinstance(containers, dict):
            containers = [containers]
        if not isinstance(containers, list) or len(containers) != 1:
            raise ValueError(f"Expected one running {service} container")
        running = docker_json(["inspect", containers[0]["ID"]])
        assert isinstance(running, list)
        container = running[0]
        expected = config["services"][service]
        actual = dict(item.split("=", 1) for item in container["Config"]["Env"])
        if not container["State"]["Running"] or container["Config"]["Image"] != expected["image"]:
            raise ValueError(f"{service} is not running the configured image")
        if any(actual.get(key) != str(value) for key, value in expected["environment"].items()):
            raise ValueError(f"{service} runtime environment differs from persisted configuration")
    if not worker_enabled:
        workers = docker_json(
            [*compose, "--profile", "fleet", "ps", "--format", "json", "fleet-worker"]
        )
        if workers:
            raise ValueError("Disabled fleet-worker is still running")
    print("Running backend/worker configuration matches the persisted release")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "verify"))
    parser.add_argument("--environment-file", required=True, type=Path)
    parser.add_argument("--previous-environment-file", type=Path)
    parser.add_argument("--configuration-root", type=Path)
    parser.add_argument("--compose-file", type=Path)
    parser.add_argument("--project")
    args = parser.parse_args()
    try:
        if args.action == "prepare":
            prepare(
                args.environment_file,
                args.previous_environment_file,
                args.configuration_root or args.environment_file.resolve().parent,
            )
        else:
            if not args.compose_file or not args.project:
                parser.error("verify requires --compose-file and --project")
            verify(args.environment_file, args.compose_file, args.project)
    except (ValueError, OSError, subprocess.TimeoutExpired):
        # Exception messages from parsers/subprocesses can contain secret file content.
        raise SystemExit(
            "Deployment configuration validation failed; no secret values logged"
        ) from None


if __name__ == "__main__":
    main()
