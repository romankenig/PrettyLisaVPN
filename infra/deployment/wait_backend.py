"""Gate client publication on the source manifest's live development backend."""

import argparse
import json
import os
import re
import time
import tomllib
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import urlopen


def matches(version: object, ready: object, base: str, environment: str = "development") -> bool:
    if not isinstance(version, dict) or not isinstance(ready, dict):
        return False
    runtime = version.get("application_version")
    suffix = (
        r"-dev\.[1-9][0-9]*\+g[0-9a-f]{40}" if environment == "development" else r"\+g[0-9a-f]{40}"
    )
    return (
        version.get("application_name") == "PrettyLisaVPN"
        # The deployment selector also identifies the build suffix. Shared test
        # hosts now use production service settings, while retaining -dev builds.
        # Accept historical isolated development runtimes for CLI compatibility.
        and version.get("environment")
        in ({"development", "production"} if environment == "development" else {"production"})
        and isinstance(runtime, str)
        and re.fullmatch(re.escape(base) + suffix, runtime) is not None
        and ready.get("status") == "ready"
        and ready.get("dependencies") == {"postgresql": True, "valkey": True}
    )


def approved_compatibility_base(
    base: str, platform: str, client_version: str, environment: str
) -> str | None:
    # Owner-approved Chrome 1.3.1 release while campaign metrics 1.6.1 are paused.
    # The public client GET/ACK/auth/VPN contracts did not change in backend 1.6.1.
    # This is not a minimum-version rule and never applies to other releases.
    if (base, platform, client_version, environment) == (
        "1.6.1",
        "chrome",
        "1.3.1",
        "production",
    ):
        return "1.6.0"
    return None


def wait_backend(
    url: str,
    base: str,
    timeout: float,
    environment: str = "development",
    compatible_base: str | None = None,
) -> None:
    parsed = urlsplit(url)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.path not in ("", "/")
        or parsed.query
        or parsed.fragment
        or timeout <= 0
        or not re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)", base)
    ):
        raise ValueError("Expected an HTTPS origin, package version and positive timeout")
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with urlopen(url.rstrip("/") + "/version", timeout=10) as response:
                version = json.load(response)
            with urlopen(url.rstrip("/") + "/ready", timeout=10) as response:
                ready = json.load(response)
            if matches(version, ready, base, environment) or (
                compatible_base is not None
                and matches(version, ready, compatible_base, environment)
            ):
                print(json.dumps({"event": "backend_ready_for_clients", "version": version}))
                return
        except (URLError, OSError, ValueError):
            pass
        print(
            json.dumps({"event": "waiting_for_backend", "required_version": base}),
            flush=True,
        )
        time.sleep(min(15, max(0, deadline - time.monotonic())))
    raise TimeoutError("Required backend is not ready; client publication remains blocked")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True)
    parser.add_argument(
        "--environment", choices=("development", "production"), default="development"
    )
    parser.add_argument("--timeout", type=float, default=1800)
    args = parser.parse_args()
    manifest = Path(__file__).resolve().parents[2] / "backend/pyproject.toml"
    base = tomllib.loads(manifest.read_text(encoding="utf-8"))["project"]["version"]
    platform = os.environ.get("PLATFORM", "")
    client_version = ""
    if platform == "chrome":
        client = manifest.parents[1] / "apps/chrome-extension/package.json"
        client_version = json.loads(client.read_text(encoding="utf-8"))["version"]
    compatible_base = approved_compatibility_base(base, platform, client_version, args.environment)
    wait_backend(args.url, base, args.timeout, args.environment, compatible_base)


if __name__ == "__main__":
    main()
