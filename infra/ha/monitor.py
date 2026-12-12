"""Scheduled private origin aggregates and independent edge HTTPS observations."""

from __future__ import annotations

import argparse
import calendar
import concurrent.futures
import copy
import http.server
import json
import math
import os
import subprocess
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any

from http_history import HISTORY_HOURS, HOUR, HttpHistory, empty_counts, iso, write_snapshot
from http_probe import ADDRESSES, HOSTS, probe
from incidents import Incidents, backup_summary, epoch
from node_guard import Runtime
from reliability_history import ReliabilityHistory, public_probe
from topology import (
    PUBLIC_CHECKS,
    application_resources,
    attach,
    authority,
    cache_observations,
    local_resources,
    observation,
    public_check,
)

ROOT = Path("/opt/prettylisavpn-ha/monitoring")


def replica_lag(cluster: dict[str, Any], node: str) -> int | None:
    name = {"timeweb": "ha-primary", "netcup": "ha-replica"}[node]
    for member in cluster.get("members", []):
        if member.get("name") == name and member.get("role") in {"replica", "sync_standby"}:
            lag = member.get("lag")
            if type(lag) is int and 0 <= lag <= 2**53 - 1:
                return lag
    return None


def replica_healthy(postgres: dict[str, Any], cache: dict[str, str], peer: str) -> bool:
    return (
        postgres.get("role") == "replica"
        and postgres.get("state") == "running"
        and postgres.get("xlog", {}).get("paused") is False
        and cache.get("role") == "slave"
        and cache.get("master_link_status") == "up"
        and cache.get("master_sync_in_progress") == "0"
        and cache.get("master_host") == peer
    )


def classify_probe(value: dict[str, Any], origins: dict[str, Any], now: float) -> dict[str, Any]:
    """Exempt only an observed inactive API with fresh healthy-replica evidence."""
    row = origins.get(str(value.get("ha_node")), {})
    return {
        **value,
        "expected_standby": (
            value.get("ha_service") == "api"
            and value.get("status") == 502
            and row.get("state") == "STANDBY"
            and row.get("replica_healthy") is True
            and 0 <= now - epoch(row.get("observed_at")) <= 20
        ),
    }


def backup_fields(value: object) -> dict[str, Any]:
    if not isinstance(value, dict):
        return {}
    allowed = {
        "state",
        "source_node",
        "stored_on",
        "id",
        "created_at",
        "verified_at",
        "last_success_at",
        "deployment_phase",
    }
    return {
        key: item
        for key, item in value.items()
        if key in allowed and isinstance(item, str) and len(item) <= 100
    }


def read_json(url: str) -> dict[str, Any]:
    with urllib.request.urlopen(url, timeout=2) as response:
        raw = response.read(1048577)
    if len(raw) > 1048576:
        raise ValueError("oversized_snapshot")
    value = json.loads(raw)
    if not isinstance(value, dict):
        raise ValueError("invalid_snapshot")
    return value


