"""Restricted static website publication to the two active production entries."""

from __future__ import annotations

import argparse
import ctypes
import hashlib
import http.client
import json
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path, PurePosixPath
from typing import Any
from urllib.parse import quote

NODES = ("72.56.83.148", "62.83.149.83")
ROOT = Path("/opt/prettylisavpn-ha/origin/website")
STAGING = Path("/opt/prettylisavpn/website-publication/incoming")
LIMIT = 128 * 1024 * 1024
HEX = re.compile(r"[a-f0-9]{64}")
RESERVED = {"current", "current.next", "releases", "publish.lock"}


def digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def identity(directory: Path) -> dict[str, Any]:
    value: dict[str, Any] = json.loads((directory / "build-identity.json").read_text())
    if (
        value.get("component") != "public-website"
        or not re.fullmatch(r"[a-f0-9]{40}", value.get("source_sha", ""))
        or not re.fullmatch(r"\d+\.\d+\.\d+", value.get("version", ""))
        or any(
            not re.fullmatch(r"[1-9]\d*", str(value.get(k, ""))) for k in ("run_id", "run_attempt")
        )
        or not (directory / "index.html").is_file()
    ):
        raise ValueError("invalid_website_identity")
    return value


def files(directory: Path) -> dict[str, str]:
    result = {}
    for path in directory.rglob("*"):
        if path.is_symlink() or not (path.is_dir() or path.is_file()):
            raise ValueError("unsupported_file_type")
        if path.is_file():
            result[path.relative_to(directory).as_posix()] = digest(path)
    return result


def receive(stream: Any, checksum: str, staging: Path) -> Path:
    if not HEX.fullmatch(checksum):
        raise ValueError("invalid_transfer_digest")
    staging.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=staging) as temporary:
        base = Path(temporary)
        archive = base / "website.zip"
        size = 0
        with archive.open("wb") as target:
            while chunk := stream.read(1024 * 1024):
                size += len(chunk)
                if size > LIMIT:
                    raise ValueError("transfer_too_large")
                target.write(chunk)
        if digest(archive) != checksum:
            raise ValueError("transfer_digest_mismatch")
        output = base / "site"
        output.mkdir()
        with zipfile.ZipFile(archive) as z:
            members = z.infolist()
            if len(members) > 4096 or len({i.filename for i in members}) != len(members):
                raise ValueError("invalid_archive_members")
            if sum(i.file_size for i in members) > LIMIT:
                raise ValueError("expanded_transfer_too_large")
            for item in members:
                path = PurePosixPath(item.filename)
                if (
                    path.is_absolute()
                    or not path.parts
                    or any(p in (".", "..") for p in path.parts)
                    or str(path) != item.filename
                    or "\\" in item.filename
                    or ":" in item.filename
                    or path.parts[0] in RESERVED
                    or path.parts[0].startswith(".")
                    or (item.external_attr >> 16) & 0o170000 not in (0, 0o100000)
                ):
                    raise ValueError("unsafe_archive_path_or_type")
                destination = output / path
                destination.parent.mkdir(parents=True, exist_ok=True)
                with z.open(item) as source, destination.open("wb") as target:
                    shutil.copyfileobj(source, target)
        identity(output)
        destination = staging / checksum
        if destination.exists():
            if files(destination) != files(output):
                raise ValueError("staged_content_mismatch")
        else:
            output.rename(destination)
        return destination


def order(value: dict[str, Any]) -> tuple[int, int]:
    return int(value["run_id"]), int(value["run_attempt"])


def preflight(root: Path, source: Path) -> dict[str, Any]:
    value = identity(source)
    if (root / "current/build-identity.json").exists():
        if order(identity(root / "current")) > order(value):
            raise ValueError("newer_website_already_published")
    return value


