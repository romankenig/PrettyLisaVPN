"""Durable time-based availability. Operational SQLite only; no business data."""

from __future__ import annotations

import http.client
import json
import math
import sqlite3
import time
from pathlib import Path
from typing import Any

from http_probe import MAX_BODY, content_valid
from incidents import epoch

DAY = 86400
TTL = 30
STREAMS = ("service", "timeweb", "netcup", "protection")
STATES = ("UP", "ACTIVE", "STANDBY", "DOWN", "DEGRADED", "UNKNOWN")
BOUNDS = (25, 50, 100, 200, 400, 800, 1500, 3000, 6000, 15000)


def public_probe() -> dict[str, Any]:
    """Ordinary DNS + verified HTTPS; no redirects, credentials or side effects."""
    started = time.monotonic()
    connection = http.client.HTTPSConnection("api.prettylisavpn.com", timeout=4)
    status = None
    valid = False
    try:
        connection.request(
            "GET",
            "/ready",
            headers={"Connection": "close", "User-Agent": "PrettyLisaVPN-Availability/2"},
        )
        response = connection.getresponse()
        status = response.status
        valid = content_valid(
            "api", status, response.read(MAX_BODY + 1), response.getheader("Content-Type", "")
        )
    except (OSError, http.client.HTTPException, ValueError):
        pass
    finally:
        connection.close()
    return {"ok": valid, "status": status, "ms": (time.monotonic() - started) * 1000}


def states(
    snapshot: dict[str, Any],
    probe: dict[str, Any],
    now: float,
    node_probes: dict[str, Any] | None = None,
) -> dict[str, str]:
    result = {"service": "UP" if probe["ok"] else "DOWN"}
    for node in snapshot["nodes"]:
        fresh = 0 <= now - epoch(node.get("observed_at")) <= TTL
        state = node.get("state")
        result[node["id"]] = (
            "DOWN"
            if not fresh
            and node_probes
            and node["id"] in node_probes
            and node_probes[node["id"]]["status"] is None
            else "UNKNOWN"
            if not fresh
            else "DOWN"
            if state == "ACTIVE"
            and node_probes
            and node["id"] in node_probes
            and not node_probes[node["id"]].get("content_ok", False)
            else "ACTIVE"
            if state == "ACTIVE" and node.get("ready") is True
            else "STANDBY"
            if state == "STANDBY" and node.get("replica_healthy") is True
            else "DEGRADED"
            if state == "STANDBY"
            else "DOWN"
            if state == "UNAVAILABLE"
            else "UNKNOWN"
        )
    node_states = [result.get(n, "UNKNOWN") for n in ("timeweb", "netcup")]
    result["protection"] = (
        "UP"
        if sorted(node_states) == ["ACTIVE", "STANDBY"]
        else "UNKNOWN"
        if "UNKNOWN" in node_states
        else "DOWN"
    )
    return result


def quantile(histogram: list[int], fraction: float) -> int | None:
    total = sum(histogram)
    if not total:
        return None
    target = math.ceil(total * fraction)
    count = 0
    for bound, amount in zip(BOUNDS, histogram, strict=True):
        count += amount
        if count >= target:
            return bound
    return None


