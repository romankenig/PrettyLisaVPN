"""Build an inert production application bundle from the accepted live settings.

No SSH, Docker execution, database import, arming or service activation occurs here.
The caller must keep the returned configuration private: it contains credentials.
"""

from __future__ import annotations

import re
from typing import Any

SOURCE_SHA = "9010a3886576c5d882bc0ae216a3bba35d853371"
VERSION = "1.2.0+g" + SOURCE_SHA
IMAGE = "sha256:c20374050abaa707d5aee033c68123210c33483ee9227b26c1eca57be429cd50"
SERVICES = ("backend", "fleet-worker", "product-analytics")
DATABASE = "ha_production_app"
# Only the local origin, private edge and legacy HTTPS forwarding host may
# contribute forwarded client IPs. VPN egress probes must see the actual node.
TRUSTED_PROXIES = "127.0.0.1,10.77.29.1,10.77.29.2,10.77.29.3,95.140.152.42"


def environment(source: dict[str, str], postgres: str, valkey: str) -> dict[str, str]:
    if source.get("APPLICATION_VERSION") != VERSION or source.get("ENVIRONMENT") != "production":
        raise ValueError("accepted_production_identity_required")
    if source.get("EMAIL_SMTP_HOST") != "smtp.timeweb.ru" or source.get("EMAIL_SMTP_PORT") != "465":
        raise ValueError("verified_smtp_destination_required")
    if not all(re.fullmatch(r"[0-9a-f]{64}", secret) for secret in (postgres, valkey)):
        raise ValueError("invalid_data_credentials")
    return {
        **source,
        "POSTGRES_URL": f"postgresql+asyncpg://ha_app:{postgres}@127.0.0.1:5432/{DATABASE}",
        "VALKEY_URL": f"redis://default:{valkey}@127.0.0.1:6379/0",
        "EMAIL_SMTP_PORT": "1465",
        "FORWARDED_ALLOW_IPS": TRUSTED_PROXIES,
    }


def compose(environments: dict[str, dict[str, str]]) -> dict[str, Any]:
    if set(environments) != set(SERVICES):
        raise ValueError("complete_application_required")
    services: dict[str, Any] = {}
    for name in SERVICES:
        service: dict[str, Any] = {
            "image": IMAGE,
            "profiles": ["awaiting-verified-cutover"],
            "init": True,
            "restart": "no",
            "network_mode": "host",
            "read_only": True,
            "tmpfs": ["/tmp:rw,noexec,nosuid,size=64m"],
            "cap_drop": ["ALL"],
            "security_opt": ["no-new-privileges:true"],
            # Preserve the TLS hostname while TCP uses the restricted SSH egress.
            "extra_hosts": {"smtp.timeweb.ru": "127.0.0.1"},
            # Compose expands values even in JSON/YAML strings. Escape only for
            # Compose; validate the resolved values against the source in memory.
            "environment": {
                key: value.replace("$", "$$") for key, value in environments[name].items()
            },
            "mem_limit": "512m" if name == "backend" else "256m",
            "logging": {"driver": "json-file", "options": {"max-size": "10m", "max-file": "3"}},
        }
        if name == "backend":
            service["command"] = [
                "uvicorn",
                "prettylisavpn.main:create_app",
                "--factory",
                "--host",
                "127.0.0.1",
                "--port",
                "18000",
                "--no-access-log",
                "--timeout-graceful-shutdown",
                "5",
            ]
            service["healthcheck"] = {
                "test": [
                    "CMD",
                    "python",
                    "-c",
                    "import urllib.request; "
                    'urllib.request.urlopen("http://127.0.0.1:18000/ready", timeout=2).close()',
                ],
                "interval": "5s",
                "timeout": "3s",
                "retries": 6,
            }
        else:
            module = "fleet" if name == "fleet-worker" else "product_analytics"
            service["command"] = ["python", "-m", f"prettylisavpn.{module}.worker"]
            service["healthcheck"] = {"disable": True}
        if name == "fleet-worker":
            service["environment"]["FLEET_INVENTORY_PATH"] = "/run/fleet/inventory.json"
            service["environment"]["HOME"] = "/tmp"
            service["volumes"] = ["./fleet:/run/fleet:ro"]
        services[name] = service
    return {"name": "prettylisavpn-ha-staged", "services": services}
