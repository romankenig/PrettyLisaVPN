"""Durable technical HA incident history and a separate SMTP delivery queue."""

from __future__ import annotations

import argparse
import json
import os
import smtplib
import socket
import sqlite3
import ssl
import time
from contextlib import closing
from datetime import datetime
from email.message import EmailMessage
from pathlib import Path
from typing import Any
from uuid import uuid4

from http_history import iso


class TunnelSMTP(smtplib.SMTP_SSL):
    """SMTP TLS keeps its original certificate name over a fixed loopback SSH tunnel."""

    def __init__(
        self,
        host: str = "",
        port: int = 465,
        *,
        timeout: float = 10,
        context: ssl.SSLContext,
        tunnel_hosts: list[str] | None = None,
    ) -> None:
        self.tunnel_hosts = tunnel_hosts or ["127.0.0.1"]
        if any(
            address not in {"127.0.0.1", "10.77.29.1", "10.77.29.2"}
            for address in self.tunnel_hosts
        ):
            raise ValueError("invalid_mail_tunnel")
        super().__init__(host, port, timeout=timeout, context=context)

    def _get_socket(self, host: str, port: int, timeout: float | None) -> ssl.SSLSocket:
        for address in self.tunnel_hosts:
            connection = None
            try:
                connection = socket.create_connection((address, 1465), timeout=3)
                connection.settimeout(timeout)
                return self.context.wrap_socket(connection, server_hostname=host)
            except OSError:
                if connection is not None:
                    connection.close()
                continue
        raise OSError("mail_tunnel_unavailable")


def epoch(value: object) -> float:
    if not isinstance(value, str):
        return 0
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0


def backup_summary(origins: dict[str, Any], now: float, phase: str = "rehearsal") -> dict[str, Any]:
    active = [
        node
        for node, row in origins.items()
        if row.get("state") == "ACTIVE" and 0 <= now - epoch(row.get("observed_at")) <= 30
    ]
    result: dict[str, Any] = {"state": "UNKNOWN", "last_success_at": None}
    if len(active) != 1:
        return result
    writer = active[0]
    for node, row in origins.items():
        if node == writer or not 0 <= now - epoch(row.get("observed_at")) <= 30:
            continue
        copy = row.get("backup_offsite", {})
        if (
            copy.get("deployment_phase", "rehearsal") == phase
            and copy.get("source_node") == writer
            and copy.get("state") == "VERIFIED"
            and now - epoch(copy.get("verified_at")) > 600
        ):
            result["state"] = "FAILED"
        if (
            copy.get("state") == "VERIFIED"
            and copy.get("deployment_phase", "rehearsal") == phase
            and copy.get("source_node") == writer
            and 0 <= now - epoch(copy.get("verified_at")) <= 600
        ):
            age = now - epoch(copy.get("created_at"))
            if age >= 0:
                result = {
                    "state": "OK" if age <= 7200 else "FAILED",
                    "last_success_at": copy["created_at"],
                }
    local = origins[writer].get("backup_local", {})
    if local.get("state") == "FAILED" and local.get("deployment_phase", "rehearsal") == phase:
        result["state"] = "FAILED"
    return result