class ReliabilityHistory:
    def __init__(self, path: Path) -> None:
        self.db = sqlite3.connect(path)
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS intervals
                (stream TEXT, start REAL, end REAL, state TEXT, PRIMARY KEY(stream,start));
            CREATE INDEX IF NOT EXISTS interval_end ON intervals(end);
            CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
            CREATE TABLE IF NOT EXISTS events
                (at REAL, kind TEXT, source TEXT, target TEXT, PRIMARY KEY(at,kind,source,target));
            CREATE TABLE IF NOT EXISTS hours (at INTEGER PRIMARY KEY, payload TEXT);
            CREATE TABLE IF NOT EXISTS days
                (at INTEGER, stream TEXT, state TEXT, seconds REAL, PRIMARY KEY(at,stream,state));
        """)

    def _meta(self, key: str, default: Any = None) -> Any:
        row = self.db.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
        return json.loads(row[0]) if row else default

    def _set(self, key: str, value: Any) -> None:
        self.db.execute("INSERT OR REPLACE INTO meta VALUES (?,?)", (key, json.dumps(value)))

    def _interval(self, stream: str, start: float, end: float, state: str) -> None:
        if end <= start:
            return
        previous = self.db.execute(
            "SELECT start,end,state FROM intervals WHERE stream=? ORDER BY start DESC LIMIT 1",
            (stream,),
        ).fetchone()
        if previous and previous[1] == start and previous[2] == state:
            self.db.execute(
                "UPDATE intervals SET end=? WHERE stream=? AND start=?", (end, stream, previous[0])
            )
        else:
            self.db.execute("INSERT INTO intervals VALUES (?,?,?,?)", (stream, start, end, state))
        # Moscow calendar day, retained independently of 90-day detail.
        cursor = start
        while cursor < end:
            day = int((cursor + 10800) // DAY) * DAY - 10800
            stop = min(end, day + DAY)
            self.db.execute(
                "INSERT INTO days VALUES (?,?,?,?) ON CONFLICT(at,stream,state) "
                "DO UPDATE SET seconds=seconds+excluded.seconds",
                (day, stream, state, stop - cursor),
            )
            cursor = stop

    def record(
        self,
        snapshot: dict[str, Any],
        probe: dict[str, Any],
        now: float,
        node_probes: dict[str, Any] | None = None,
    ) -> None:
        if not math.isfinite(now) or now <= 0:
            raise ValueError("invalid_observation_time")
        current = states(snapshot, probe, now, node_probes)
        with self.db:
            prior = self._meta("last")
            if prior and now <= prior["at"]:
                return  # Idempotent replay / wall clock rollback.
            if prior:
                end = min(now, prior["at"] + TTL)
                for stream in STREAMS:
                    self._interval(stream, prior["at"], end, prior["states"][stream])
                    self._interval(stream, end, now, "UNKNOWN")
            if self._meta("since") is None:
                self._set("since", now)
            active = [n for n in ("timeweb", "netcup") if current[n] == "ACTIVE"]
            previous_active = self._meta("active")
            if len(active) == 1:
                if previous_active and previous_active != active[0]:
                    self.db.execute(
                        "INSERT OR IGNORE INTO events VALUES (?,?,?,?)",
                        (now, "ROLE_CHANGE", previous_active, active[0]),
                    )
                self._set("active", active[0])
            for node in snapshot["nodes"]:
                version = node.get("backend_version")
                if current[node["id"]] == "ACTIVE" and isinstance(version, str):
                    previous = self._meta("version_" + node["id"])
                    if previous and previous != version:
                        self.db.execute(
                            "INSERT OR IGNORE INTO events VALUES (?,?,?,?)",
                            (now, "VERSION_CHANGE", node["id"], version[:160]),
                        )
                    self._set("version_" + node["id"], version)
            hour = int(now // 3600) * 3600
            row = self.db.execute("SELECT payload FROM hours WHERE at=?", (hour,)).fetchone()
            bucket: dict[str, Any] = (
                json.loads(row[0])
                if row
                else {
                    "checks": 0,
                    "failed": 0,
                    "http5xx": 0,
                    "http4xx": 0,
                    "transport": 0,
                    "histogram": [0] * len(BOUNDS),
                    "lag": {"timeweb": None, "netcup": None},
                }
            )
            bucket["checks"] += 1
            bucket["failed"] += int(not probe["ok"])
            status = probe.get("status")
            bucket["transport"] += int(status is None)
            bucket["http5xx"] += int(isinstance(status, int) and status >= 500)
            bucket["http4xx"] += int(isinstance(status, int) and 400 <= status < 500)
            if probe["ok"]:
                ms = probe["ms"]
                if (
                    not isinstance(ms, (float, int))
                    or not math.isfinite(ms)
                    or not 0 <= ms <= BOUNDS[-1]
                ):
                    raise ValueError("invalid_probe_duration")
                index = next(i for i, bound in enumerate(BOUNDS) if ms <= bound)
                bucket["histogram"][index] += 1
            for node in snapshot["nodes"]:
                lag = node.get("replication_lag_bytes")
                if current[node["id"]] in {"STANDBY", "DEGRADED"} and type(lag) is int and lag >= 0:
                    old = bucket["lag"][node["id"]]
                    bucket["lag"][node["id"]] = max(lag, old or 0)
            self.db.execute("INSERT OR REPLACE INTO hours VALUES (?,?)", (hour, json.dumps(bucket)))
            self._set("last", {"at": now, "states": current})
            self.db.execute("DELETE FROM intervals WHERE end < ?", (now - 90 * DAY,))
            self.db.execute("DELETE FROM hours WHERE at < ?", (now - 90 * DAY,))
            self.db.execute("DELETE FROM events WHERE at < ?", (now - 365 * DAY,))
            self.db.execute("DELETE FROM days WHERE at < ?", (now - 365 * DAY,))

    def snapshot(self, now: float) -> dict[str, Any]:
        start = now - 90 * DAY
        intervals = {
            s: [
                [max(a, start), b, state]
                for a, b, state in self.db.execute(
                    "SELECT start,end,state FROM intervals WHERE stream=? AND end>? ORDER BY start",
                    (s, start),
                )
            ]
            for s in STREAMS
        }
        prior = self._meta("last")
        if prior and now > prior["at"]:
            for stream in STREAMS:
                stop = min(now, prior["at"] + TTL)
                intervals[stream].append([prior["at"], stop, prior["states"][stream]])
                if stop < now:
                    intervals[stream].append([stop, now, "UNKNOWN"])
        hours = []
        for at, payload in self.db.execute("SELECT at,payload FROM hours ORDER BY at"):
            value = json.loads(payload)
            hist = value.pop("histogram")
            hours.append(
                {"at": at, **value, "p50": quantile(hist, 0.5), "p95": quantile(hist, 0.95)}
            )
        return {
            "schema": 1,
            "since": self._meta("since"),
            "generated_at": now,
            "cadence_seconds": 15,
            "max_hold_seconds": TTL,
            "intervals": intervals,
            "hours": hours,
            "events": [
                {"at": at, "kind": kind, "source": source, "target": target}
                for at, kind, source, target in self.db.execute("SELECT * FROM events ORDER BY at")
            ],
            "days": [
                {"at": at, "stream": stream, "state": state, "seconds": seconds}
                for at, stream, state, seconds in self.db.execute(
                    "SELECT * FROM days ORDER BY at,stream,state"
                )
            ],
        }
