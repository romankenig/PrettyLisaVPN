"""Couple candidate Valkey/application ownership to Patroni's fenced primary.

This does not elect a primary or replace Patroni watchdog fencing. Production
activation remains gated by the separately verified fencing/cutover procedure.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import socket
import subprocess
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Any, Protocol

NODES = {"timeweb": "10.77.29.1", "netcup": "10.77.29.2"}
ROOT = Path("/opt/prettylisavpn-ha")
PROJECT = "prettylisavpn-ha-app"


def primary(address: str) -> bool:
    try:
        with urllib.request.urlopen(f"http://{address}:8008/primary", timeout=1) as response:
            value = json.loads(response.read(65536))
        return (
            isinstance(value, dict)
            and value.get("role") == "primary"
            and value.get("state") == "running"
            and not value.get("watchdog_failed", False)
        )
    except (OSError, ValueError, urllib.error.HTTPError):
        return False


class Operations(Protocol):
    def stop_application(self) -> None: ...
    def start_application(self) -> bool: ...
    def follow(self, address: str) -> None: ...
    def promote(self) -> None: ...


def reconcile(local_primary: bool, peer_primary: bool, peer: str, ops: Operations) -> str:
    """Close application writers before demoting cache; never infer an election."""
    if local_primary and not peer_primary:
        ops.promote()
        return "ACTIVE" if ops.start_application() else "DATA_PRIMARY"
    ops.stop_application()
    if peer_primary and not local_primary:
        ops.follow(peer)
        return "STANDBY"
    ops.follow("127.0.0.1")
    return "UNKNOWN"  # No authority, or contradictory authority: fail closed.


def command(args: list[str]) -> str:
    result = subprocess.run(args, capture_output=True, text=True, timeout=20, check=False)
    if result.returncode:
        raise RuntimeError("guard_operation_failed")  # Never propagate Docker/env stderr.
    return result.stdout


class Runtime:
    def __init__(
        self, password: str, address: str, services: tuple[str, ...] = ("backend",)
    ) -> None:
        if (
            "backend" not in services
            or len(set(services)) != len(services)
            or not set(services) <= {"backend", "fleet-worker", "product-analytics"}
        ):
            raise ValueError("invalid_application_services")
        self.password = password
        self.address = address
        self.services = services

    def configuration_hashes(self) -> dict[str, str]:
        # Compose resolves interpolation/overrides itself. Only hashes leave the
        # subprocess: never print rendered configuration or application secrets.
        output = command(
            ["docker", "compose", "-f", str(ROOT / "app/compose.yaml"), "config", "--hash", "*"]
        )
        hashes: dict[str, str] = {}
        for line in output.splitlines():
            parts = line.split()
            if len(parts) != 2 or not re.fullmatch(r"[0-9a-f]{64}", parts[1]):
                raise RuntimeError("invalid_application_configuration_hash")
            service, digest = parts
            if service in hashes:
                raise RuntimeError("duplicate_application_configuration_hash")
            hashes[service] = digest
        if not set(self.services) <= hashes.keys():
            raise RuntimeError("missing_application_configuration_hash")
        return hashes

    def application_state(self) -> tuple[set[str], set[str]]:
        expected = self.configuration_hashes()
        identifiers = command(
            [
                "docker",
                "ps",
                "-aq",
                "--filter",
                f"label=com.docker.compose.project={PROJECT}",
            ]
        ).split()
        if not identifiers:
            return set(), set()
        # Inspect only state/labels, never environment variables or health-log bodies.
        template = (
            '{"Service":{{json (index .Config.Labels "com.docker.compose.service")}},'
            '"ConfigHash":{{json (index .Config.Labels "com.docker.compose.config-hash")}},'
            '"Running":{{.State.Running}},"Paused":{{.State.Paused}},'
            '"Restarting":{{.State.Restarting}},"StartedAt":{{json .State.StartedAt}},'
            '"Health":{{if .State.Health}}{{json .State.Health.Status}}{{else}}null{{end}}}'
        )
        output = command(["docker", "inspect", "--format", template, *identifiers])
        running, healthy = set(), set()
        for line in output.splitlines():
            row = json.loads(line)
            service = row["Service"]
            # A healthy old container is not the approved configuration. Exclude
            # it from readiness and let Compose reconcile it before activation.
            if service not in self.services or row.get("ConfigHash") != expected[service]:
                continue
            if row["Running"] and not row["Paused"] and not row["Restarting"]:
                running.add(service)
                uptime = (
                    time.time()
                    - datetime.fromisoformat(row["StartedAt"].replace("Z", "+00:00")).timestamp()
                )
                ready = row["Health"] == "healthy" or (
                    service != "backend" and row["Health"] is None
                )
                # Settings/import failures can exit just after Docker reports running.
                if ready and uptime >= 10:
                    healthy.add(service)
        return running, healthy

    def valkey(self, *args: str) -> Any:
        # RESP over loopback; credentials never appear in argv, environment or logs.
        with socket.create_connection(("127.0.0.1", 6379), timeout=1) as connection:
            stream = connection.makefile("rb")

            def request(parts: tuple[str, ...]) -> Any:
                encoded = [part.encode() for part in parts]
                connection.sendall(
                    b"*"
                    + str(len(encoded)).encode()
                    + b"\r\n"
                    + b"".join(
                        b"$" + str(len(part)).encode() + b"\r\n" + part + b"\r\n"
                        for part in encoded
                    )
                )
                line = stream.readline(65536)
                if not line.endswith(b"\r\n"):
                    raise RuntimeError("invalid_valkey_response")
                if line[:1] == b"+":
                    return line[1:-2].decode()
                if line[:1] == b"$":
                    length = int(line[1:-2])
                    if not 0 <= length <= 65536:
                        raise RuntimeError("invalid_valkey_response")
                    body = stream.read(length + 2)
                    if len(body) != length + 2 or not body.endswith(b"\r\n"):
                        raise RuntimeError("invalid_valkey_response")
                    return body[:-2].decode()
                raise RuntimeError("valkey_command_failed")

            request(("AUTH", "ha_admin", self.password))
            return request(args)

    def info(self) -> dict[str, str]:
        return dict(
            line.split(":", 1)
            for line in str(self.valkey("INFO", "replication")).splitlines()
            if ":" in line
        )

    def follow(self, address: str) -> None:
        if address not in {*NODES.values(), "127.0.0.1"}:
            raise ValueError("unapproved_replication_target")
        port = "1" if address == "127.0.0.1" else "6379"
        info = self.info()
        if (
            info.get("role") != "slave"
            or info.get("master_host") != address
            or info.get("master_port") != port
        ):
            self.valkey("REPLICAOF", address, port)
        if self.info().get("role") != "slave":
            raise RuntimeError("cache_demotion_unconfirmed")

    def promote(self) -> None:
        if self.info().get("role") != "master":
            self.valkey("REPLICAOF", "NO", "ONE")
        if self.info().get("role") != "master":
            raise RuntimeError("cache_promotion_unconfirmed")

    def stop_application(self) -> None:
        # Dedicated candidate project only. Never stop data/authority or legacy production.
        running = command(
            [
                "docker",
                "ps",
                "-q",
                "--filter",
                f"label=com.docker.compose.project={PROJECT}",
            ]
        )
        if running.strip():
            command(
                [
                    "docker",
                    "compose",
                    "-f",
                    str(ROOT / "app/compose.yaml"),
                    "stop",
                    "--timeout",
                    "5",
                ]
            )

    def start_application(self) -> bool:
        if not (ROOT / "app/ARMED").is_file():
            self.stop_application()
            return False
        if not primary(self.address):
            self.stop_application()
            raise RuntimeError("authority_expired")
        running, healthy = self.application_state()
        if not set(self.services) <= running:
            command(
                [
                    "docker",
                    "compose",
                    "-f",
                    str(ROOT / "app/compose.yaml"),
                    "up",
                    "-d",
                    "--no-build",
                    "--pull",
                    "never",
                    "--no-deps",
                    *self.services,
                ]
            )
            _, healthy = self.application_state()
        if not primary(self.address):
            self.stop_application()
            raise RuntimeError("authority_expired")
        return set(self.services) <= healthy


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--close", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    config = json.loads(args.config.read_text())
    node = config["node"]
    if node not in NODES:
        raise ValueError("unapproved_node")
    peer = next(address for name, address in NODES.items() if name != node)
    runtime = Runtime(
        config["valkey_admin_password"],
        NODES[node],
        tuple(config.get("services", ["backend"])),
    )
    if args.close:
        runtime.stop_application()
        runtime.follow("127.0.0.1")
        return
    while True:
        state = "UNKNOWN"
        try:
            state = reconcile(primary(NODES[node]), primary(peer), peer, runtime)
        except Exception:
            try:
                runtime.stop_application()
            except Exception:
                pass
            # Expose no exceptions/credentials. Do not claim successful fencing.
            state = "ERROR"
        value = {"node": node, "state": state, "observed_at": time.time()}
        pending = ROOT / "guard-status.next"
        pending.write_text(json.dumps(value) + "\n")
        pending.replace(ROOT / "guard-status.json")
        notification = os.environ.get("NOTIFY_SOCKET")
        if notification:
            with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as notifier:
                notifier.connect(
                    notification.replace("@", "\0", 1)
                    if notification.startswith("@")
                    else notification
                )
                notifier.sendall(b"WATCHDOG=1")
        time.sleep(1)


if __name__ == "__main__":
    main()