class Incidents:
    def __init__(self, path: Path) -> None:
        self.db = sqlite3.connect(path)
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
        )
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, at TEXT NOT NULL, "
            "kind TEXT NOT NULL, node TEXT, phase TEXT NOT NULL, sent_at TEXT)"
        )

    def update(self, snapshot: dict[str, Any], now: float) -> list[dict[str, Any]]:
        with self.db:
            phase = snapshot["deployment_phase"]
            if phase not in {"rehearsal", "production"}:
                raise ValueError("invalid_incident_phase")
            prefix = phase + ":"
            saved = dict(self.db.execute("SELECT key,value FROM state"))
            state = {
                key[len(prefix) :]: value for key, value in saved.items() if key.startswith(prefix)
            }
            if not state and phase == "rehearsal":
                state = {key: value for key, value in saved.items() if ":" not in key}

            def event(kind: str, node: str | None) -> None:
                self.db.execute(
                    "INSERT INTO events VALUES(?,?,?,?,?,NULL)",
                    (str(uuid4()), iso(now), kind, node, snapshot["deployment_phase"]),
                )

            active = []
            for row in snapshot["nodes"]:
                node = row["id"]
                available = 0 <= now - epoch(row.get("observed_at")) <= 30 and row.get("state") in {
                    "ACTIVE",
                    "STANDBY",
                }
                if row.get("state") == "STANDBY" and row.get("replica_healthy") is not True:
                    available = False
                value = "UP" if available else "DOWN"
                before = state.get(node)
                pending_key = node + "_pending"
                count_key = node + "_count"
                count = int(state.get(count_key, "0")) + 1 if state.get(pending_key) == value else 1
                state[pending_key], state[count_key] = value, str(min(count, 3))
                if before != value and count < 3:
                    continue
                if before != value and (before is not None or value == "DOWN"):
                    event("RECOVERED" if available else "NODE_UNAVAILABLE", node)
                state[node] = value
                if available and row["state"] == "ACTIVE" and row.get("ready") is True:
                    active.append(node)
            if len(active) == 1:
                if state.get("writer") and state["writer"] != active[0]:
                    event("FAILOVER", active[0])
                state["writer"] = active[0]
            backup = snapshot["backup"]["state"]
            if backup in {"OK", "FAILED"} and state.get("backup") != backup:
                event("BACKUP_OK" if backup == "OK" else "BACKUP_FAILED", None)
                state["backup"] = backup
            for key, value in state.items():
                self.db.execute(
                    "INSERT INTO state VALUES(?,?) ON CONFLICT(key) "
                    "DO UPDATE SET value=excluded.value",
                    (prefix + key, value),
                )
            self.db.execute(
                "DELETE FROM events WHERE at < ? AND sent_at IS NOT NULL", (iso(now - 7 * 86400),)
            )
        return [
            {"at": at, "kind": kind, "node_id": node}
            for at, kind, node in self.db.execute(
                "SELECT at,kind,node FROM events WHERE phase=? ORDER BY at DESC,id DESC LIMIT 100",
                (phase,),
            )
        ]


def deliver(db: sqlite3.Connection, config: dict[str, Any]) -> bool:
    row = db.execute(
        "SELECT id,at,kind,node,phase FROM events WHERE sent_at IS NULL ORDER BY at,id LIMIT 1"
    ).fetchone()
    if not row:
        return False
    event_id, at, kind, node, phase = row
    if config["port"] not in (465, 587) or config["recipient"] != "help@prettylisavpn.com":
        raise ValueError("invalid_alert_transport")
    if config.get("local_ssh_tunnel") is True and config["port"] != 465:
        raise ValueError("tunnel_requires_implicit_tls")
    message = EmailMessage()
    message["From"] = config["sender"]
    message["To"] = config["recipient"]
    message["Subject"] = f"PrettyLisaVPN [{phase}] {kind}"
    message["Message-ID"] = f"<ha-{event_id}@prettylisavpn.com>"
    message.set_content(
        f"Environment: {phase}\nEvent: {kind}\nNode: {node or 'cluster'}\nUTC: {at}\n"
        "Dashboard: https://api.prettylisavpn.com/dashboard/backend-availability\n"
    )
    context = ssl.create_default_context()
    connection = (
        TunnelSMTP(
            config["host"],
            465,
            timeout=10,
            context=context,
            tunnel_hosts=config.get("ssh_tunnel_hosts"),
        )
        if config.get("local_ssh_tunnel") is True
        else smtplib.SMTP_SSL(config["host"], config["port"], timeout=10, context=context)
        if config["port"] == 465
        else smtplib.SMTP(config["host"], config["port"], timeout=10)
    )
    with connection as smtp:
        if config["port"] == 587:
            smtp.starttls(context=context)
        smtp.login(config["username"], config["password"])
        if smtp.send_message(message):
            raise RuntimeError("alert_recipient_rejected")
    with db:
        db.execute("UPDATE events SET sent_at=? WHERE id=?", (iso(time.time()), event_id))
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    args = parser.parse_args()
    os.umask(0o077)
    config = json.loads(args.config.read_text())
    while True:
        try:
            with closing(
                sqlite3.connect("/opt/prettylisavpn-ha/monitoring/incidents.sqlite")
            ) as db:
                deliver(db, config)
        except Exception:
            # Retry the same durable event/Message-ID. Never log SMTP credentials.
            print(json.dumps({"alert_delivery": "retry_pending"}), flush=True)
        time.sleep(30)


if __name__ == "__main__":
    main()
