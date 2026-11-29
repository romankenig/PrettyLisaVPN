"""Exercise only the synthetic database pair through pinned administrator SSH.

Default: replication, replica write rejection, partition/recovery and backup restore.
--promote: additionally stop/fence the old primary, promote Netcup and verify writes.
Promotion deliberately leaves both redeployment guards set; there is no failback.
"""

from __future__ import annotations

import argparse
import ipaddress
import json
import shlex
import socket
import subprocess
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

ROOT = "/opt/prettylisavpn-data-rehearsal"
MARKER = "PrettyLisaVPN synthetic database rehearsal only"
LIVE_HOSTS = {"95.140.152.42", "5.129.211.150", "130.0.234.51", "62.83.148.70"}
COMPOSE = f"cd {ROOT} && docker compose "


def validate_hosts(primary: str, replica: str) -> None:
    for host in (primary, replica):
        if str(ipaddress.IPv4Address(host)) != host or host in LIVE_HOSTS:
            raise ValueError("Only explicitly selected new rehearsal hosts are allowed")
    if primary == replica:
        raise ValueError("Two independent hosts are required")


def event(name: str, **fields: object) -> None:
    print(json.dumps({"event": name, **fields}), flush=True)


def wait_for(check: Callable[[], bool], description: str, timeout: float = 45) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            if check():
                return
        except RuntimeError:
            # Startup and reconnect can temporarily reject a read-only probe.
            pass
        time.sleep(1)
    raise RuntimeError(f"Timed out: {description}")


@dataclass
class Host:
    address: str
    key: Path
    known_hosts: Path
    verified: bool = False

    def run(self, command: str, stdin: str | None = None) -> str:
        if not self.verified and command != f"cat {ROOT}/REHEARSAL_ONLY":
            raise RuntimeError("Refusing IO before verifying the synthetic-data marker")
        result = subprocess.run(
            [
                "ssh",
                "-i",
                str(self.key),
                "-o",
                "BatchMode=yes",
                "-o",
                "StrictHostKeyChecking=yes",
                "-o",
                "ConnectTimeout=10",
                "-o",
                f"UserKnownHostsFile={self.known_hosts}",
                f"root@{self.address}",
                command,
            ],
            input=stdin,
            text=True,
            capture_output=True,
            timeout=90,
            check=False,
        )
        if result.returncode:
            # Deliberately omit command, stdout and stderr from failure artifacts.
            raise RuntimeError(f"Remote operation failed on {self.address}: {result.returncode}")
        return result.stdout.strip()

    def verify_scope(self) -> None:
        if self.run(f"cat {ROOT}/REHEARSAL_ONLY") != MARKER:
            raise RuntimeError("Host is not an isolated synthetic rehearsal")
        self.verified = True
        names = self.run("docker ps --format '{{.Names}}'").splitlines()
        expected = {
            "prettylisavpn-data-rehearsal-postgres-1",
            "prettylisavpn-data-rehearsal-valkey-1",
        }
        if set(names) != expected:
            raise RuntimeError("Unexpected containers: refusing the rehearsal")
        self.run(f"test ! -e {ROOT}/FENCED_OR_PROMOTED")

    def sql(self, statement: str, database: str = "rehearsal") -> str:
        return self.run(
            COMPOSE
            + "exec -T postgres psql -p 55432 -U postgres -At -v ON_ERROR_STOP=1 -d "
            + shlex.quote(database),
            statement,
        )

    def valkey(self, *arguments: str) -> str:
        command = (
            "export REDISCLI_AUTH=$(awk '$1 == \"requirepass\" {print $2}' "
            "/etc/valkey/rehearsal.conf); exec valkey-cli -e -p 56379 " + shlex.join(arguments)
        )
        return self.run(COMPOSE + "exec -T valkey sh -ec " + shlex.quote(command))


def assert_private_ports(host: Host) -> None:
    for port in (5432, 6379, 55432, 56379):
        try:
            with socket.create_connection((host.address, port), timeout=2):
                raise RuntimeError(f"Database port {port} is publicly reachable")
        except (TimeoutError, ConnectionRefusedError):
            pass


