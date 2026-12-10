"""Validate on both nodes, then reuse existing per-node atomic publishers.

No distributed atomicity is claimed: a failed second promotion leaves a visible
mismatch, fails the playbook and retains both versions for a deliberate repair.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib
import json
import os
import re
from pathlib import Path
from typing import Any

BACKEND = "https://api.prettylisavpn.com"
ROOTS = {
    "website": Path("/opt/prettylisavpn/public-website"),
    "dashboard": Path("/opt/prettylisavpn/dashboard-static"),
    "client": Path("/opt/prettylisavpn/secrets/dashboard/downloads"),
}


def verify_client(
    root: Path, directory: Path, platform: str, sha: str, run: int, attempt: int
) -> None:
    publisher = importlib.import_module("publish_client")
    entry, payload, companions = publisher.validate(directory, platform, sha, run, attempt, BACKEND)
    current = (root / "current").resolve(strict=True)
    catalog = json.loads((current / "index.json").read_text())
    if catalog.get("clients", {}).get(platform) != entry:
        raise ValueError("published_client_identity_mismatch")
    expected = {publisher.DOWNLOADS[platform]: payload, **companions}
    for name, content in expected.items():
        with (current / name).open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").digest() != hashlib.sha256(content).digest():
                raise ValueError("published_client_bytes_mismatch")


def manifest(
    directory: Path, sha: str, run: int, attempt: int, kind: str, platform: str
) -> dict[str, Any]:
    if not re.fullmatch(r"[a-f0-9]{40}", sha) or min(run, attempt) < 1:
        raise ValueError("invalid_build_coordinates")
    if kind == "client":
        publish_client = importlib.import_module("publish_client")

        publish_client.validate(directory, platform, sha, run, attempt, BACKEND)
    else:
        identity = json.loads((directory / "build-identity.json").read_text())
        if (
            identity.get("source_sha"),
            str(identity.get("run_id")),
            str(identity.get("run_attempt")),
        ) != (sha, str(run), str(attempt)):
            raise ValueError("static_identity_mismatch")
        if not (directory / "index.html").is_file():
            raise ValueError("static_index_missing")
    files = {}
    for path in sorted(directory.rglob("*")):
        if path.is_symlink() or not (path.is_dir() or path.is_file()):
            raise ValueError("unexpected_artifact_type")
        if path.is_file():
            with path.open("rb") as stream:
                files[path.relative_to(directory).as_posix()] = hashlib.file_digest(
                    stream, "sha256"
                ).hexdigest()
    return {"sha": sha, "run": run, "attempt": attempt, "kind": kind, "files": files}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("validate", "publish"))
    parser.add_argument("--kind", choices=ROOTS, required=True)
    parser.add_argument("--directory", type=Path, required=True)
    parser.add_argument("--sha", required=True)
    parser.add_argument("--run", type=int, required=True)
    parser.add_argument("--attempt", type=int, required=True)
    parser.add_argument(
        "--platform", choices=("android", "windows", "chrome", "ios", "macos"), default="android"
    )
    args = parser.parse_args()
    # These are public assets. Preserve existing publisher directory readability.
    os.umask(0o022)
    proof = manifest(args.directory, args.sha, args.run, args.attempt, args.kind, args.platform)
    root = ROOTS[args.kind]
    if args.kind == "client" and (root / "publish-backend").read_text().strip() != BACKEND:
        raise ValueError("destination_channel_mismatch")
    if args.action == "publish":
        if args.kind == "client":
            publish_client = importlib.import_module("publish_client")

            result = publish_client.publish(
                root, args.directory, args.platform, args.sha, args.run, args.attempt, BACKEND
            )
        else:
            publish_website = importlib.import_module("publish_website")

            current = root / "current"
            identity = (
                json.loads((current / "build-identity.json").read_text())
                if current.exists()
                else {}
            )
            same = (
                identity.get("source_sha"),
                str(identity.get("run_id")),
                str(identity.get("run_attempt")),
            ) == (args.sha, str(args.run), str(args.attempt))
            if (
                same
                and manifest(current, args.sha, args.run, args.attempt, args.kind, args.platform)
                == proof
            ):
                result = "already_published"
            else:
                result = publish_website.publish(
                    root, args.directory, args.sha, args.run, args.attempt
                )
        if result == "superseded":
            raise ValueError("publication_superseded_check_pair")
        if args.kind == "client":
            verify_client(root, args.directory, args.platform, args.sha, args.run, args.attempt)
        if (
            args.kind != "client"
            and manifest(
                root / "current", args.sha, args.run, args.attempt, args.kind, args.platform
            )
            != proof
        ):
            raise ValueError("published_bytes_mismatch")
        proof["status"] = "published"
    print(json.dumps(proof, sort_keys=True))


if __name__ == "__main__":
    main()
