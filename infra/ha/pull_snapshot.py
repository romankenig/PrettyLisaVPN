"""Publish an authenticated edge snapshot into the existing private dashboard."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
from pathlib import Path
from typing import Any

ROOT = Path("/etc/prettylisavpn-ha-monitor-consumer")
OUTPUT = Path("/opt/prettylisavpn/secrets/dashboard/ha-monitoring/availability.json")


def validate(raw: bytes) -> dict[str, Any]:
    if len(raw) > 16777216:
        raise ValueError("oversized_snapshot")
    value = json.loads(raw)
    if not isinstance(value, dict) or value.get("schema_version") != 1:
        raise ValueError("invalid_snapshot")
    if value.get("deployment_phase") not in {"rehearsal", "production"}:
        raise ValueError("unconfirmed_deployment_phase")
    nodes = value.get("nodes")
    if not isinstance(nodes, list) or len(nodes) != 2:
        raise ValueError("invalid_nodes")
    if {node.get("id") for node in nodes} != {"timeweb", "netcup"}:
        raise ValueError("invalid_nodes")
    for node in nodes:
        if not isinstance(node.get("hours"), list) or len(node["hours"]) > 168:
            raise ValueError("invalid_history")
    # Reject JSON non-finite extensions before publishing. Detailed data contracts
    # are also checked by the dashboard; malformed data cannot become green.
    json.dumps(value, allow_nan=False)
    return value


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local-snapshot", type=Path)
    parser.add_argument("--independent-history", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    if args.local_snapshot:
        value = validate(args.local_snapshot.read_bytes())
        if args.independent_history:
            attach_independent_history(value)
        publish(value)
        return
    publish(fetch_snapshot())


def fetch_snapshot() -> dict[str, Any]:
    result = subprocess.run(
        [
            "ssh",
            "-T",
            "-i",
            str(ROOT / "key"),
            "-o",
            "BatchMode=yes",
            "-o",
            "StrictHostKeyChecking=yes",
            "-o",
            f"UserKnownHostsFile={ROOT / 'known_hosts'}",
            "-o",
            "ConnectTimeout=5",
            "root@130.0.234.51",
            "snapshot",
        ],
        capture_output=True,
        timeout=8,
        check=False,
    )
    if result.returncode:
        raise RuntimeError("monitor_snapshot_unavailable")
    return validate(result.stdout)


def attach_independent_history(value: dict[str, Any]) -> None:
    # Never substitute local observations for the canonical independent observer.
    value.pop("reliability", None)
    try:
        remote = fetch_snapshot()
        if remote.get("deployment_phase") != value.get("deployment_phase"):
            raise ValueError("history_phase_mismatch")
        history = remote.get("reliability")
        if not isinstance(history, dict) or history.get("schema") != 1:
            raise ValueError("history_unavailable")
        value["reliability"] = history
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
        if OUTPUT.exists():
            cached = validate(OUTPUT.read_bytes()).get("reliability")
            if isinstance(cached, dict):
                value["reliability"] = cached  # Preserve original age and gaps.


def publish(value: dict[str, Any]) -> None:
    OUTPUT.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temporary = OUTPUT.with_suffix(".next")
    with temporary.open("w") as stream:
        json.dump(value, stream, allow_nan=False, separators=(",", ":"))
        stream.flush()
        os.fsync(stream.fileno())
    temporary.replace(OUTPUT)


if __name__ == "__main__":
    main()
