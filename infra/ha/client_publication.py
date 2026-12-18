"""Publish one verified client to the actual A/B download stores.

Each node switches one immutable snapshot atomically. Cross-node atomicity is
not claimed: any incomplete pair fails CI; rerunning repairs the missing node.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import http.client
import importlib.util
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
from pathlib import Path
from typing import Any

PRODUCTION = "https://api.prettylisavpn.com"
TESTING = "https://api.test.prettylisavpn.com"
NODES = ("72.56.83.148", "62.83.149.83")
ROOT = Path("/opt/prettylisavpn-ha/public-entry/assets/dashboard/downloads")
PLATFORMS = {
    "android": "android.apk",
    "android-tv": "android-tv.apk",
    "windows": "windows.exe",
    "chrome": "chrome-extension.zip",
    "ios": "ios-unsigned.zip",
    "macos": "macos-unsigned.zip",
}
TV_UNIVERSAL = "android-tv-universal.apk"
TV_FILES = {
    "arm64-v8a": "android-tv.apk",
    "armeabi-v7a": "android-tv-arm32.apk",
    "x86": "android-tv-x86.apk",
    "x86_64": "android-tv-x64.apk",
}
SIGNER = "7d75136bb5ed069dbaa46b5f6f8c899d0063faa22f73b7420c1aaabd47d57679"
HEX = re.compile(r"[a-f0-9]{64}")


def digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def files_for(platform: str, entry: dict[str, Any]) -> dict[str, str]:
    files = {PLATFORMS[platform]: entry["sha256"]}
    for key, name in (
        ("sources_sha256", f"{platform}-sources.tar.gz"),
        ("licenses_sha256", "windows-licenses.txt"),
        ("simulator_sha256", "ios-simulator.zip"),
        ("installer_sha256", "chrome-setup.exe"),
    ):
        if key in entry:
            files[name] = entry[key]
    if platform == "android-tv":
        variants = entry.get("variants", {})
        if (
            entry.get("package_kind") != platform
            or entry.get("abi") != "arm64-v8a"
            or entry.get("sources_url") != "/dashboard/downloads/android-tv-sources.tar.gz"
            or not HEX.fullmatch(str(entry.get("sources_sha256")))
            or set(variants) != set(TV_FILES)
        ):
            raise ValueError("invalid_tv_set")
        for abi, name in TV_FILES.items():
            item = variants[abi]
            if (
                item.get("url") != "/dashboard/downloads/" + name
                or not HEX.fullmatch(str(item.get("sha256")))
                or type(item.get("bytes")) is not int
                or item["bytes"] <= 0
                or (
                    abi == "arm64-v8a"
                    and (item["sha256"] != entry["sha256"] or item["bytes"] != entry["bytes"])
                )
            ):
                raise ValueError("invalid_tv_companion")
            files[name] = item["sha256"]
        if "universal" in entry:
            universal = entry["universal"]
            if (
                not isinstance(universal, dict)
                or universal.get("url") != "/downloads/" + TV_UNIVERSAL
                or type(universal.get("bytes")) is not int
                or universal["bytes"] <= 0
                or not HEX.fullmatch(str(universal.get("sha256")))
            ):
                raise ValueError("invalid_universal_tv_apk")
            files[TV_UNIVERSAL] = universal["sha256"]
    allowed = {
        "windows": "chrome-connect-windows.exe",
        "macos": "chrome-connect-macos.pkg",
        "linux_amd64_deb": "chrome-connect-linux-amd64.deb",
        "linux_arm64_deb": "chrome-connect-linux-arm64.deb",
        "linux_amd64_rpm": "chrome-connect-linux-amd64.rpm",
        "linux_arm64_rpm": "chrome-connect-linux-arm64.rpm",
    }
    for key, value in entry.get("connect", {}).items():
        if (
            platform != "chrome"
            or key not in allowed
            or value.get("url") != "/downloads/" + allowed[key]
        ):
            raise ValueError("invalid_companion")
        files[allowed[key]] = value["sha256"]
    if any(not isinstance(v, str) or not HEX.fullmatch(v) for v in files.values()):
        raise ValueError("invalid_digest")
    return files


def load_bundle(directory: Path) -> dict[str, Any]:
    bundle: dict[str, Any] = json.loads((directory / "publication.json").read_text())
    platform, entry = bundle["platform"], bundle["entry"]
    if platform not in PLATFORMS or entry.get("backend") != PRODUCTION:
        raise ValueError("destination_channel_mismatch")
    if not re.fullmatch(r"[a-f0-9]{40}", entry.get("source_sha", "")) or not re.fullmatch(
        r"\d+\.\d+\.\d+", entry.get("version", "")
    ):
        raise ValueError("invalid_coordinates")
    if any(type(entry.get(k)) is not int or entry[k] < 1 for k in ("run_id", "run_attempt")):
        raise ValueError("invalid_coordinates")
    if entry.get("url") != "/dashboard/downloads/" + PLATFORMS[platform]:
        raise ValueError("invalid_download_url")
    if platform in ("android", "android-tv") and (
        entry.get("build_type") != "release"
        or entry.get("application_id")
        != ("com.prettylisavpn.tv" if platform == "android-tv" else "com.prettylisavpn.android")
        or entry.get("certificate_sha256") != SIGNER
    ):
        raise ValueError("signed_android_release_required")
    expected = files_for(platform, entry)
    if bundle.get("files") != expected:
        raise ValueError("companion_set_mismatch")
    for name, checksum in expected.items():
        path = directory / name
        if path.is_symlink() or not path.is_file() or digest(path) != checksum:
            raise ValueError("artifact_digest_mismatch")
    if platform == "android-tv" and any(
        (directory / name).stat().st_size != entry["variants"][abi]["bytes"]
        for abi, name in TV_FILES.items()
    ):
        raise ValueError("tv_size_mismatch")
    if (
        TV_UNIVERSAL in expected
        and (directory / TV_UNIVERSAL).stat().st_size != entry["universal"]["bytes"]
    ):
        raise ValueError("universal_tv_size_mismatch")
    if (directory / PLATFORMS[platform]).stat().st_size != entry.get("bytes"):
        raise ValueError("artifact_size_mismatch")
    return bundle


def identity(entry: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in entry.items() if k != "published_at"}


def order(entry: dict[str, Any]) -> tuple[int, int]:
    return int(entry["run_id"]), int(entry["run_attempt"])


def preflight(root: Path, bundle: dict[str, Any]) -> dict[str, Any]:
    current = root / "current"
    if not current.is_symlink():
        raise ValueError("atomic_current_symlink_required")
    catalog: dict[str, Any] = json.loads((current / "index.json").read_text())
    previous = catalog["clients"].get(bundle["platform"])
    if previous:
        if (
            bundle["platform"] == "android-tv"
            and "universal" in previous
            and "universal" not in bundle["entry"]
        ):
            raise ValueError("universal_tv_apk_required")
        if order(previous) > order(bundle["entry"]):
            raise ValueError("publication_superseded")
        if order(previous) == order(bundle["entry"]) and identity(previous) != identity(
            bundle["entry"]
        ):
            raise ValueError("conflicting_immutable_publication")
    return catalog


def verify_local(root: Path, bundle: dict[str, Any]) -> None:
    current = root / "current"
    entry = json.loads((current / "index.json").read_text())["clients"].get(bundle["platform"])
    if identity(entry or {}) != identity(bundle["entry"]):
        raise ValueError("published_identity_mismatch")
    for name, checksum in bundle["files"].items():
        if digest(current / name) != checksum:
            raise ValueError("published_bytes_mismatch")


def activate(root: Path, directory: Path) -> str:
    import fcntl

    bundle = load_bundle(directory)
    with (root / "publish.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        catalog = preflight(root, bundle)
        try:
            verify_local(root, bundle)
            return "unchanged"
        except (ValueError, FileNotFoundError):
            pass
        current = (root / "current").resolve(strict=True)
        snapshots = root / "snapshots"
        snapshots.mkdir(exist_ok=True)
        snapshot = Path(tempfile.mkdtemp(prefix="pair-", dir=snapshots))
        # Resolve existing links before switching current: legacy copied snapshots
        # need not have releases/<platform>/<run> directories on these hosts.
        for source in current.iterdir():
            if source.name != "index.json":
                if not source.is_file():
                    raise ValueError("unexpected_current_asset")
                os.link(source.resolve(strict=True), snapshot / source.name)
        for name in bundle["files"]:
            (snapshot / name).unlink(missing_ok=True)
            shutil.copyfile(directory / name, snapshot / name)
        catalog["clients"][bundle["platform"]] = bundle["entry"]
        (snapshot / "index.json").write_text(json.dumps(catalog, indent=2) + "\n")
        link = root / (snapshot.name + ".next")
        link.symlink_to(Path("snapshots") / snapshot.name)
        link.replace(root / "current")
        verify_local(root, bundle)
    return "published"


def https_get(
    address: str, hostname: str, path: str, authorization: str | None
) -> tuple[int, bytes]:
    connection = http.client.HTTPSConnection(hostname, timeout=90)
    connection.sock = ssl.create_default_context().wrap_socket(
        socket.create_connection((address, 443), timeout=30), server_hostname=hostname
    )
    try:
        connection.request(
            "GET",
            path,
            headers={"Authorization": authorization} if authorization else {},
        )
        response = connection.getresponse()
        return response.status, response.read()
    finally:
        connection.close()


def verify_http(
    address: str,
    bundle: dict[str, Any],
    login: dict[str, str],
    channel: str = "production",
) -> None:
    auth = (
        "Basic " + base64.b64encode((login["username"] + ":" + login["password"]).encode()).decode()
    )
    prefix = "/dashboard/downloads/" + channel + "/"
    status, payload = https_get(address, "api.prettylisavpn.com", prefix + "index.json", auth)
    if status != 200:
        raise ValueError("catalog_http_failure")
    entry = json.loads(payload).get("clients", {}).get(bundle["platform"], {})
    if identity(entry) != identity(bundle["entry"]):
        raise ValueError("served_identity_mismatch")
    for name, checksum in bundle["files"].items():
        status, payload = https_get(address, "api.prettylisavpn.com", prefix + name, auth)
        if status != 200 or hashlib.sha256(payload).hexdigest() != checksum:
            raise ValueError("served_bytes_mismatch")
    status, _ = https_get(address, "api.prettylisavpn.com", prefix + "index.json", None)
    if status != 401:
        raise ValueError("dashboard_authentication_regression")
    # These are the publicly exposed installer routes, not every dashboard asset.
    if channel == "production" and bundle["platform"] in ("android", "windows"):
        name = PLATFORMS[bundle["platform"]]
        status, payload = https_get(address, "prettylisavpn.com", "/downloads/" + name, None)
        if status != 200 or hashlib.sha256(payload).hexdigest() != bundle["files"][name]:
            raise ValueError("public_download_mismatch")


def export(
    directory: Path,
    output: Path,
    platform: str,
    sha: str,
    run: int,
    attempt: int,
    backend: str,
) -> dict[str, Any]:
    spec = importlib.util.spec_from_file_location(
        "publisher", Path(__file__).parents[1] / "deployment/publish_client.py"
    )
    assert spec and spec.loader
    publisher = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(publisher)
    entry, payload, companions = publisher.validate(directory, platform, sha, run, attempt, backend)
    if backend == PRODUCTION and platform == "android":
        raise ValueError("debug_android_cannot_replace_signed_release")
    output.mkdir(parents=True, exist_ok=False)
    for name, content in {PLATFORMS[platform]: payload, **companions}.items():
        (output / name).write_bytes(content)
    bundle = {"platform": platform, "entry": entry, "files": files_for(platform, entry)}
    (output / "publication.json").write_text(json.dumps(bundle, sort_keys=True))
    return bundle


def verify_apk(apk: Path, info: dict[str, Any], abi: str) -> None:
    signer = subprocess.check_output(
        [os.environ.get("APKSIGNER", "apksigner"), "verify", "--print-certs", str(apk)],
        text=True,
    )
    fingerprints = re.findall(r"Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})", signer)
    if fingerprints != [SIGNER]:
        raise ValueError("production_signer_mismatch")
    badging = subprocess.check_output(
        [os.environ.get("AAPT2", "aapt2"), "dump", "badging", str(apk)], text=True
    )
    for text in (
        "name='" + info["application_id"] + "'",
        "versionName='" + info["version_name"] + "'",
        "versionCode='" + str(info["version_code"]) + "'",
    ):
        if text not in badging:
            raise ValueError("apk_manifest_mismatch")
    if abi == "universal":
        lines = [line for line in badging.splitlines() if line.startswith("native-code:")]
        if len(lines) != 1 or sorted(re.findall(r"'([^']+)'", lines[0])) != sorted(TV_FILES):
            raise ValueError("incomplete_universal_tv_apk")
    elif "native-code: '" + abi + "'" not in badging.splitlines():
        raise ValueError("standalone_arm64_required" if abi == "arm64-v8a" else "tv_abi_mismatch")
    if "application-debuggable" in badging:
        raise ValueError("debug_android_cannot_replace_signed_release")


def export_signed(
    directory: Path,
    output: Path,
    sha: str,
    run: int,
    attempt: int,
    *,
    television: bool = False,
) -> dict[str, Any]:
    """The signing step stays local; only its verified final APK may reach A/B."""
    from datetime import UTC, datetime

    platform = "android-tv" if television else "android"
    info = json.loads((directory / "release-identity.json").read_text())
    expected = {
        "source_sha": sha,
        "run_id": run,
        "run_attempt": attempt,
        "backend": PRODUCTION,
        "application_id": "com.prettylisavpn.tv" if television else "com.prettylisavpn.android",
        "build_type": "release",
        "debuggable": False,
        "abi": "arm64-v8a",
    }
    if any(info.get(k) != v for k, v in expected.items()):
        raise ValueError("signed_release_coordinates_mismatch")
    ci = json.loads(
        subprocess.check_output(
            [
                "gh",
                "api",
                f"repos/romankenig/PrettyLisaVPN/actions/runs/{run}/attempts/{attempt}",
            ],
            text=True,
        )
    )
    if any(
        ci.get(k) != v
        for k, v in {
            "head_sha": sha,
            "event": "push",
            "head_branch": "main",
            "status": "completed",
            "conclusion": "success",
            "run_attempt": attempt,
        }.items()
    ):
        raise ValueError("successful_original_main_build_required")
    apk = directory / "app-release.apk"
    if digest(apk) != info["apk_sha256"] or apk.stat().st_size != info["apk_bytes"]:
        raise ValueError("signed_apk_digest_mismatch")
    verify_apk(apk, info, "arm64-v8a")
    spec = importlib.util.spec_from_file_location(
        "publisher", Path(__file__).parents[1] / "deployment/publish_client.py"
    )
    assert spec and spec.loader
    publisher = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(publisher)
    companions = publisher.sources(directory, platform, info["version_name"], sha)
    entry = {
        "version": info["version_name"],
        "version_code": info["version_code"],
        "source_sha": sha,
        "run_id": run,
        "run_attempt": attempt,
        "sha256": info["apk_sha256"],
        "bytes": info["apk_bytes"],
        "url": "/dashboard/downloads/" + PLATFORMS[platform],
        "backend": PRODUCTION,
        "build_type": "release",
        "application_id": info["application_id"],
        "certificate_sha256": SIGNER,
        "abi": "arm64-v8a",
        "publication_method": "owner-approved-signed-release",
        "published_at": datetime.now(UTC).isoformat(),
        "sources_url": f"/dashboard/downloads/{platform}-sources.tar.gz",
        "sources_sha256": hashlib.sha256(companions[f"{platform}-sources.tar.gz"]).hexdigest(),
    }
    apks = {PLATFORMS[platform]: apk}
    if television:
        variants = {}
        for abi, filename in TV_FILES.items():
            path = apk if abi == "arm64-v8a" else directory / filename
            if path != apk:
                verify_apk(path, info, abi)
            apks[filename] = path
            variants[abi] = {
                "url": "/dashboard/downloads/" + filename,
                "sha256": digest(path),
                "bytes": path.stat().st_size,
            }
        entry.update(package_kind=platform, variants=variants)
        universal_path = directory / TV_UNIVERSAL
        if universal_path.is_file():
            verify_apk(universal_path, info, "universal")
            apks[TV_UNIVERSAL] = universal_path
            entry["universal"] = {
                "url": "/downloads/" + TV_UNIVERSAL,
                "bytes": universal_path.stat().st_size,
                "sha256": digest(universal_path),
            }
    output.mkdir(parents=True, exist_ok=False)
    for name, path in apks.items():
        shutil.copyfile(path, output / name)
    for name, data in companions.items():
        (output / name).write_bytes(data)
    bundle = {"platform": platform, "entry": entry, "files": files_for(platform, entry)}
    (output / "publication.json").write_text(json.dumps(bundle, sort_keys=True))
    load_bundle(output)
    return bundle


STAGING = Path("/opt/prettylisavpn/client-publication/incoming")
MAX_TRANSFER = 2 * 1024 * 1024 * 1024


def receive_archive(stream: Any, checksum: str, staging: Path) -> Path:
    """No paths, programs, symlinks or settings supplied by CI are executed."""
    if not HEX.fullmatch(checksum):
        raise ValueError("invalid_transfer_id")
    staging.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="receive-", dir=staging) as temporary:
        base = Path(temporary)
        archive_path = base / "transfer.zip"
        total = 0
        with archive_path.open("wb") as target:
            while chunk := stream.read(1024 * 1024):
                total += len(chunk)
                if total > MAX_TRANSFER:
                    raise ValueError("transfer_too_large")
                target.write(chunk)
        if digest(archive_path) != checksum:
            raise ValueError("transfer_digest_mismatch")
        output = base / "bundle"
        output.mkdir()
        with zipfile.ZipFile(archive_path) as archive:
            names = archive.namelist()
            if len(names) != len(set(names)) or "publication.json" not in names or len(names) > 16:
                raise ValueError("invalid_archive_members")
            info = archive.getinfo("publication.json")
            if info.file_size > 64 * 1024:
                raise ValueError("manifest_too_large")
            manifest = json.loads(archive.read(info))
            expected = set(files_for(manifest["platform"], manifest["entry"])) | {
                "publication.json"
            }
            if (
                set(names) != expected
                or sum(i.file_size for i in archive.infolist()) > MAX_TRANSFER
            ):
                raise ValueError("unexpected_archive_members")
            for item in archive.infolist():
                if (item.external_attr >> 16) & 0o170000 == 0o120000:
                    raise ValueError("archive_symlink_forbidden")
                with (
                    archive.open(item) as source,
                    (output / item.filename).open("wb") as target,
                ):
                    shutil.copyfileobj(source, target)
        load_bundle(output)
        destination = staging / checksum
        if destination.exists():
            # A verified identical transfer can be retried after a partial pair.
            if load_bundle(destination) != load_bundle(output):
                raise ValueError("conflicting_staged_bundle")
        else:
            output.rename(destination)
        return destination


def serve() -> None:
    """Forced SSH command; the publication key has no shell/SFTP/forwarding access."""
    words = os.environ.get("SSH_ORIGINAL_COMMAND", "").split()
    if (
        len(words) != 3
        or words[0] != "client-publication"
        or words[1] not in ("prepare", "activate")
        or not HEX.fullmatch(words[2])
    ):
        raise ValueError("unsupported_publication_command")
    import fcntl

    STAGING.mkdir(parents=True, exist_ok=True)
    with (STAGING / "receive.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        directory = (
            receive_archive(sys.stdin.buffer, words[2], STAGING)
            if words[1] == "prepare"
            else STAGING / words[2]
        )
        bundle = load_bundle(directory)
        preflight(ROOT, bundle)
        result = activate(ROOT, directory) if words[1] == "activate" else "validated"
        print(
            json.dumps(
                {
                    "result": result,
                    "helper_sha256": digest(Path(__file__)),
                    "artifact_sha256": bundle["entry"]["sha256"],
                }
            )
        )


def run_pair(directory: Path, key: Path, known_hosts: Path, login: dict[str, str]) -> None:
    bundle = load_bundle(directory)
    entry = bundle["entry"]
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
    with tempfile.TemporaryDirectory(prefix="client-pair-") as temporary:
        archive = Path(temporary) / "publication.zip"
        with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_STORED) as z:
            for name in sorted({"publication.json", *bundle["files"]}):
                z.write(directory / name, name)
        checksum = digest(archive)
        for action in ("prepare", "activate"):
            for node in NODES:
                with archive.open("rb") as stream:
                    response = subprocess.run(
                        [
                            "ssh",
                            *common,
                            "root@" + node,
                            f"client-publication {action} {checksum}",
                        ],
                        stdin=stream if action == "prepare" else subprocess.DEVNULL,
                        stdout=subprocess.PIPE,
                        check=True,
                        timeout=900,
                    )
                receipt = json.loads(response.stdout)
                if (
                    receipt.get("helper_sha256") != digest(Path(__file__))
                    or receipt.get("artifact_sha256") != entry["sha256"]
                ):
                    raise ValueError("remote_helper_or_artifact_mismatch")
        for node in NODES:
            verify_http(node, bundle, login)
    print(
        json.dumps(
            {
                "status": "verified_on_both_entries",
                "platform": bundle["platform"],
                "source_sha": entry["source_sha"],
                "run_id": entry["run_id"],
                "run_attempt": entry["run_attempt"],
            }
        )
    )


def main() -> None:
    if sys.argv[1:] == ["serve"]:
        os.umask(0o077)
        serve()
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "action",
        choices=(
            "export",
            "export-signed",
            "validate",
            "activate",
            "pair",
            "verify-testing",
        ),
    )
    parser.add_argument("--directory", type=Path, required=True)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--platform", choices=PLATFORMS)
    parser.add_argument("--sha")
    parser.add_argument("--run", type=int)
    parser.add_argument("--attempt", type=int)
    parser.add_argument("--backend", choices=(PRODUCTION, TESTING))
    parser.add_argument("--key", type=Path)
    parser.add_argument("--known-hosts", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    if args.action == "export-signed":
        if not all((args.output, args.sha, args.run, args.attempt)):
            parser.error("original signed build coordinates required")
        export_signed(
            args.directory,
            args.output,
            args.sha,
            args.run,
            args.attempt,
            television=args.platform == "android-tv",
        )
    elif args.action == "export":
        if not all((args.output, args.platform, args.sha, args.run, args.attempt, args.backend)):
            parser.error("export coordinates required")
        export(
            args.directory,
            args.output,
            args.platform,
            args.sha,
            args.run,
            args.attempt,
            args.backend,
        )
    elif args.action in ("validate", "activate"):
        bundle = load_bundle(args.directory)
        preflight(ROOT, bundle)
        result = activate(ROOT, args.directory) if args.action == "activate" else "validated"
        print(json.dumps({"result": result, "sha256": bundle["entry"]["sha256"]}))
    else:
        login = json.loads(os.environ["CLIENT_DOWNLOAD_LOGIN"])
        if args.action == "pair":
            if not args.key or not args.known_hosts:
                parser.error("SSH identities required")
            run_pair(args.directory, args.key, args.known_hosts, login)
        else:
            bundle = json.loads((args.directory / "publication.json").read_text())
            if bundle["entry"].get("backend") != TESTING:
                raise ValueError("testing_backend_required")
            for node in NODES:
                verify_http(node, bundle, login, "testing")
            print(json.dumps({"status": "testing_verified_on_both_entries"}))


if __name__ == "__main__":
    main()