def verify_pair(primary: Host, replica: Host, promote: bool) -> None:
    validate_hosts(primary.address, replica.address)
    for host in (primary, replica):
        host.verify_scope()
        assert_private_ports(host)
    if primary.sql("SELECT pg_is_in_recovery();") != "f":
        raise RuntimeError("Primary is in recovery")
    if replica.sql("SELECT pg_is_in_recovery();") != "t":
        raise RuntimeError("Replica has already been promoted")
    marker = uuid.uuid4().hex
    primary.sql(
        "CREATE TABLE IF NOT EXISTS rehearsal_probe (id text PRIMARY KEY, value integer NOT NULL);"
        f"INSERT INTO rehearsal_probe VALUES ('{marker}', 1);"
    )
    primary.valkey("SET", f"rehearsal:{marker}", "one", "EX", "600")
    wait_for(
        lambda: replica.sql(f"SELECT value FROM rehearsal_probe WHERE id='{marker}';") == "1",
        "PostgreSQL streaming replication",
    )
    wait_for(
        lambda: replica.valkey("GET", f"rehearsal:{marker}") == "one",
        "Valkey replication",
    )
    event("replication_verified", postgres=primary.sql("SHOW server_version;"))
    try:
        replica.sql(f"UPDATE rehearsal_probe SET value=9 WHERE id='{marker}';")
    except RuntimeError:
        if replica.sql("SHOW transaction_read_only;") != "on":
            raise RuntimeError("Write failed for a reason other than recovery mode") from None
    else:
        raise RuntimeError("PostgreSQL replica accepted a write")
    try:
        replica.valkey("SET", f"rehearsal:{marker}", "forbidden")
    except RuntimeError:
        if "role:slave" not in replica.valkey("INFO", "replication"):
            raise RuntimeError("Valkey is not a read-only replica") from None
    else:
        raise RuntimeError("Valkey replica accepted a write")
    event("replica_writes_rejected")

    # Link down does not stop SSH or either container. No automatic promotion.
    peer_route = str(ipaddress.IPv4Network(replica.run("wg show wg-data allowed-ips").split()[-1]))
    if peer_route not in {"10.77.28.1/32", "10.77.28.2/32"}:
        raise RuntimeError("Unexpected rehearsal peer route")
    replica.run("ip link set wg-data down")
    try:
        primary.sql(f"UPDATE rehearsal_probe SET value=2 WHERE id='{marker}';")
        primary.valkey("SET", f"rehearsal:{marker}", "two", "EX", "600")
        if replica.sql("SELECT pg_is_in_recovery();") != "t":
            raise RuntimeError("Unexpected promotion during partition")
        if replica.sql(f"SELECT value FROM rehearsal_probe WHERE id='{marker}';") != "1":
            raise RuntimeError("Partition did not isolate the replication connection")
        event("partition_kept_single_writer")
    finally:
        replica.run("ip link set wg-data up")
        # Linux drops wg-quick's peer route when the link is brought down.
        replica.run(f"ip route replace {peer_route} dev wg-data")
    wait_for(
        lambda: replica.sql(f"SELECT value FROM rehearsal_probe WHERE id='{marker}';") == "2",
        "PostgreSQL catches up after partition",
    )
    wait_for(
        lambda: replica.valkey("GET", f"rehearsal:{marker}") == "two",
        "Valkey catches up after partition",
    )
    event("partition_recovery_verified")

    # Logical restore exercises real backup contents without changing the source.
    backup = f"backups/{marker}.dump"
    restore_db = "restore_" + marker
    primary.run(COMPOSE + f"exec -T postgres pg_dump -p 55432 -U postgres -Fc rehearsal > {backup}")
    primary.sql(f"CREATE DATABASE {restore_db};")
    primary.run(
        COMPOSE + f"exec -T postgres pg_restore -p 55432 -U postgres -d {restore_db} < {backup}"
    )
    if primary.sql(f"SELECT value FROM rehearsal_probe WHERE id='{marker}';", restore_db) != "2":
        raise RuntimeError("Restored PostgreSQL data differs")
    primary.sql(f"DROP DATABASE {restore_db};")
    event("postgres_backup_restored", retained_backup=backup)

    # A periodic RDB save can briefly reject SAVE while a background save runs.
    wait_for(lambda: primary.valkey("SAVE") == "OK", "Valkey durable snapshot")
    # Reload persisted Valkey state by restarting only the synthetic service.
    primary.run(COMPOSE + "restart valkey")
    wait_for(lambda: primary.valkey("PING") == "PONG", "Valkey restart")
    if primary.valkey("GET", f"rehearsal:{marker}") != "two":
        raise RuntimeError("Valkey durable state did not survive restart")
    wait_for(
        lambda: "master_link_status:up" in replica.valkey("INFO", "replication"),
        "Valkey reconnects after restart",
    )
    event("valkey_persistence_and_reconnect_verified")
    replica.run(COMPOSE + "restart postgres valkey")
    wait_for(
        lambda: replica.sql("SELECT status FROM pg_stat_wal_receiver;") == "streaming",
        "fresh PostgreSQL replication connection",
    )
    wait_for(
        lambda: "master_link_status:up" in replica.valkey("INFO", "replication"),
        "fresh Valkey replication connection",
    )
    if replica.sql(f"SELECT value FROM rehearsal_probe WHERE id='{marker}';") != "2":
        raise RuntimeError("PostgreSQL replica restart lost the probe")
    if replica.valkey("GET", f"rehearsal:{marker}") != "two":
        raise RuntimeError("Valkey replica restart lost the probe")
    event("replica_restart_and_fresh_connections_verified")
    if not promote:
        event("rehearsal_passed", promotion_tested=False)
        return

    # Independent of Timeweb after this point. Stop first, verify, then promote.
    for host in (primary, replica):
        host.run(f"touch {ROOT}/FENCED_OR_PROMOTED")
    # Restart policy is disabled as part of fencing, including across host reboot.
    primary.run(
        "docker update --restart=no prettylisavpn-data-rehearsal-postgres-1 "
        "prettylisavpn-data-rehearsal-valkey-1"
    )
    primary.run(COMPOSE + "stop postgres valkey")
    if primary.run(COMPOSE + "ps --status running -q"):
        raise RuntimeError("Old primary is not fenced; promotion refused")
    started = time.monotonic()
    replica.sql("SELECT pg_promote(true, 30);")
    replica.valkey("REPLICAOF", "NO", "ONE")
    replica.sql(f"UPDATE rehearsal_probe SET value=3 WHERE id='{marker}';")
    replica.valkey("SET", f"rehearsal:{marker}", "three", "EX", "600")
    if replica.sql(f"SELECT value FROM rehearsal_probe WHERE id='{marker}';") != "3":
        raise RuntimeError("Promoted PostgreSQL write verification failed")
    if replica.valkey("GET", f"rehearsal:{marker}") != "three":
        raise RuntimeError("Promoted Valkey write verification failed")
    # Persist only the role change, preserving the reviewed remaining config.
    replica.run(
        f"umask 077; sed '/^replicaof /d; /^masteruser /d; /^masterauth /d' {ROOT}/valkey.conf "
        f"> {ROOT}/valkey.promoted.conf && cat {ROOT}/valkey.promoted.conf > {ROOT}/valkey.conf"
    )
    event("fenced_promotion_verified", seconds=round(time.monotonic() - started, 3))
    event("rehearsal_passed", promotion_tested=True, failback="manual reconciliation required")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--primary", required=True)
    parser.add_argument("--replica", required=True)
    parser.add_argument("--key", type=Path, required=True)
    parser.add_argument("--known-hosts", type=Path, required=True)
    parser.add_argument("--promote", action="store_true")
    args = parser.parse_args()
    verify_pair(
        Host(args.primary, args.key, args.known_hosts),
        Host(args.replica, args.key, args.known_hosts),
        args.promote,
    )


if __name__ == "__main__":
    main()