def activate(root: Path, source: Path) -> None:
    import fcntl

    root.mkdir(parents=True, exist_ok=True)
    with (root / "publish.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        value = preflight(root, source)
        release = root / "releases" / "{source_sha}-{run_id}-{run_attempt}".format(**value)
        release.parent.mkdir(exist_ok=True)
        release.parent.chmod(0o755)
        if release.exists():
            if files(release) != files(source):
                raise ValueError("immutable_release_conflict")
        else:
            shutil.copytree(source, release)
            for path in [release, *release.rglob("*")]:
                path.chmod(0o755 if path.is_dir() else 0o644)
        temporary = root / "current.next"
        temporary.unlink(missing_ok=True)
        temporary.symlink_to("releases/" + release.name)
        current = root / "current"
        # The private origin mounts this directory as its document root. Stable
        # top-level aliases follow current without restarting the API Caddy.
        for name in {Path(name).parts[0] for name in files(source)}:
            if name in RESERVED or name.startswith("."):
                raise ValueError("reserved_origin_path")
            alias = root / name
            if alias.is_symlink():
                if os.readlink(alias) != "current/" + name:
                    raise ValueError("unexpected_origin_alias")
            elif alias.exists():
                raise ValueError("origin_requires_bootstrap")
            else:
                alias.symlink_to("current/" + name)
        if current.is_dir() and not current.is_symlink():
            # Imported C assets are a directory. Linux exchange preserves service
            # continuously during the first transition to an atomic pointer.
            libc = ctypes.CDLL(None, use_errno=True)
            if libc.renameat2(-100, os.fsencode(temporary), -100, os.fsencode(current), 2):
                raise OSError(ctypes.get_errno(), "atomic website directory exchange failed")
            temporary.rename(root / "releases" / "imported-before-pair-publication")
        else:
            temporary.replace(current)


def serve() -> None:
    import fcntl

    words = os.environ.get("SSH_ORIGINAL_COMMAND", "").split()
    if (
        len(words) != 3
        or words[:1] != ["website-publication"]
        or words[1] not in ("prepare", "activate")
        or not HEX.fullmatch(words[2])
    ):
        raise ValueError("unsupported_publication_command")
    STAGING.mkdir(parents=True, exist_ok=True)
    with (STAGING / "receive.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        source = (
            receive(sys.stdin.buffer, words[2], STAGING)
            if words[1] == "prepare"
            else STAGING / words[2]
        )
        value = preflight(ROOT, source)
        if words[1] == "activate":
            activate(ROOT, source)
            expected = files(source)
            if any(digest(ROOT / name) != checksum for name, checksum in expected.items()):
                raise ValueError("origin_alias_content_mismatch")
            guard = json.loads(Path("/opt/prettylisavpn-ha/guard-status.json").read_text())
            address = {"timeweb": "10.77.29.1", "netcup": "10.77.29.2"}[guard["node"]]
            connection = http.client.HTTPConnection(address, 18093, timeout=10)
            try:
                connection.request(
                    "GET", "/build-identity.json", headers={"Host": "prettylisavpn.com"}
                )
                response = connection.getresponse()
                if (
                    response.status != 200
                    or hashlib.sha256(response.read()).hexdigest()
                    != expected["build-identity.json"]
                ):
                    raise ValueError("private_origin_identity_mismatch")
            finally:
                connection.close()
        print(
            json.dumps(
                {"helper_sha256": digest(Path(__file__)), "identity": value, "files": files(source)}
            )
        )


def verify(node: str, expected: dict[str, str]) -> None:
    for name, checksum in expected.items():
        connection = http.client.HTTPSConnection(
            "prettylisavpn.com", timeout=30, context=ssl.create_default_context()
        )
        connection.sock = ssl.create_default_context().wrap_socket(
            socket.create_connection((node, 443), timeout=30), server_hostname="prettylisavpn.com"
        )
        try:
            route = name[:-10] if name.endswith("index.html") else name
            connection.request("GET", "/" + quote(route), headers={"Cache-Control": "no-cache"})
            response = connection.getresponse()
            body = response.read()
            # Static-host configuration is part of the verified archive, but
            # Caddy deliberately does not expose it as a public website route.
            valid = (
                response.status == 404
                if name == "_headers"
                else (response.status == 200 and hashlib.sha256(body).hexdigest() == checksum)
            )
            if not valid:
                raise ValueError("served_website_mismatch: " + node + "/" + name)
        finally:
            connection.close()


def pair(source: Path, key: Path, known_hosts: Path) -> None:
    value, expected = identity(source), files(source)
    common = [
        "-i",
        str(key),
        "-o",
        "BatchMode=yes",
        "-o",
        "IdentitiesOnly=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "UserKnownHostsFile=" + str(known_hosts),
    ]
    with tempfile.TemporaryDirectory() as temporary:
        archive = Path(temporary) / "website.zip"
        with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as z:
            for name in sorted(expected):
                z.write(source / name, name)
        checksum = digest(archive)
        for action in ("prepare", "activate"):
            for node in NODES:
                with archive.open("rb") as stream:
                    result = subprocess.run(
                        [
                            "ssh",
                            *common,
                            "root@" + node,
                            f"website-publication {action} {checksum}",
                        ],
                        stdin=stream if action == "prepare" else subprocess.DEVNULL,
                        stdout=subprocess.PIPE,
                        check=True,
                        timeout=300,
                    )
                receipt = json.loads(result.stdout)
                if receipt != {
                    "helper_sha256": digest(Path(__file__)),
                    "identity": value,
                    "files": expected,
                }:
                    raise ValueError("receiver_or_content_mismatch")
        for node in NODES:
            verify(node, expected)
    print(json.dumps({"status": "verified_on_both_production_servers", "identity": value}))


def main() -> None:
    os.umask(0o077)
    if sys.argv[1:] == ["serve"]:
        serve()
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--key", type=Path, required=True)
    parser.add_argument("--known-hosts", type=Path, required=True)
    parser.add_argument("--sha", required=True)
    parser.add_argument("--run", required=True)
    parser.add_argument("--attempt", required=True)
    args = parser.parse_args()
    value = identity(args.source)
    if (value["source_sha"], str(value["run_id"]), str(value["run_attempt"])) != (
        args.sha,
        args.run,
        args.attempt,
    ):
        raise ValueError("workflow_identity_mismatch")
    pair(args.source, args.key, args.known_hosts)


if __name__ == "__main__":
    main()
