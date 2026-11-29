"""Private operational HTTP aggregates; no request URLs, identities or bodies stored."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sqlite3
import time
from pathlib import Path
from typing import Any

NODES = ("timeweb", "netcup")
SERVICES = ("api", "website")
SOURCES = ("requests", "probes")
HOUR = 3600
HISTORY_HOURS = 168
MAX_LINE = 16384


def iso(timestamp: float) -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(timestamp))


def empty_counts() -> dict[str, int | float]:
    return {
        "ok": 0,
        "failed": 0,
        "rejected": 0,
        "standby": 0,
        "latency_sum_ms": 0.0,
        "latency_max_ms": 0.0,
    }


def observation(value: object, now: float) -> tuple[str, str, str, int, str, float] | None:
    """Accept only bounded technical fields; never retain extra input fields."""
    if not isinstance(value, dict):
        return None
    node, service, source = (value.get(key) for key in ("ha_node", "ha_service", "ha_source"))
    if node not in NODES or service not in SERVICES or source not in SOURCES:
        return None
    timestamp, duration, status = (value.get(key) for key in ("ts", "duration", "status"))
    if isinstance(timestamp, bool) or not isinstance(timestamp, (int, float)):
        return None
    if isinstance(duration, bool) or not isinstance(duration, (int, float)):
        return None
    if not math.isfinite(timestamp) or not math.isfinite(duration):
        return None
    if (
        timestamp < (int(now) // HOUR - HISTORY_HOURS + 1) * HOUR
        or timestamp > now + 10
        or not 0 <= duration <= 300
    ):
        return None
    if status is None and source == "probes":
        outcome = "failed"  # Observer saw a transport failure, not a fabricated HTTP status.
    elif isinstance(status, bool) or not isinstance(status, int) or not 200 <= status <= 599:
        return None
    elif 200 <= status < (300 if source == "probes" else 400):
        outcome = "ok"
    elif source == "requests" and 400 <= status < 500:
        outcome = "rejected"
    else:
        outcome = "failed"
    if source == "probes" and value.get("content_ok") is not True:
        outcome = "failed"
    if (
        source == "probes"
        and service == "api"
        and status == 502
        and value.get("expected_standby") is True
    ):
        outcome = "standby"  # Confirmed inactive API, never a successful HTTP response.
    return (
        str(node),
        str(service),
        str(source),
        int(timestamp) // HOUR * HOUR,
        outcome,
        duration * 1000,
    )


class HttpHistory:
    def __init__(self, path: Path, phase: str = "rehearsal") -> None:
        if phase not in {"rehearsal", "production"}:
            raise ValueError("invalid_observation_phase")
        self.phase = phase
        self.connection = sqlite3.connect(path)
        os.chmod(path, 0o600)
        self.connection.executescript("""
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS hours (
                node TEXT NOT NULL, service TEXT NOT NULL, source TEXT NOT NULL,
                hour INTEGER NOT NULL, ok INTEGER NOT NULL DEFAULT 0,
                failed INTEGER NOT NULL DEFAULT 0, rejected INTEGER NOT NULL DEFAULT 0,
                latency_sum_ms REAL NOT NULL DEFAULT 0, latency_max_ms REAL NOT NULL DEFAULT 0,
                PRIMARY KEY (node, service, source, hour)
            );
            CREATE TABLE IF NOT EXISTS cursors (
                stream TEXT PRIMARY KEY, prefix_hash TEXT NOT NULL,
                offset INTEGER NOT NULL, updated_at REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS metadata (name TEXT PRIMARY KEY, value TEXT NOT NULL);
        """)
        saved = self.connection.execute(
            "SELECT value FROM metadata WHERE name='deployment_phase'"
        ).fetchone()
        legacy_rows = self.connection.execute("SELECT count(*) FROM hours").fetchone()[0]
        if (saved and saved[0] != phase) or (not saved and legacy_rows and phase != "rehearsal"):
            self.connection.close()
            raise ValueError("observation_database_phase_mismatch")
        self.connection.execute(
            "INSERT OR IGNORE INTO metadata VALUES ('deployment_phase', ?)", (phase,)
        )
        self.connection.commit()
        columns = {row[1] for row in self.connection.execute("PRAGMA table_info(hours)")}
        if "standby" not in columns:
            # Existing evidence is preserved; historical failures are not reclassified.
            self.connection.execute(
                "ALTER TABLE hours ADD COLUMN standby INTEGER NOT NULL DEFAULT 0"
            )
            self.connection.execute(
                "INSERT OR IGNORE INTO metadata VALUES ('role_accounting_since', ?)",
                (iso(time.time()),),
            )
            self.connection.commit()

    def close(self) -> None:
        self.connection.close()

    def record(self, value: object, now: float) -> bool:
        row = observation(value, now)
        if row is None:
            return False
        node, service, source, hour, outcome, duration = row
        self.connection.execute(
            """INSERT INTO hours
               (node,service,source,hour,ok,failed,rejected,standby,latency_sum_ms,latency_max_ms)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(node, service, source, hour) DO UPDATE SET
               ok=ok+excluded.ok, failed=failed+excluded.failed,
               rejected=rejected+excluded.rejected,
               standby=standby+excluded.standby,
               latency_sum_ms=latency_sum_ms+excluded.latency_sum_ms,
               latency_max_ms=MAX(latency_max_ms, excluded.latency_max_ms)""",
            (
                node,
                service,
                source,
                hour,
                int(outcome == "ok"),
                int(outcome == "failed"),
                int(outcome == "rejected"),
                int(outcome == "standby"),
                duration,
                duration,
            ),
        )
        return True

    def ingest(self, path: Path, now: float) -> int:
        """Commit aggregate and cursor atomically; renamed rotated files do not replay."""
        accepted = 0
        with path.open("rb") as stream, self.connection:
            self.connection.execute("BEGIN IMMEDIATE")
            stat = os.fstat(stream.fileno())
            identity = f"{stat.st_dev}:{stat.st_ino}"
            first = stream.readline(MAX_LINE + 1)
            if not first.endswith(b"\n") and len(first) <= MAX_LINE:
                return 0  # Do not consume an incomplete record.
            prefix = hashlib.sha256(first).hexdigest()
            saved = self.connection.execute(
                "SELECT prefix_hash, offset FROM cursors WHERE stream=?", (identity,)
            ).fetchone()
            offset = saved[1] if saved and saved[0] == prefix and saved[1] <= stat.st_size else 0
            stream.seek(offset)
            while True:
                start = stream.tell()
                line = stream.readline(MAX_LINE + 1)
                if not line:
                    break
                if len(line) > MAX_LINE:
                    # Discard this oversized record in bounded chunks without persisting it.
                    while line and not line.endswith(b"\n"):
                        line = stream.readline(MAX_LINE + 1)
                    if not line:
                        stream.seek(start)
                        break
                    continue
                if not line.endswith(b"\n"):
                    stream.seek(start)
                    break
                try:
                    value = json.loads(line)
                except (ValueError, UnicodeDecodeError):
                    continue
                accepted += self.record(value, now)
            self.connection.execute(
                "INSERT OR REPLACE INTO cursors VALUES (?, ?, ?, ?)",
                (identity, prefix, stream.tell(), now),
            )
            self.connection.execute(
                "DELETE FROM hours WHERE hour < ?", ((int(now) // HOUR - HISTORY_HOURS + 1) * HOUR,)
            )
            self.connection.execute("DELETE FROM cursors WHERE updated_at < ?", (now - 8 * 86400,))
        return accepted

    def snapshot(self, now: float) -> dict[str, Any]:
        """HTTP evidence alone cannot establish writer authority, backups or readiness."""
        nodes: list[dict[str, Any]] = []
        for node, name, role in (
            ("timeweb", "Timeweb", "PRIMARY"),
            ("netcup", "Netcup", "RESERVE"),
        ):
            hours: dict[int, dict[str, Any]] = {}
            for (
                service,
                source,
                hour,
                ok,
                failed,
                rejected,
                standby,
                total,
                maximum,
            ) in self.connection.execute(
                "SELECT service,source,hour,ok,failed,rejected,standby,"
                "latency_sum_ms,latency_max_ms "
                "FROM hours WHERE node=? AND hour BETWEEN ? AND ? ORDER BY hour",
                (node, (int(now) // HOUR - HISTORY_HOURS + 1) * HOUR, int(now) // HOUR * HOUR),
            ):
                if hour not in hours:
                    hours[hour] = {
                        "at": iso(hour),
                        **{
                            kind: {service_id: empty_counts() for service_id in SERVICES}
                            for kind in SOURCES
                        },
                    }
                hours[hour][source][service] = {
                    "ok": ok,
                    "failed": failed,
                    "rejected": rejected,
                    "standby": standby,
                    "latency_sum_ms": total,
                    "latency_max_ms": maximum,
                }
            nodes.append(
                {
                    "id": node,
                    "name": name,
                    "preferred_role": role,
                    "state": "UNKNOWN",
                    "observed_at": None,
                    "backend_version": None,
                    "ready": None,
                    "replication_lag_bytes": None,
                    "hours": list(hours.values()),
                }
            )
        return {
            "schema_version": 1,
            "deployment_phase": self.phase,
            "generated_at": iso(now),
            "auto_failover": None,
            "role_accounting_since": next(
                (
                    row[0]
                    for row in self.connection.execute(
                        "SELECT value FROM metadata WHERE name='role_accounting_since'"
                    )
                ),
                None,
            ),
            "backup": {"state": "UNKNOWN", "last_success_at": None},
            "nodes": nodes,
            "events": [],
        }


def write_snapshot(path: Path, value: dict[str, Any]) -> None:
    temporary = path.with_suffix(path.suffix + ".tmp")
    with temporary.open("w", encoding="utf-8") as stream:
        os.chmod(temporary, 0o600)
        json.dump(value, stream, separators=(",", ":"), allow_nan=False)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, path)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, required=True)
    parser.add_argument("--log", type=Path, action="append", default=[])
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    os.umask(0o077)
    history = HttpHistory(args.database)
    try:
        now = time.time()
        for path in args.log:
            history.ingest(path, now)
        write_snapshot(args.output, history.snapshot(now))
    finally:
        history.close()


if __name__ == "__main__":
    main()
