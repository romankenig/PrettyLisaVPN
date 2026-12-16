"""Publish verified development clients atomically behind dashboard authentication."""

import argparse
import gzip
import hashlib
import io
import json
import os
import plistlib
import re
import tarfile
import tempfile
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

TV_VARIANTS = {
    "armeabi-v7a": "android-tv-arm32.apk",
    "x86": "android-tv-x86.apk",
    "x86_64": "android-tv-x64.apk",
}
FILES = {
    "android-tv": "app-arm64-v8a-debug.apk",
    "android": "app-debug.apk",
    "windows": "PrettyLisaVPN.exe",
    "chrome": "PrettyLisaVPN-Chrome.zip",
    "ios": "PrettyLisaVPN-iOS-device-unsigned.zip",
    "macos": "PrettyLisaVPN-macOS-release-unsigned.zip",
}
DOWNLOADS = {
    "android-tv": "android-tv.apk",
    "android": "android.apk",
    "windows": "windows.exe",
    "chrome": "chrome-extension.zip",
    "ios": "ios-unsigned.zip",
    "macos": "macos-unsigned.zip",
}
PACKAGE_KINDS = {
    "chrome": "unpacked-extension",
    "ios": "unsigned-app",
    "macos": "unsigned-app",
}
VERSION = re.compile(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")
SOURCES = "managed-source.tar.gz"
SIMULATOR_FILE = "PrettyLisaVPN-iOS-Simulator.zip"
SIMULATOR_DOWNLOAD = "ios-simulator.zip"
CHROME_INSTALLER_FILE = "PrettyLisaVPN-Chrome-Setup.exe"
CHROME_INSTALLER_DOWNLOAD = "chrome-setup.exe"
CONNECT_PACKAGES = {
    "windows": ("chrome-connect-windows.exe", "nsis", b"MZ"),
    "macos": ("chrome-connect-macos.pkg", "pkg", b"xar!"),
    "linux_amd64_deb": ("chrome-connect-linux-amd64.deb", "deb", b"!<arch>\n"),
    "linux_arm64_deb": ("chrome-connect-linux-arm64.deb", "deb", b"!<arch>\n"),
    "linux_amd64_rpm": ("chrome-connect-linux-amd64.rpm", "rpm", b"\xed\xab\xee\xdb"),
    "linux_arm64_rpm": ("chrome-connect-linux-arm64.rpm", "rpm", b"\xed\xab\xee\xdb"),
}


def connect_packages(
    directory: Path, identity: dict[str, Any]
) -> tuple[dict[str, Any], dict[str, bytes]]:
    """Strict companion allowlist; every OS belongs to the exact verified Chrome run."""
    metadata = identity.get("connect")
    expected = set(CONNECT_PACKAGES)
    production = identity.get("backend") == "https://api.prettylisavpn.com"
    if production:
        expected.remove("macos")  # Owner authorized only unsigned macOS test builds.
    if not isinstance(metadata, dict) or set(metadata) != expected:
        raise ValueError("Complete verified Connect installer set required")
    result, payloads = {}, {}
    for key in sorted(expected):
        filename, kind, magic = CONNECT_PACKAGES[key]
        item = metadata[key]
        path = directory / filename
        if (
            not isinstance(item, dict)
            or path.is_symlink()
            or not path.is_file()
            or not 0 < path.stat().st_size <= 256 * 1024 * 1024
        ):
            raise ValueError("Invalid Connect installer")
        data = path.read_bytes()
        if (
            not data.startswith(magic)
            or item.get("file") != filename
            or item.get("package_kind") != kind
            or item.get("sha256") != hashlib.sha256(data).hexdigest()
            or item.get("bytes") != len(data)
            or item.get("signing") != "unsigned"
            or any(
                str(item.get(k)) != str(identity.get(k))
                for k in ("version", "backend", "source_sha", "run_id", "run_attempt")
            )
        ):
            raise ValueError("Connect build identity mismatch")
        result[key] = {
            "url": "/downloads/" + filename,
            "sha256": item["sha256"],
            "bytes": len(data),
            "signing": item["signing"],
            "package_kind": kind,
        }
        payloads[filename] = data
    return result, payloads


def sources(directory: Path, platform: str, version: str, sha: str) -> dict[str, bytes]:
    if platform == "chrome" and tuple(map(int, version.split("."))) < (0, 10, 0):
        return {}
    minimum = (0, 15, 0) if platform == "android" else (0, 18, 0)
    if platform in ("android", "windows") and tuple(map(int, version.split("."))) < minimum:
        return {}
    path = directory / SOURCES
    if path.is_symlink() or not path.is_file() or not 0 < path.stat().st_size <= 512 * 1024 * 1024:
        raise ValueError("Corresponding managed sources are required")
    with tarfile.open(path, "r:gz") as archive:
        names = {member.name.removeprefix("./"): member for member in archive}
        marker = names.get("identity.json" if platform == "windows" else "source-sha.txt")
        if marker is None or not marker.isfile() or marker.size > 4096:
            raise ValueError("Source identity missing")
        stream = archive.extractfile(marker)
        assert stream is not None
        identity = stream.read().decode("utf-8-sig")
        source_sha = (
            json.loads(identity)["source_sha"] if platform == "windows" else identity.strip()
        )
        if (
            source_sha != sha
            or "source/engines/managed/go.mod" not in names
            or (
                platform == "android-tv"
                and "source/apps/android-tv/AndroidManifest.xml" not in names
            )
            or (platform == "chrome" and "source/apps/chrome-extension/native/go.mod" not in names)
            or not any(name.startswith("licenses/") for name in names)
        ):
            raise ValueError("Corresponding source or license mismatch")
        if platform == "windows":
            notice = names.get("Wintun-Prebuilt-License.txt")
            if notice is None or not notice.isfile() or not 0 < notice.size <= 131072:
                raise ValueError("Archived Wintun license missing")
            notice_stream = archive.extractfile(notice)
            assert notice_stream is not None
            archived_notice = notice_stream.read()
    result = {f"{platform}-sources.tar.gz": path.read_bytes()}
    if platform == "windows":
        license_path = directory / "Wintun-Prebuilt-License.txt"
        if (
            license_path.is_symlink()
            or not license_path.is_file()
            or not 0 < license_path.stat().st_size <= 131072
        ):
            raise ValueError("Wintun binary redistribution license missing")
        result["windows-licenses.txt"] = license_path.read_bytes()
        if result["windows-licenses.txt"] != archived_notice:
            raise ValueError("Wintun license differs from corresponding archive")
    return result


def order(entry: dict[str, Any]) -> tuple[int, ...]:
    return (
        *map(int, entry["version"].split(".")),
        entry["run_id"],
        entry["run_attempt"],
    )


def archive_version(payload: bytes, platform: str, *, simulator: bool = False) -> str:
    """Check the actual extension/app, never infer installability from a ZIP suffix."""
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        names = archive.namelist()
        if len(names) != len(set(names)) or any(
            name.startswith(("/", "\\")) or "\\" in name or ".." in name.split("/")
            for name in names
        ):
            raise ValueError("Unsafe or duplicate archive paths")

        def read_metadata(name: str) -> bytes:
            if archive.getinfo(name).file_size > 65536:
                raise ValueError("Archive metadata too large")
            return archive.read(name)

        if platform == "chrome":
            manifest = json.loads(read_metadata("manifest.json"))
            if (
                manifest.get("manifest_version") != 3
                or manifest.get("name") != "PrettyLisaVPN"
                or manifest.get("background", {}).get("service_worker") != "background.js"
                or not {"background.js", "popup.html", "icon.png"}.issubset(names)
            ):
                raise ValueError("Expected the complete PrettyLisaVPN MV3 extension")
            version = manifest.get("version")
        else:
            prefix = "PrettyLisaVPN.app/" + ("Contents/" if platform == "macos" else "")
            info = plistlib.loads(read_metadata(prefix + "Info.plist"))
            executable = prefix + ("MacOS/" if platform == "macos" else "") + "PrettyLisaVPN"
            sdk = (
                "iphonesimulator" if simulator else "macosx" if platform == "macos" else "iphoneos"
            )
            if (
                info.get("CFBundleExecutable") != "PrettyLisaVPN"
                or info.get("CFBundlePackageType") != "APPL"
                or info.get("DTPlatformName") != sdk
                or executable not in names
                or not any(
                    name.startswith(prefix + "PlugIns/") and name.endswith("Info.plist")
                    for name in names
                )
            ):
                kind = "Simulator" if simulator else "device release"
                raise ValueError(f"Expected a {kind} app with its tunnel extension")
            version = info.get("CFBundleShortVersionString")
        if not isinstance(version, str) or not VERSION.fullmatch(version):
            raise ValueError("Invalid archive version")
        if platform == "chrome" and tuple(map(int, version.split("."))) >= (0, 10, 0):
            required = {
                "native/install.cmd",
                "native/install.ps1",
                "native/README.md",
                "native/build-identity.json",
            }
            if not required.issubset(names) or "nativeMessaging" not in manifest.get(
                "permissions", []
            ):
                raise ValueError("Chrome native bridge package is incomplete")
            bridge_name = "native/PrettyLisaVPN-ChromeBridge.exe"
            if "native/bridge.tar.xz" in names:
                with tarfile.open(
                    fileobj=io.BytesIO(archive.read("native/bridge.tar.xz")),
                    mode="r:xz",
                ) as packed:
                    entry = packed.next()
                    if (
                        entry is None
                        or entry.name != "PrettyLisaVPN-ChromeBridge.exe"
                        or not entry.isfile()
                        or entry.size > 64 * 1024 * 1024
                    ):
                        raise ValueError("Invalid Chrome bridge payload")
                    stream = packed.extractfile(entry)
                    if stream is None:
                        raise ValueError("Missing Chrome bridge payload")
                    bridge = stream.read()
                    if packed.next() is not None:
                        raise ValueError("Unexpected Chrome bridge payload member")
            elif bridge_name + ".gz" in names:
                with gzip.GzipFile(
                    fileobj=io.BytesIO(archive.read(bridge_name + ".gz"))
                ) as compressed:
                    bridge = compressed.read(64 * 1024 * 1024 + 1)
                if len(bridge) > 64 * 1024 * 1024:
                    raise ValueError("Chrome native bridge exceeds size limit")
            elif bridge_name in names:
                bridge = archive.read(bridge_name)
            else:
                raise ValueError("Chrome native bridge package is incomplete")
            native_identity = json.loads(read_metadata("native/build-identity.json"))
            original = json.loads(read_metadata("build-identity.json"))
            if (
                not bridge.startswith(b"MZ")
                or native_identity.get("version") != version
                or any(
                    native_identity.get(key) != original.get(key)
                    for key in ("source_sha", "run", "attempt")
                )
                or native_identity.get("sha256") != hashlib.sha256(bridge).hexdigest()
                or native_identity.get("bytes") != len(bridge)
            ):
                raise ValueError("Chrome native bridge identity mismatch")
        return version


def tv_packages(
    directory: Path, identity: dict[str, Any], primary: bytes
) -> tuple[dict[str, Any], dict[str, bytes]]:
    variants = {}
    files = {}
    for abi, name in {"arm64-v8a": DOWNLOADS["android-tv"], **TV_VARIANTS}.items():
        path = directory / f"app-{abi}-debug.apk"
        if path.is_symlink() or not 0 < path.stat().st_size <= 40_000_000:
            raise ValueError("Invalid TV APK")
        data = primary if abi == "arm64-v8a" else path.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        if identity["apk_digests"].get(abi) != digest:
            raise ValueError("TV APK checksum mismatch")
        with zipfile.ZipFile(io.BytesIO(data)) as apk:
            natives = {item for item in apk.namelist() if item.startswith("lib/")}
            if {item.split("/")[1] for item in natives} != {abi} or not {
                f"lib/{abi}/libgojni.so",
                f"lib/{abi}/libwg-go.so",
            }.issubset(natives):
                raise ValueError("TV APK architecture mismatch")
        if abi != "arm64-v8a":
            variants[abi] = {
                "url": "/dashboard/downloads/" + name,
                "bytes": len(data),
                "sha256": digest,
            }
            files[name] = data
    return variants, files


def validate(
    directory: Path,
    platform: str,
    sha: str,
    run: int,
    attempt: int,
    expected_backend: str | None = None,
) -> tuple[dict[str, Any], bytes, dict[str, bytes]]:
    if platform not in FILES or not re.fullmatch(r"[0-9a-f]{40}", sha) or run < 1 or attempt < 1:
        raise ValueError("Invalid build coordinates")
    identity = json.loads((directory / "build-identity.json").read_text(encoding="utf-8-sig"))
    if (
        identity["source_sha"] != sha
        or str(identity["run_id"]) != str(run)
        or str(identity["run_attempt"]) != str(attempt)
        or identity.get("pr_head_sha")
    ):
        raise ValueError("Build identity does not match the trusted develop push")
    if expected_backend is not None and (
        expected_backend
        not in ("https://api.prettylisavpn.com", "https://api.test.prettylisavpn.com")
        or identity.get("backend") != expected_backend
    ):
        raise ValueError("Client backend does not match the destination environment")
    television = platform == "android-tv"
    if television and (
        expected_backend != "https://api.test.prettylisavpn.com"
        or identity.get("platform") != "ANDROID_TV"
        or identity.get("build_type") != "debug"
    ):
        raise ValueError("Only testing TV builds are allowed")
    android = platform == "android" or television
    version = identity["version_name" if android else "version"]
    if not isinstance(version, str) or not VERSION.fullmatch(version):
        raise ValueError("Invalid client version")
    if android and (
        identity.get("application_id")
        != ("com.prettylisavpn.tv.dev" if television else "com.prettylisavpn.android.dev")
        or identity.get("apk") != FILES[platform]
        or identity.get("event") != "push"
    ):
        raise ValueError("Unexpected Android build")
    installed_windows = platform == "windows" and tuple(map(int, version.split("."))) >= (
        0,
        23,
        0,
    )
    if installed_windows and (
        identity.get("package_kind") != "nsis"
        or identity.get("installer") != "PrettyLisaVPN-Setup.exe"
    ):
        raise ValueError("Windows must be distributed as an installer")
    binary = directory / ("PrettyLisaVPN-Setup.exe" if installed_windows else FILES[platform])
    if binary.is_symlink() or not 0 < binary.stat().st_size <= 512 * 1024 * 1024:
        raise ValueError("Invalid binary file")
    payload = binary.read_bytes()
    digest = hashlib.sha256(payload).hexdigest()
    if digest != identity["apk_sha256" if android else "sha256"]:
        raise ValueError("Binary checksum mismatch")
    if not payload.startswith(b"MZ" if platform == "windows" else b"PK\x03\x04"):
        raise ValueError("Unexpected binary format")
    if platform in PACKAGE_KINDS:
        if (
            identity.get("event") != "push"
            or identity.get("package_kind") != PACKAGE_KINDS[platform]
            or archive_version(payload, platform) != version
        ):
            raise ValueError("Unexpected development archive identity")
        if platform == "chrome":
            with zipfile.ZipFile(io.BytesIO(payload)) as archive:
                build = json.loads(archive.read("build-identity.json"))
            if (
                build.get("source_sha"),
                str(build.get("run")),
                str(build.get("attempt")),
            ) != (sha, str(run), str(attempt)):
                raise ValueError("Extension source identity mismatch")
    compact_android = platform == "android" and tuple(map(int, version.split("."))) >= (
        0,
        15,
        1,
    )
    if compact_android:
        if len(payload) > 40_000_000:
            raise ValueError("Android APK exceeds 40 MB")
        if identity.get("abi") != "arm64-v8a" or identity.get("apk_bytes") != len(payload):
            raise ValueError("Expected the standalone ARM64 phone APK")
        with zipfile.ZipFile(io.BytesIO(payload)) as apk:
            natives = {name for name in apk.namelist() if name.startswith("lib/")}
            if {name.split("/")[1] for name in natives} != {"arm64-v8a"} or not {
                "lib/arm64-v8a/libgojni.so",
                "lib/arm64-v8a/libwg-go.so",
            }.issubset(natives):
                raise ValueError("Android native architecture mismatch")
    if not android and identity.get("bytes") != len(payload):
        raise ValueError("Binary size mismatch")
    companions = sources(directory, platform, version, sha)
    entry = {
        "version": version,
        "source_sha": sha,
        "run_id": run,
        "run_attempt": attempt,
        "sha256": digest,
        "bytes": len(payload),
        "url": "/dashboard/downloads/" + DOWNLOADS[platform],
        "published_at": datetime.now(UTC).isoformat(),
    }
    if identity.get("backend"):
        entry["backend"] = identity["backend"]
    if installed_windows:
        entry["package_kind"] = "nsis"
    if platform in PACKAGE_KINDS:
        entry["package_kind"] = PACKAGE_KINDS[platform]
    if compact_android:
        entry["abi"] = "arm64-v8a"
    if companions:
        entry["sources_url"] = f"/dashboard/downloads/{platform}-sources.tar.gz"
        entry["sources_sha256"] = hashlib.sha256(
            companions[f"{platform}-sources.tar.gz"]
        ).hexdigest()
        if platform == "windows":
            entry["licenses_url"] = "/dashboard/downloads/windows-licenses.txt"
            entry["licenses_sha256"] = hashlib.sha256(
                companions["windows-licenses.txt"]
            ).hexdigest()
    if television:
        variants, apks = tv_packages(directory, identity, payload)
        entry.update(package_kind="android-tv", abi="arm64-v8a", variants=variants)
        companions.update(apks)
    # Optional for legacy catalogs; new Apple CI packages always include it.
    # Both variants share the parent build coordinates and corresponding sources.
    if platform == "ios" and "simulator" in identity:
        metadata = identity["simulator"]
        path = directory / SIMULATOR_FILE
        if (
            not isinstance(metadata, dict)
            or path.is_symlink()
            or not path.is_file()
            or not 0 < path.stat().st_size <= 512 * 1024 * 1024
        ):
            raise ValueError("Invalid Simulator package")
        simulator_payload = path.read_bytes()
        simulator_digest = hashlib.sha256(simulator_payload).hexdigest()
        if (
            metadata.get("sha256") != simulator_digest
            or metadata.get("bytes") != len(simulator_payload)
            or archive_version(simulator_payload, "ios", simulator=True) != version
        ):
            raise ValueError("Simulator identity mismatch")
        companions[SIMULATOR_DOWNLOAD] = simulator_payload
        entry["simulator_url"] = "/dashboard/downloads/" + SIMULATOR_DOWNLOAD
        entry["simulator_sha256"] = simulator_digest
        entry["simulator_bytes"] = len(simulator_payload)
    if platform == "chrome" and (
        "installer" in identity or tuple(map(int, version.split("."))) >= (1, 1, 0)
    ):
        metadata = identity.get("installer")
        path = directory / CHROME_INSTALLER_FILE
        if (
            not isinstance(metadata, dict)
            or path.is_symlink()
            or not path.is_file()
            or not 0 < path.stat().st_size <= 128 * 1024 * 1024
        ):
            raise ValueError("Chrome unified installer required")
        installer = path.read_bytes()
        installer_digest = hashlib.sha256(installer).hexdigest()
        if (
            not installer.startswith(b"MZ")
            or metadata.get("sha256") != installer_digest
            or metadata.get("bytes") != len(installer)
            or metadata.get("package_kind") != "nsis"
        ):
            raise ValueError("Chrome installer identity mismatch")
        companions[CHROME_INSTALLER_DOWNLOAD] = installer
        entry["installer_url"] = "/dashboard/downloads/" + CHROME_INSTALLER_DOWNLOAD
        entry["installer_sha256"] = installer_digest
        entry["installer_bytes"] = len(installer)
    if platform == "chrome" and tuple(map(int, version.split("."))) >= (1, 2, 0):
        entry["connect"], installers = connect_packages(directory, identity)
        companions.update(installers)
    return entry, payload, companions


def publish(
    root: Path,
    directory: Path,
    platform: str,
    sha: str,
    run: int,
    attempt: int,
    expected_backend: str | None = None,
) -> str:
    # Only used on the Linux main server. A shared lock serializes both platforms.
    import fcntl

    entry, payload, companions = validate(directory, platform, sha, run, attempt, expected_backend)
    root.mkdir(parents=True, exist_ok=True)
    with (root / "publish.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        current = root / "current" / "index.json"
        catalog = json.loads(current.read_text()) if current.exists() else {"clients": {}}
        clients = catalog["clients"]
        previous = clients.get(platform)
        if previous:
            if order(entry) < order(previous):
                return "superseded"
            if order(entry) == order(previous):
                if any(
                    entry.get(key) != previous.get(key)
                    for key in (
                        "sha256",
                        "source_sha",
                        "sources_sha256",
                        "licenses_sha256",
                        "simulator_sha256",
                        "installer_sha256",
                        "connect",
                        "variants",
                    )
                ):
                    raise ValueError("Conflicting immutable build")
                return "unchanged"

        release = root / "releases" / platform / f"{run}-{attempt}"
        release.parent.mkdir(parents=True, exist_ok=True)
        if release.exists():
            if (
                json.loads((release / "identity.json").read_text())["source_sha"] != sha
                or hashlib.sha256((release / DOWNLOADS[platform]).read_bytes()).hexdigest()
                != entry["sha256"]
            ):
                raise ValueError("Conflicting stored build")
            for name, content in companions.items():
                if not (release / name).is_file() or (release / name).read_bytes() != content:
                    raise ValueError("Conflicting stored sources or licenses")
        else:
            stage = Path(tempfile.mkdtemp(prefix="pending-", dir=release.parent))
            (stage / DOWNLOADS[platform]).write_bytes(payload)
            for name, content in companions.items():
                (stage / name).write_bytes(content)
            (stage / "identity.json").write_text(json.dumps(entry))
            stage.rename(release)

        clients[platform] = entry
        snapshots = root / "snapshots"
        snapshots.mkdir(exist_ok=True)
        snapshot = Path(tempfile.mkdtemp(prefix="catalog-", dir=snapshots))
        for client, item in clients.items():
            target = (
                f"../../releases/{client}/{item['run_id']}-{item['run_attempt']}/"
                + DOWNLOADS[client]
            )
            (snapshot / DOWNLOADS[client]).symlink_to(target)
            for key in item.get("connect", {}):
                name = CONNECT_PACKAGES[key][0]
                (snapshot / name).symlink_to(
                    f"../../releases/{client}/{item['run_id']}-{item['run_attempt']}/{name}"
                )
            if client == "android-tv":
                for filename in TV_VARIANTS.values():
                    (snapshot / filename).symlink_to(
                        f"../../releases/{client}/{item['run_id']}-{item['run_attempt']}/{filename}"
                    )
            for key, name in (
                ("sources_sha256", f"{client}-sources.tar.gz"),
                ("licenses_sha256", "windows-licenses.txt"),
                ("simulator_sha256", SIMULATOR_DOWNLOAD),
                ("installer_sha256", CHROME_INSTALLER_DOWNLOAD),
            ):
                if key in item:
                    (snapshot / name).symlink_to(
                        f"../../releases/{client}/{item['run_id']}-{item['run_attempt']}/{name}"
                    )
        (snapshot / "index.json").write_text(
            json.dumps({"schema": 1, "clients": clients}, indent=2) + "\n"
        )
        # One pointer switches catalog and both binaries together. Readers never
        # see a partially copied APK/EXE; the other platform remains available.
        link = root / "current.next"
        link.unlink(missing_ok=True)
        link.symlink_to("snapshots/" + snapshot.name)
        link.replace(root / "current")
        return "published"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--platform", choices=FILES, required=True)
    parser.add_argument("--directory", type=Path, required=True)
    parser.add_argument("--sha", required=True)
    parser.add_argument("--run", type=int, required=True)
    parser.add_argument("--attempt", type=int, required=True)
    parser.add_argument("--backend", required=True)
    args = parser.parse_args()
    if os.geteuid() != 0:
        raise SystemExit("Run as root on the main server")
    root = Path("/opt/prettylisavpn/secrets/dashboard/downloads")
    if (root / "publish-backend").read_text().strip() != args.backend:
        raise SystemExit("Server publication destination mismatch")
    os.umask(0o077)
    result = publish(
        Path("/opt/prettylisavpn/secrets/dashboard/downloads"),
        args.directory,
        args.platform,
        args.sha,
        args.run,
        args.attempt,
        args.backend,
    )
    print(json.dumps({"platform": args.platform, "result": result, "run": args.run}))


if __name__ == "__main__":
    main()
