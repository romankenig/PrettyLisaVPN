"""Pull and verify encrypted backups from the other provider with a read-only key."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import time
from pathlib import Path
from typing import Any

from backup_scope import database, validate
from http_history import iso, write_snapshot

ROOT = Path("/opt/prettylisavpn-ha")
HOSTS = {"timeweb": "72.56.83.148", "netcup": "62.83.149.83"}
IDENTIFIER = re.compile(r"[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}")
FILES = {"postgres.dump.age", "valkey.rdb.age"}


def retention_keep(names: list[str]) -> set[str]:
    """Keep 24 newest hourly copies plus the newest copy on seven recent dates."""
    ordered = sorted(name for name in names if IDENTIFIER.fullmatch(name))
    keep = set(ordered[-24:])
    dates: dict[str, str] = {}
    for name in ordered:
        dates[name[:8]] = name
    keep.update(list(dates.values())[-7:])
    return keep


def prune(directory: Path) -> None:
    candidates = [path for path in directory.iterdir() if IDENTIFIER.fullmatch(path.name)]
    keep = retention_keep([path.name for path in candidates])
    for path in candidates:
        if path.name in keep or path.is_symlink() or not path.is_dir():
            continue
        # Never recursively delete unknown content or follow a link.
        files = list(path.iterdir())
        if {file.name for file in files} != FILES | {"manifest.json"}:
            continue
        if any(file.is_symlink() or not file.is_file() for file in files):
            continue
        for file in files:
            file.unlink()
        path.rmdir()


def verify(directory: Path, node: str, phase: str = "rehearsal") -> dict[str, Any]:
    expected_database = database(phase)
    if directory.is_symlink() or not IDENTIFIER.fullmatch(directory.name):
        raise ValueError("invalid_backup_directory")
    manifest_path = directory / "manifest.json"
    if manifest_path.is_symlink() or manifest_path.stat().st_size > 16384:
        raise ValueError("invalid_backup_manifest")
    value = json.loads(manifest_path.read_text())
    if (
        value.get("schema_version") != 1
        or value.get("id") != directory.name
        or value.get("node") != node
        or value.get("deployment_phase") != phase
        or value.get("database") != expected_database
        or set(value.get("files", {})) != FILES
    ):
        raise ValueError("invalid_backup_manifest")
    for name in FILES:
        path = directory / name
        expected = value["files"][name]
        if path.is_symlink() or not path.is_file() or path.stat().st_size != expected["bytes"]:
            raise ValueError("backup_size_mismatch")
        with path.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if digest != expected["sha256"]:
            raise ValueError("backup_digest_mismatch")
    return dict(value)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--node", choices=HOSTS, required=True)
    args = parser.parse_args()
    os.umask(0o077)
    config = json.loads((ROOT / "backup.json").read_text())
    phase = config.get("deployment_phase", "rehearsal")
    validate(ROOT, phase)
    peer = next(node for node in HOSTS if node != args.node)
    directory = ROOT / "backups" / "offsite" / peer
    directory.mkdir(parents=True, mode=0o700, exist_ok=True)
    status = ROOT / "backups" / "offsite-status.json"
    try:
        subprocess.run(
            [
                "rsync",
                "-rt",
                "--safe-links",
                "--no-links",
                "--timeout=30",
                "--max-size=2G",
                "-e",
                "ssh -i /etc/prettylisavpn-ha-backup/key "
                "-o UserKnownHostsFile=/etc/prettylisavpn-ha-backup/known_hosts "
                "-o StrictHostKeyChecking=yes -o BatchMode=yes -o ConnectTimeout=5",
                "root@" + HOSTS[peer] + ":./",
                str(directory) + "/",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=240,
            check=True,
        )
        candidates = sorted(p for p in directory.iterdir() if IDENTIFIER.fullmatch(p.name))
        if not candidates:
            write_snapshot(
                status, {"state": "EMPTY", "source_node": peer, "observed_at": iso(time.time())}
            )
            return  # The peer may never have been a writer; do not invent a backup.
        manifest = verify(candidates[-1], peer, phase)
        write_snapshot(
            status,
            {
                "state": "VERIFIED",
                "source_node": peer,
                "stored_on": args.node,
                "id": manifest["id"],
                "created_at": manifest["created_at"],
                "verified_at": iso(time.time()),
                "deployment_phase": phase,
            },
        )
        prune(directory)
    except Exception:
        write_snapshot(
            status, {"state": "FAILED", "source_node": peer, "observed_at": iso(time.time())}
        )
        raise SystemExit("offsite_backup_verification_failed") from None


if __name__ == "__main__":
    main()