def origin_sample(node: str, history: HttpHistory, now: float) -> dict[str, Any]:
    guard = json.loads((ROOT.parent / "guard-status.json").read_text())
    age = now - guard.get("observed_at", 0)
    state = guard.get("state") if 0 <= age <= 5 else "UNKNOWN"
    if guard.get("node") != node or state not in {"ACTIVE", "STANDBY", "DATA_PRIMARY"}:
        state = "UNKNOWN"
    version = None
    ready = False
    try:
        payload = read_json("http://127.0.0.1:18000/ready")
        ready = payload.get("status") == "ready" and all(
            payload.get("dependencies", {}).get(key) is True for key in ("postgresql", "valkey")
        )
        version = read_json("http://127.0.0.1:18000/version").get("application_version")
        if not isinstance(version, str) or len(version) > 160:
            version = None
    except (OSError, ValueError):
        pass
    snapshot = history.snapshot(now)
    result = next(row for row in snapshot["nodes"] if row["id"] == node)
    result.update(
        state=("ACTIVE" if ready else "UNAVAILABLE")
        if state == "ACTIVE"
        else "STANDBY"
        if state == "STANDBY"
        else "UNKNOWN",
        observed_at=iso(now),
        ready=ready,
        backend_version=version,
    )
    result["replica_healthy"] = None
    if state == "STANDBY":
        try:
            postgres = read_json(f"http://{ADDRESSES[node]}:8008/replica")
            credential = json.loads((ROOT.parent / "guard.json").read_text())
            cache = Runtime(credential["valkey_admin_password"], ADDRESSES[node]).info()
            peer = next(address for name, address in ADDRESSES.items() if name != node)
            result["replica_healthy"] = replica_healthy(postgres, cache, peer)
            result["replication_lag_bytes"] = replica_lag(
                read_json(f"http://{ADDRESSES[node]}:8008/cluster"), node
            )
        except (OSError, ValueError, RuntimeError, KeyError):
            result["replica_healthy"] = False
    for field, filename in [
        ("backup_local", "status.json"),
        ("backup_offsite", "offsite-status.json"),
    ]:
        try:
            result[field] = backup_fields(
                json.loads((ROOT.parent / "backups" / filename).read_text())
            )
        except (OSError, ValueError):
            result[field] = {}
    result["operations"] = [
        observation(
            "guard", str(state), "local:HA-guard", now, "UNKNOWN" if state == "UNKNOWN" else "OK"
        )
    ]
    for collect in (local_resources, application_resources, authority):
        try:
            result["operations"].extend(collect(now))
        except (OSError, ValueError, KeyError, subprocess.SubprocessError):
            pass  # Missing observations stay missing, never become healthy defaults.
    try:
        postgres = read_json(f"http://{ADDRESSES[node]}:8008/patroni")
        policy = read_json(f"http://{ADDRESSES[node]}:8008/config")
        result["operations"].extend(
            [
                observation(
                    "postgres",
                    str(postgres.get("role", "unknown"))
                    + " / "
                    + str(postgres.get("state", "unknown")),
                    "local:Patroni",
                    now,
                    "OK"
                    if postgres.get("state") == "running"
                    else "UNKNOWN"
                    if postgres.get("state") is None
                    else "FAILED",
                ),
                observation(
                    "sync_policy",
                    "sync="
                    + str(policy.get("synchronous_mode"))
                    + "; strict="
                    + str(policy.get("synchronous_mode_strict")),
                    "local:Patroni config",
                    now,
                ),
            ]
        )
        credential = json.loads((ROOT.parent / "guard.json").read_text())
        cache = Runtime(credential["valkey_admin_password"], ADDRESSES[node]).info()
        result["operations"].extend(cache_observations(cache, now))
    except (OSError, ValueError, RuntimeError, KeyError):
        pass
    return {"schema_version": 1, "generated_at": iso(now), "node": result}


