"""Encrypted explicitly scoped database backups; no bootstrap or plaintext dump."""

from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import os
import re
import shutil
import subprocess
import time
from pathlib import Path
from uuid import uuid4

from backup_copy import prune
from backup_scope import validate
from http_history import iso, write_snapshot
from node_guard import NODES, Runtime, primary

ROOT = Path("/opt/prettylisavpn-ha")


def encrypt_command(command: list[str], output: Path, recipient: str) -> None:
    """Pipe a dump directly into authenticated age encryption, checking both exits."""
    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as source:
        try:
            result = subprocess.run(
                ["age", "-r", recipient, "-o", str(output)],
                stdin=source.stdout,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=180,
                check=False,
            )
            if source.stdout:
                source.stdout.close()
            if source.wait(timeout=10) or result.returncode:
                raise RuntimeError("backup_encryption_failed")
        finally:
            if source.poll() is None:
                source.kill()
                source.wait()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    args = parser.parse_args()
    os.umask(0o077)
    config = json.loads(args.config.read_text())
    node, recipient = config["node"], config["recipient"]
    if node not in NODES or not re.fullmatch(r"age1[0-9a-z]{58}", recipient):
        raise ValueError("invalid_backup_configuration")
    phase = config.get("deployment_phase", "rehearsal")
    database = validate(ROOT, phase)
    directory = ROOT / "backups"
    directory.mkdir(mode=0o700, exist_ok=True)
    (directory / "completed").mkdir(mode=0o700, exist_ok=True)
    with (directory / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if not primary(NODES[node]):
            return
        stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime()) + "-" + uuid4().hex[:8]
        stage = directory / ("pending-" + stamp)
        stage.mkdir(mode=0o700)
        try:
            if shutil.disk_usage(directory).free < 2 * 1024**3:
                raise RuntimeError("backup_disk_reserve_required")
            encrypt_command(
                [
                    "docker",
                    "exec",
                    "--user",
                    "999:999",
                    "prettylisavpn-ha-data-postgres-1",
                    "pg_dump",
                    "-h",
                    "/var/lib/postgresql/data",
                    "-U",
                    "postgres",
                    "--format=custom",
                    "--no-owner",
                    "--no-acl",
                    database,
                ],
                stage / "postgres.dump.age",
                recipient,
            )
            guard = json.loads((ROOT / "guard.json").read_text())
            runtime = Runtime(guard["valkey_admin_password"], NODES[node])
            if runtime.info().get("role") != "master":
                raise RuntimeError("cache_authority_missing")
            started = int(time.time())
            runtime.valkey("BGSAVE")
            deadline = time.monotonic() + 20
            while True:
                info = dict(
                    line.split(":", 1)
                    for line in str(runtime.valkey("INFO", "persistence")).splitlines()
                    if ":" in line
                )
                if (
                    info.get("rdb_bgsave_in_progress") == "0"
                    and info.get("rdb_last_bgsave_status") == "ok"
                    and int(info.get("rdb_last_save_time", "0")) >= started
                ):
                    break
                if time.monotonic() >= deadline:
                    raise RuntimeError("cache_snapshot_timeout")
                time.sleep(0.2)
            encrypt_command(
                ["cat", str(ROOT / "data/valkey-data/dump.rdb")],
                stage / "valkey.rdb.age",
                recipient,
            )
            if not primary(NODES[node]):
                raise RuntimeError("backup_authority_changed")
            files = {}
            for name in ("postgres.dump.age", "valkey.rdb.age"):
                path = stage / name
                with path.open("rb") as stream:
                    digest = hashlib.file_digest(stream, "sha256").hexdigest()
                files[name] = {"sha256": digest, "bytes": path.stat().st_size}
            manifest = {
                "schema_version": 1,
                "deployment_phase": phase,
                "id": stamp,
                "node": node,
                "created_at": iso(time.time()),
                "database": database,
                "files": files,
            }
            write_snapshot(stage / "manifest.json", manifest)
            stage.rename(directory / "completed" / stamp)
            write_snapshot(directory / "latest.json", manifest)
            write_snapshot(
                directory / "status.json",
                {
                    "state": "CREATED",
                    "last_success_at": manifest["created_at"],
                    "id": stamp,
                    "deployment_phase": phase,
                },
            )
            prune(directory / "completed")
            print(json.dumps({"created": stamp, "node": node, "encrypted": True}))
        except Exception:
            previous = {}
            if (directory / "status.json").exists():
                previous = json.loads((directory / "status.json").read_text())
            write_snapshot(
                directory / "status.json",
                {
                    "state": "FAILED",
                    "last_success_at": previous.get("last_success_at")
                    if previous.get("deployment_phase") == phase
                    else None,
                    "deployment_phase": phase,
                },
            )
            raise SystemExit("database_backup_failed") from None


if __name__ == "__main__":
    main()
