"""Independent DNS-01 issuance/renewal with the pinned official lego binary."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import time
from pathlib import Path
from typing import Any

ROOT = Path("/opt/prettylisavpn-ha/public-entry-tls")
LEGO_SHA256 = "a34ddb7e97ccbb8d5e422d5e88e147a9a2d3167545ff2b0f8202e9f53b202e41"
CONTAINER = "prettylisavpn-ha-public-entry-caddy-1"
HOSTS = {"timeweb": "api-a.prettylisavpn.com", "netcup": "api-b.prettylisavpn.com"}


def domains(node: str) -> list[str]:
    return [HOSTS[node], "prettylisavpn.com", "www.prettylisavpn.com", "api.prettylisavpn.com"]


def digest(path: Path) -> str:
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1048576), b""):
            value.update(chunk)
    return value.hexdigest()


def checked(args: list[str]) -> bytes:
    result = subprocess.run(args, capture_output=True, timeout=30, check=False)
    if result.returncode:
        raise ValueError("certificate_or_reload_validation_failed")
    return result.stdout


def verify_certificate(directory: Path, node: str, production: bool) -> str:
    certificate = directory / (HOSTS[node] + ".crt")
    key = directory / (HOSTS[node] + ".key")
    checked(["openssl", "x509", "-in", str(certificate), "-noout", "-checkend", "604800"])
    for domain in domains(node):
        checked(["openssl", "x509", "-in", str(certificate), "-noout", "-checkhost", domain])
    public = checked(["openssl", "x509", "-in", str(certificate), "-noout", "-pubkey"])
    actual = checked(["openssl", "pkey", "-in", str(key), "-pubout"])
    if public != actual:
        raise ValueError("certificate_key_mismatch")
    if production:
        checked(
            [
                "openssl",
                "verify",
                "-untrusted",
                str(directory / (HOSTS[node] + ".issuer.crt")),
                str(certificate),
            ]
        )
    return digest(certificate)


def arguments(root: Path, node: str, production: bool) -> list[str]:
    args = [
        str(root / "lego"),
        "--log.format",
        "json",
        "run",
        "--accept-tos",
        "--account-id",
        "prettylisavpn-ha-" + node,
        "--server",
        "letsencrypt" if production else "letsencrypt-staging",
        "--path",
        str(root / ("production" if production else "staging")),
        "--env-file",
        str(root / "provider.env"),
        "--dns",
        "timewebcloud",
        "--dns.resolvers",
        "1.1.1.1:53",
        "--dns.resolvers",
        "8.8.8.8:53",
        "--renew-days",
        "30",
        "--no-random-sleep",
    ]
    for domain in domains(node):
        args += ["--domains", domain]
    return args


def renew(root: Path, node: str, production: bool, reload: bool) -> dict[str, Any]:
    if digest(root / "lego") != LEGO_SHA256:
        raise ValueError("unapproved_acme_binary")
    if production:
        approval = json.loads((root / "approval.json").read_bytes())
        if approval.get("node") != node or approval.get("production_approved") is not True:
            raise ValueError("production_tls_not_approved")
    if reload and not production:
        raise ValueError("staging_certificate_must_not_be_served")
    mode = "production" if production else "staging"
    log = root / (mode + "-" + str(time.time_ns()) + ".log")
    with log.open("xb") as output:
        result = subprocess.run(
            arguments(root, node, production),
            stdout=output,
            stderr=subprocess.STDOUT,
            timeout=3600,
            check=False,
        )
    if result.returncode:
        raise ValueError("dns01_issuance_failed_see_private_log")
    certificate_digest = verify_certificate(root / mode / "certificates", node, production)
    reloaded = False
    marker = root / "served-certificate.sha256"
    if reload and (not marker.exists() or marker.read_text().strip() != certificate_digest):
        checked(
            [
                "docker",
                "exec",
                CONTAINER,
                "caddy",
                "validate",
                "--config",
                "/etc/caddy/entry/caddy.json",
            ]
        )
        checked(
            [
                "docker",
                "exec",
                CONTAINER,
                "caddy",
                "reload",
                "--force",
                "--address",
                "unix//run/caddy-admin.sock",
                "--config",
                "/etc/caddy/entry/caddy.json",
            ]
        )
        marker.write_text(certificate_digest + "\n")
        reloaded = True
    return {
        "node": node,
        "mode": mode,
        "certificate_sha256": certificate_digest,
        "reloaded": reloaded,
        "checked_at": time.time(),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--node", choices=HOSTS, required=True)
    parser.add_argument("--production", action="store_true")
    parser.add_argument("--reload", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    print(json.dumps(renew(ROOT, args.node, args.production, args.reload), allow_nan=False))


if __name__ == "__main__":
    main()
