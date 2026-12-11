"""Bounded private operational observations, never a business-data or secret export."""

from __future__ import annotations

import copy
import http.client
import json
import os
import ssl
import subprocess
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

LIFECYCLES = {"active", "prepared", "compatibility", "retired"}
LINK_KINDS = {"https", "origin", "replication", "authority", "fleet", "vpn", "external"}
STATES = {"OK", "DEGRADED", "FAILED", "UNKNOWN", "STOPPED", "MAINTENANCE"}


def timestamp(now: float) -> str:
    return datetime.fromtimestamp(now, UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def observation(key: str, value: str, source: str, now: float, state: str = "OK") -> dict[str, Any]:
    if state not in STATES or not all(
        isinstance(s, str) and 0 < len(s) <= 300 for s in (key, value, source)
    ):
        raise ValueError("invalid_observation")
    return dict(
        key=key,
        value=value,
        source=source,
        observed_at=timestamp(now),
        ttl_seconds=120,
        state=state,
    )


def fresh(value: dict[str, Any], now: float) -> bool:
    try:
        age = now - datetime.fromisoformat(value["observed_at"].replace("Z", "+00:00")).timestamp()
        ttl = value["ttl_seconds"]
        return type(ttl) is int and 1 <= ttl <= 86400 and 0 <= age <= ttl
    except (KeyError, TypeError, ValueError, AttributeError):
        return False


def inventory(value: Any) -> dict[str, Any]:
    """Explicit allowlist prevents accidental publication of private inventory secrets."""
    if not isinstance(value, dict) or value.get("schema_version") != 1:
        raise ValueError("invalid_inventory")
    nodes, links = value.get("nodes"), value.get("links")
    if (
        not isinstance(nodes, list)
        or not 1 <= len(nodes) <= 50
        or not isinstance(links, list)
        or len(links) > 100
    ):
        raise ValueError("invalid_inventory")
    result: dict[str, Any] = {"schema_version": 1, "nodes": [], "links": []}
    fields = (
        "id",
        "logical_name",
        "public_ip",
        "seller",
        "region",
        "network_operator",
        "asn",
        "seller_source",
        "seller_checked_at",
        "lifecycle",
        "cost",
        "cost_source",
        "cost_checked_at",
    )
    ids = set()
    for row in nodes:
        if not isinstance(row, dict) or row.get("lifecycle") not in LIFECYCLES:
            raise ValueError("invalid_inventory_node")
        clean: dict[str, Any] = {}
        for field in fields:
            item = row.get(field)
            if item is not None and (not isinstance(item, str) or len(item) > 300):
                raise ValueError("invalid_inventory_field")
            clean[field] = item
        if not clean["id"] or clean["id"] in ids or not clean["logical_name"]:
            raise ValueError("invalid_inventory_identity")
        ids.add(clean["id"])
        for field in ("dns", "services"):
            items = row.get(field, [])
            if (
                not isinstance(items, list)
                or len(items) > 30
                or any(not isinstance(s, str) or not 0 < len(s) <= 160 for s in items)
            ):
                raise ValueError("invalid_inventory_list")
            clean[field] = items.copy()
        result["nodes"].append(clean)
    for link in links:
        if (
            not isinstance(link, dict)
            or link.get("kind") not in LINK_KINDS
            or link.get("lifecycle") not in LIFECYCLES
        ):
            raise ValueError("invalid_inventory_link")
        if link.get("from") not in ids or link.get("to") not in ids:
            raise ValueError("invalid_link_endpoint")
        if link.get("evidence") not in {"configured", "observed", "planned"}:
            raise ValueError("invalid_link_evidence")
        result["links"].append(
            {key: link.get(key) for key in ("from", "to", "kind", "lifecycle", "evidence")}
        )
    return result


def attach(value: dict[str, Any], origins: dict[str, Any]) -> dict[str, Any]:
    result = inventory(value)
    for node in result["nodes"]:
        rows = origins.get(node["id"], {}).get("operations", [])
        node["observations"] = []
        if not isinstance(rows, list) or len(rows) > 80:
            continue
        for row in rows:
            if not isinstance(row, dict) or row.get("state") not in STATES:
                continue
            if any(
                not isinstance(row.get(k), str) or not 0 < len(row[k]) <= 300
                for k in ("key", "value", "source", "observed_at")
            ):
                continue
            if type(row.get("ttl_seconds")) is not int or not 1 <= row["ttl_seconds"] <= 86400:
                continue
            node["observations"].append(
                {
                    key: copy.deepcopy(row[key])
                    for key in ("key", "value", "source", "observed_at", "ttl_seconds", "state")
                }
            )
    return result


def local_resources(now: float) -> list[dict[str, Any]]:
    memory = {}
    for line in Path("/proc/meminfo").read_text().splitlines():
        key, value = line.split(":", 1)
        if key in {"MemTotal", "MemAvailable"}:
            memory[key] = int(value.strip().split()[0]) // 1024
    disk = os.statvfs("/")
    gib = 1024**3
    return [
        observation(
            "cpu",
            f"{os.cpu_count()} CPU; load1 {os.getloadavg()[0]:.2f}",
            "local:/proc/loadavg",
            now,
        ),
        observation(
            "memory",
            f"available {memory['MemAvailable']} / {memory['MemTotal']} MiB",
            "local:/proc/meminfo",
            now,
        ),
        observation(
            "disk",
            f"available {disk.f_bavail * disk.f_frsize / gib:.2f} / "
            f"{disk.f_blocks * disk.f_frsize / gib:.2f} GiB",
            "local:statvfs(/)",
            now,
            "DEGRADED" if disk.f_bavail / max(1, disk.f_blocks) < 0.15 else "OK",
        ),
    ]


def application_resources(now: float) -> list[dict[str, Any]]:
    names = [
        f"prettylisavpn-ha-app-{service}-1"
        for service in ("backend", "fleet-worker", "product-analytics")
    ]
    process = subprocess.run(
        ["docker", "inspect", *names], capture_output=True, timeout=5, check=False
    )
    if process.returncode or len(process.stdout) > 1048576:
        return []
    rows = json.loads(process.stdout)
    result = []
    for row in rows:
        service = row["Name"].removeprefix("/prettylisavpn-ha-app-").removesuffix("-1")
        state = row["State"]
        # Never publish Docker Env, labels, mounts or exception output.
        result.append(
            observation(
                service,
                state["Status"],
                "local:docker inspect state",
                now,
                "OK" if state["Running"] else "STOPPED",
            )
        )
        result.append(observation(service + "_image", row["Image"], "local:docker image ID", now))
        result.append(
            observation(
                service + "_restarts", str(row["RestartCount"]), "local:docker RestartCount", now
            )
        )
        result.append(
            observation(
                service + "_oom",
                str(state["OOMKilled"]),
                "local:docker OOMKilled",
                now,
                "FAILED" if state["OOMKilled"] else "OK",
            )
        )
    return result


def cache_observations(cache: dict[str, str], now: float) -> list[dict[str, Any]]:
    result = []
    for field in (
        "role",
        "master_link_status",
        "master_sync_in_progress",
        "master_repl_offset",
        "slave_repl_offset",
        "used_memory",
        "rdb_last_bgsave_status",
        "aof_last_write_status",
    ):
        if field not in cache:
            continue
        value = cache[field]
        state = "OK"
        if field == "master_link_status":
            state = "OK" if value == "up" else "FAILED" if value == "down" else "UNKNOWN"
        elif field == "master_sync_in_progress":
            state = "OK" if value == "0" else "DEGRADED" if value == "1" else "UNKNOWN"
        elif field in {"rdb_last_bgsave_status", "aof_last_write_status"}:
            state = "OK" if value == "ok" else "FAILED" if value == "err" else "UNKNOWN"
        elif field == "role" and value not in {"master", "slave"}:
            state = "UNKNOWN"
        result.append(
            observation(
                "valkey_" + field, value, "local:Valkey INFO (async replication)", now, state
            )
        )
    return result


def authority(now: float) -> list[dict[str, Any]]:
    endpoints = [f"https://10.77.29.{i}:2379" for i in (1, 2, 3)]
    result = subprocess.run(
        [
            "docker",
            "exec",
            "prettylisavpn-ha-authority-etcd-1",
            "/usr/local/bin/etcdctl",
            "--endpoints=" + ",".join(endpoints),
            "--cacert=/tls/ca.crt",
            "--cert=/tls/node.crt",
            "--key=/tls/node.key",
            "--command-timeout=2s",
            "--write-out=json",
            "endpoint",
            "health",
        ],
        capture_output=True,
        timeout=4,
        check=False,
    )
    if len(result.stdout) > 65536:
        raise ValueError("invalid_etcd_health")
    rows = json.loads(result.stdout)
    healthy = {row.get("endpoint") for row in rows if row.get("health") is True}
    count = len(healthy.intersection(endpoints))
    observations = [
        observation(
            "etcd_majority",
            f"{count}/3; "
            + (
                "majority and spare member"
                if count == 3
                else "majority; failure tolerance exhausted"
                if count == 2
                else "majority unconfirmed"
            ),
            "local:etcdctl endpoint health (mTLS)",
            now,
            "OK" if count == 3 else "DEGRADED" if count == 2 else "FAILED",
        )
    ]
    for endpoint in endpoints:
        observations.append(
            observation(
                "etcd_" + endpoint.split("//")[1],
                "healthy" if endpoint in healthy else "unreachable from observer",
                "local:etcdctl endpoint health (mTLS)",
                now,
                "OK" if endpoint in healthy else "FAILED",
            )
        )
    return observations


PUBLIC_CHECKS = (
    ("api-a.prettylisavpn.com", "/ready", "ready"),
    ("api-b.prettylisavpn.com", "/ready", "ready"),
    ("api.prettylisavpn.com", "/ready", "ready"),
    ("prettylisavpn.com", "/", "PrettyLisaVPN"),
    ("www.prettylisavpn.com", "/", "PrettyLisaVPN"),
)


def public_check(check: tuple[str, str, str], now: float) -> list[dict[str, Any]]:
    """Credential-free HTTPS/SNI checks. Never follow redirects or POST callbacks."""
    import time

    host, path, expected = check
    start = time.monotonic()
    connection = http.client.HTTPSConnection(host, timeout=3, context=ssl.create_default_context())
    source = "observer:HTTPS " + host
    try:
        connection.connect()
        assert connection.sock is not None
        peer = connection.sock.getpeername()[0]
        certificate = connection.sock.getpeercert() or {}
        connection.request(
            "GET",
            path,
            headers={"Cache-Control": "no-store", "X-PrettyLisaVPN-Observer": "topology-v1"},
        )
        response = connection.getresponse()
        body = response.read(8192).decode("utf-8", errors="replace")
        good = response.status == 200 and expected in body
        if path == "/ready":
            try:
                parsed = json.loads(body)
                good = (
                    good
                    and parsed.get("status") == "ready"
                    and all(
                        parsed.get("dependencies", {}).get(k) is True
                        for k in ("postgresql", "valkey")
                    )
                )
            except ValueError:
                good = False
        return [
            observation(
                host,
                f"HTTP {response.status}; {(time.monotonic() - start) * 1000:.0f} ms; peer {peer}",
                source,
                now,
                "OK" if good else "FAILED",
            ),
            observation(
                host + "_tls",
                "valid; expires " + str(certificate.get("notAfter", "unknown")),
                source,
                now,
            ),
        ]
    except (OSError, ssl.SSLError, http.client.HTTPException, ValueError):
        return [observation(host, "DNS/TCP/TLS/HTTP check failed", source, now, "FAILED")]
    finally:
        connection.close()
