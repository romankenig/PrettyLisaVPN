"""Export live observation databases using SQLite backup, never raw WAL copies.

Run on the current observer into a new private directory, then transfer the
result over authenticated SSH. This is observation history, not business data.
Existing A/B request histories and destination files must never be replaced.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

DATABASES = ("probes.production.sqlite", "incidents.sqlite")


def export(source: Path, destination: Path) -> dict[str, Any]:
    # Validate all inputs before creating the export directory.
    for name in DATABASES:
        if not (source / name).is_file() or (source / name).is_symlink():
            raise ValueError("history_source_missing")
    origins = json.loads((source / "origins.production.json").read_bytes())
    if not isinstance(origins, dict) or set(origins) != {"timeweb", "netcup"}:
        raise ValueError("invalid_origin_history")
    # validated_origin stores cleaned node rows, not their transport envelope.
    # Production ownership therefore comes from the probe database metadata;
    # never invent or rewrite a phase/timestamp inside historical node rows.
    if any(
        not isinstance(row, dict)
        or row.get("id") != node
        or row.get("deployment_phase", "production") != "production"
        for node, row in origins.items()
    ):
        raise ValueError("history_phase_mismatch")
    with sqlite3.connect(
        (source / DATABASES[0]).resolve().as_uri() + "?mode=ro", uri=True
    ) as probes:
        phase = probes.execute(
            "SELECT value FROM metadata WHERE name='deployment_phase'"
        ).fetchone()
        if phase != ("production",):
            raise ValueError("history_phase_mismatch")
    destination.mkdir(mode=0o700)  # Fail on existing destinations, including symlinks.
    proof: dict[str, Any] = {
        "exported_at": datetime.now(UTC).isoformat(),
        "deployment_phase": "production",
        "files": {},
    }
    for name in DATABASES:
        with sqlite3.connect((source / name).resolve().as_uri() + "?mode=ro", uri=True) as old:
            with sqlite3.connect(destination / name) as new:
                old.backup(new)
                if new.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                    raise ValueError("history_integrity_failed")
        os.chmod(destination / name, 0o600)
    (destination / "origins.production.json").write_text(json.dumps(origins, allow_nan=False))
    for name in (*DATABASES, "origins.production.json"):
        os.chmod(destination / name, 0o600)
        proof["files"][name] = hashlib.sha256((destination / name).read_bytes()).hexdigest()
    (destination / "seed-manifest.json").write_text(json.dumps(proof, indent=2))
    os.chmod(destination / "seed-manifest.json", 0o600)
    return proof


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--destination", type=Path, required=True)
    args = parser.parse_args()
    os.umask(0o077)
    print(json.dumps(export(args.source, args.destination)))


if __name__ == "__main__":
    main()