def validated_origin(
    value: dict[str, Any], node: str, now: float, phase: str = "rehearsal"
) -> dict[str, Any]:
    if value.get("deployment_phase", "rehearsal") != phase:
        raise ValueError("origin_phase_mismatch")
    row = value.get("node")
    if value.get("schema_version") != 1 or not isinstance(row, dict) or row.get("id") != node:
        raise ValueError("wrong_origin")
    observed = row.get("observed_at")
    if not isinstance(observed, str):
        raise ValueError("invalid_observation_time")
    timestamp = calendar.timegm(time.strptime(observed, "%Y-%m-%dT%H:%M:%S.000Z"))
    if not 0 <= now - timestamp <= 120:
        raise ValueError("stale_origin")
    if row.get("state") not in {"ACTIVE", "STANDBY", "UNKNOWN", "UNAVAILABLE"}:
        raise ValueError("invalid_origin_state")
    if not isinstance(row.get("ready"), bool):
        raise ValueError("invalid_origin_readiness")
    version = row.get("backend_version")
    if version is not None and (not isinstance(version, str) or not 1 <= len(version) <= 160):
        raise ValueError("invalid_origin_version")
    lag = row.get("replication_lag_bytes")
    if lag is not None and (type(lag) is not int or not 0 <= lag <= 2**53 - 1):
        raise ValueError("invalid_replication_lag")
    hours = row.get("hours")
    if not isinstance(hours, list) or len(hours) > HISTORY_HOURS:
        raise ValueError("invalid_origin_hours")
    cleaned = []
    seen = set()
    for hour in hours:
        at = hour["at"]
        stamp = calendar.timegm(time.strptime(at, "%Y-%m-%dT%H:%M:%S.000Z"))
        if stamp % HOUR or stamp in seen or not (int(now) // HOUR - 167) * HOUR <= stamp <= now:
            raise ValueError("invalid_origin_hour")
        seen.add(stamp)
        requests = {}
        for service in HOSTS:
            counters = hour["requests"][service]
            counts = {
                key: counters.get(key, 0) if key == "standby" else counters[key]
                for key in empty_counts()
            }
            if any(
                isinstance(v, bool)
                or not isinstance(v, (int, float))
                or not math.isfinite(v)
                or not 0 <= v <= 2**53 - 1
                for v in counts.values()
            ):
                raise ValueError("invalid_counts")
            if any(
                not isinstance(counts[key], int) for key in ("ok", "failed", "rejected", "standby")
            ):
                raise ValueError("invalid_counts")
            if counts["latency_sum_ms"] < counts["latency_max_ms"]:
                raise ValueError("invalid_latency")
            requests[service] = counts
        cleaned.append({"at": at, "requests": requests})
    return {
        "id": node,
        "state": row["state"],
        "observed_at": observed,
        "ready": row["ready"],
        "backend_version": version,
        "replication_lag_bytes": lag,
        "replica_healthy": row.get("replica_healthy")
        if isinstance(row.get("replica_healthy"), bool)
        else None,
        "hours": cleaned,
        "backup_local": backup_fields(row.get("backup_local")),
        "backup_offsite": backup_fields(row.get("backup_offsite")),
        "operations": row.get("operations", []),
    }


def merge(
    snapshot: dict[str, Any],
    origins: dict[str, Any],
    *,
    auto_failover: bool | None = None,
) -> dict[str, Any]:
    result = copy.deepcopy(snapshot)
    # Explicit deployment setting, distinct from current availability/replica health.
    result["auto_failover"] = auto_failover
    end = result["generated_at"][:13]
    for row in result["nodes"]:
        origin = origins.get(row["id"])
        if not origin:
            continue
        for field in ("state", "observed_at", "ready", "backend_version"):
            row[field] = origin[field]
        row["replica_healthy"] = origin.get("replica_healthy")
        row["replication_lag_bytes"] = origin.get("replication_lag_bytes")
        hours = {hour["at"]: hour for hour in row["hours"]}
        # Replace authoritative counters. Never sum the same remote snapshot twice.
        for hour in origin["hours"]:
            if hour["at"][:13] > end:
                continue
            target = hours.setdefault(
                hour["at"],
                {"at": hour["at"], "probes": {service: empty_counts() for service in HOSTS}},
            )
            target["requests"] = hour["requests"]
        for hour in hours.values():
            hour.setdefault("requests", {service: empty_counts() for service in HOSTS})
        row["hours"] = sorted(hours.values(), key=lambda hour: hour["at"])[-HISTORY_HOURS:]
    return result


def history_path(kind: str, phase: str) -> Path:
    suffix = ".production" if phase == "production" else ""
    return ROOT / (kind + suffix + ".sqlite")


def validate_phase(phase: str) -> None:
    production = (ROOT.parent / "PRODUCTION_DATA").is_file()
    rehearsal = (ROOT.parent / "REHEARSAL_ONLY").is_file()
    if phase == "production":
        if not production or rehearsal:
            raise RuntimeError("production_monitor_scope_required")
    elif production:
        raise RuntimeError("rehearsal_monitor_cannot_read_production")


def origin_loop(node: str, phase: str = "rehearsal") -> None:
    published: dict[str, Any] = {}
    lock = threading.Lock()

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path == "/active":
                active = False
                try:
                    validate_phase(phase)
                    guard = json.loads((ROOT.parent / "guard-status.json").read_text())
                    owner = read_json(f"http://{ADDRESSES[node]}:8008/primary")
                    ready = read_json("http://127.0.0.1:18000/ready")
                    active = (
                        guard.get("state") == "ACTIVE"
                        and 0 <= time.time() - guard.get("observed_at", 0) <= 5
                        and owner.get("role") == "primary"
                        and owner.get("state") == "running"
                        and not owner.get("watchdog_failed", False)
                        and ready.get("status") == "ready"
                        and all(
                            ready.get("dependencies", {}).get(key) is True
                            for key in ("postgresql", "valkey")
                        )
                    )
                except (OSError, ValueError, TypeError, RuntimeError):
                    pass
                self.send_response(200 if active else 503)
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(b"ready\n" if active else b"unavailable\n")
                return
            with lock:
                body = json.dumps(published).encode()
            self.send_response(200 if self.path == "/snapshot" and published else 404)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if self.path == "/snapshot":
                self.wfile.write(body)

        def log_message(self, format: str, *args: Any) -> None:
            pass

    server = http.server.ThreadingHTTPServer((ADDRESSES[node], 18091), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    history = HttpHistory(history_path("requests", phase), phase)
    logs = Path("/var/log/prettylisavpn-ha")
    if phase == "production":
        logs /= "production"
    while True:
        now = time.time()
        try:
            validate_phase(phase)
            for log in sorted(logs.glob("http-*.jsonl")):
                history.ingest(log, now)
            value = origin_sample(node, history, now)
            value["deployment_phase"] = phase
            with lock:
                published = value
            write_snapshot(ROOT / "origin.json", value)
        except Exception:
            # Retain the old timestamp on errors; do not make stale evidence fresh.
            pass
        time.sleep(10)


def edge_loop(
    phase: str = "rehearsal",
    transport: str = "https",
    auto_failover: bool | None = None,
    inventory_path: Path | None = None,
) -> None:
    history = HttpHistory(history_path("probes", phase), phase)
    reliability = ReliabilityHistory(history_path("reliability", phase))
    incidents = Incidents(ROOT / "incidents.sqlite")
    origins: dict[str, Any] = {}
    saved = ROOT / ("origins.production.json" if phase == "production" else "origins.json")
    if saved.exists():
        origins = json.loads(saved.read_text())
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
        while True:
            validate_phase(phase)
            now = time.time()
            public = executor.submit(public_probe) if phase == "production" else None
            probes = [
                executor.submit(probe, node, service, transport)
                for node in ADDRESSES
                for service in HOSTS
            ]
            reads = {
                node: executor.submit(read_json, f"http://{address}:18091/snapshot")
                for node, address in ADDRESSES.items()
            }
            for node, future in reads.items():
                try:
                    origins[node] = validated_origin(future.result(), node, time.time(), phase)
                except (OSError, ValueError, KeyError, TypeError):
                    pass
            node_probes = {}
            with history.connection:
                for future in probes:
                    observed = time.time()
                    measured = future.result()
                    if measured["ha_service"] == "api":
                        node_probes[measured["ha_node"]] = measured
                    history.record(classify_probe(measured, origins, observed), observed)
                history.connection.execute(
                    "DELETE FROM hours WHERE hour < ?", ((int(now) // HOUR - 167) * HOUR,)
                )
            # Drop expired hourly data even when an origin remains offline.
            cutoff = iso((int(now) // HOUR - 167) * HOUR)
            for row in origins.values():
                row["hours"] = [hour for hour in row["hours"] if hour["at"] >= cutoff]
            write_snapshot(saved, origins)
            published_at = time.time()
            snapshot = merge(history.snapshot(published_at), origins, auto_failover=auto_failover)
            snapshot["backup"] = backup_summary(origins, published_at, snapshot["deployment_phase"])
            snapshot["events"] = incidents.update(snapshot, published_at)
            if inventory_path is not None:
                try:
                    topology_origins = dict(origins)
                    topology_origins["edge"] = {
                        "operations": [
                            {**o, "source": origin + ":" + o["source"]}
                            for origin, value in origins.items()
                            for o in value.get("operations", [])
                            if isinstance(o, dict)
                            and o.get("key") == "etcd_10.77.29.3:2379"
                            and isinstance(o.get("source"), str)
                        ]
                    }
                    checks = list(
                        executor.map(
                            lambda check, at=published_at: public_check(check, at), PUBLIC_CHECKS
                        )
                    )
                    topology_origins["external"] = {
                        "operations": [o for rows in checks for o in rows]
                    }
                    snapshot["topology"] = attach(
                        json.loads(inventory_path.read_text()), topology_origins
                    )
                except (OSError, ValueError, TypeError):
                    pass
            if public is not None:
                reliability.record(snapshot, public.result(), time.time(), node_probes)
                snapshot["reliability"] = reliability.snapshot(time.time())
            write_snapshot(ROOT / "availability.json", snapshot)
            time.sleep(max(0.1, 15 - (time.time() - now)))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--node", choices=[*ADDRESSES, "edge", "observer"], required=True)
    parser.add_argument("--inventory", type=Path)
    parser.add_argument("--phase", choices=("rehearsal", "production"), default="rehearsal")
    parser.add_argument("--transport", choices=("https", "wireguard"), default="https")
    parser.add_argument("--auto-failover", choices=("enabled", "disabled"))
    args = parser.parse_args()
    os.umask(0o077)
    ROOT.mkdir(mode=0o700, parents=True, exist_ok=True)
    validate_phase(args.phase)
    if args.phase == "production" and args.transport != "wireguard":
        raise ValueError("production_requires_wireguard_origins")
    if args.auto_failover is not None and (
        args.node not in {"edge", "observer"} or args.phase != "production"
    ):
        raise ValueError("automation_setting_requires_production_edge")
    if args.node in {"edge", "observer"}:
        automation = None if args.auto_failover is None else args.auto_failover == "enabled"
        edge_loop(args.phase, args.transport, automation, args.inventory)
    else:
        origin_loop(args.node, args.phase)


if __name__ == "__main__":
    main()
