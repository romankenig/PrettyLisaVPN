"""Build the browser-only Connect component from this checkout on every desktop OS.

No downloaded executables: all transports use the existing pinned managed core.
macOS packages are unsigned test builds until Developer ID/notarization is available.
"""

import argparse
import base64
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
HOST = "com.prettylisavpn.chrome"
APP_HOST = "com.prettylisavpn.connect"
BACKENDS = ("https://api.prettylisavpn.com", "https://api.test.prettylisavpn.com")


def origins():
    keys = json.loads((ROOT / "extension-keys.json").read_text())
    return [
        "chrome-extension://"
        + "".join(
            chr(97 + int(c, 16))
            for c in hashlib.sha256(base64.b64decode(keys[channel])).hexdigest()[:32]
        )
        + "/"
        for channel in ("test", "production", "store")
    ]


def manifest(binary):
    return {
        "name": HOST,
        "description": "PrettyLisaVPN browser-only connection component",
        "path": str(binary),
        "type": "stdio",
        "allowed_origins": origins(),
    }


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")


def build_binary(go, platform, arch, path, version):
    flags = f"-s -w -checklinkname=0 -X main.version={version}"
    if platform == "windows":
        flags += " -H=windowsgui"
    subprocess.run(
        [go, "build", "-trimpath", "-ldflags", flags, "-o", str(path), "."],
        cwd=ROOT / "native",
        check=True,
        env={**os.environ, "GOOS": platform, "GOARCH": arch, "CGO_ENABLED": "0"},
    )


def stage_unix(stage, platform, binary, version):
    home = (
        PurePosixPath("/Library/Application Support/PrettyLisaVPN/Connect")
        if platform == "darwin"
        else PurePosixPath("/opt/prettylisavpn-connect")
    ) / version
    installed = home / "PrettyLisaVPN-ChromeBridge"
    destination = stage.joinpath(*home.parts[1:])
    destination.mkdir(parents=True)
    shutil.copyfile(binary, destination / installed.name)
    (destination / installed.name).chmod(0o755)
    config = manifest(installed)
    write_json(destination / "native-host.json", config)
    directories = (
        [
            "Library/Google/Chrome/NativeMessagingHosts",
            "Library/Google/ChromeForTesting/NativeMessagingHosts",
            "Library/Application Support/Chromium/NativeMessagingHosts",
        ]
        if platform == "darwin"
        else [
            "etc/opt/chrome/native-messaging-hosts",
            "etc/opt/chrome_for_testing/native-messaging-hosts",
            "etc/chromium/native-messaging-hosts",
        ]
    )
    for folder in directories:
        write_json(stage / folder / (HOST + ".json"), config)
        write_json(stage / folder / (APP_HOST + ".json"), {**config, "name": APP_HOST})
    return destination


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--platform", choices=("windows", "linux", "darwin"), required=True
    )
    parser.add_argument("--arch", choices=("amd64", "arm64"), default="amd64")
    parser.add_argument("--backend", required=True)
    parser.add_argument("--output", type=Path, default=ROOT / "dist/connect")
    parser.add_argument("--go", default="go")
    parser.add_argument("--makensis", default="makensis")
    parser.add_argument(
        "--app",
        type=Path,
        help="Optional macOS app to include in a full test installer",
    )
    parser.add_argument(
        "--payload-only", action="store_true", help="Prepare Windows full-app resources"
    )
    args = parser.parse_args()
    fixture = (
        args.payload_only
        and args.platform == "windows"
        and args.backend == "http://127.0.0.1:8000"
        and os.environ.get("VITE_UI_REVIEW_VPN") == "1"
    )
    if args.backend not in BACKENDS and not fixture:
        parser.error(
            "A supported backend or the isolated Windows UI fixture is required"
        )
    if args.payload_only or args.app:
        source_platform = "windows" if args.payload_only else "macos"
        sources_url = (
            args.backend + f"/dashboard/downloads/{source_platform}-sources.tar.gz"
        )
    else:
        sources_url = (
            args.backend.replace("://api.", "://") + "/downloads/chrome-sources.tar.gz"
        )
    version = json.loads((ROOT / "package.json").read_text())["version"]
    sha = subprocess.check_output(
        ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True
    ).strip()
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    identity = {
        "version": version,
        "backend": args.backend,
        "source_sha": sha,
        "run": os.environ.get("GITHUB_RUN_ID"),
        "attempt": os.environ.get("GITHUB_RUN_ATTEMPT"),
    }
    packages = {}
    with tempfile.TemporaryDirectory(prefix="pl-connect-") as temporary:
        work = Path(temporary)
        binary = work / (
            "PrettyLisaVPN-ChromeBridge.exe"
            if args.platform == "windows"
            else "PrettyLisaVPN-ChromeBridge"
        )
        build_binary(
            args.go,
            args.platform,
            "amd64" if args.platform == "darwin" else args.arch,
            binary,
            version,
        )
        if args.platform == "darwin":
            other = work / "bridge-arm64"
            build_binary(args.go, "darwin", "arm64", other, version)
            universal = work / "universal"
            subprocess.run(
                ["lipo", "-create", str(binary), str(other), "-output", str(universal)],
                check=True,
            )
            universal.replace(binary)
            subprocess.run(
                ["codesign", "--force", "--sign", "-", str(binary)], check=True
            )
        digest = hashlib.sha256(binary.read_bytes()).hexdigest()
        if args.platform == "windows":
            payload = output / "windows-payload"
            payload.mkdir(exist_ok=True)
            shutil.copyfile(binary, payload / binary.name)
            write_json(payload / "native-host.json", manifest(binary.name))
            write_json(
                payload / "app-native-host.json",
                {**manifest(binary.name), "name": APP_HOST},
            )
            write_json(payload / "build-identity.json", {**identity, "sha256": digest})
            (payload / "README.txt").write_text(
                "PrettyLisaVPN Connect: browser-only, no system routes or drivers.\n"
                "Corresponding source and dependency licenses: " + sources_url + "\n",
                encoding="utf-8",
            )
            if args.payload_only:
                return
            filename = "chrome-connect-windows.exe"
            prefix = "/D" if os.name == "nt" else "-D"
            subprocess.run(
                [
                    args.makensis,
                    *[
                        prefix + k + "=" + v
                        for k, v in {
                            "VERSION": version,
                            "BUILD": version + "-" + digest[:12],
                            "PAYLOAD": str(payload),
                            "OUTPUT": str(output / filename),
                        }.items()
                    ],
                    str(ROOT / "installer/connect.nsi"),
                ],
                check=True,
            )
            packages["windows"] = (filename, "nsis", "unsigned")
        else:
            stage = work / "stage"
            stage.mkdir()
            destination = stage_unix(stage, args.platform, binary, version)
            write_json(
                destination / "build-identity.json", {**identity, "sha256": digest}
            )
            (destination / "README.txt").write_text(
                "PrettyLisaVPN Connect. Browser-only, no system routes.\nSources and licenses: "
                + sources_url
                + "\n",
                encoding="utf-8",
            )
            if args.platform == "darwin":
                filename = "chrome-connect-macos.pkg"
                subprocess.run(
                    [
                        "pkgbuild",
                        "--root",
                        str(stage),
                        "--identifier",
                        "com.prettylisavpn.connect",
                        "--version",
                        version,
                        "--install-location",
                        "/",
                        "--ownership",
                        "recommended",
                        str(output / filename),
                    ],
                    check=True,
                )
                if args.app:
                    # Keep separate receipts: upgrading Connect must never take
                    # ownership of, downgrade or remove the full application.
                    import plistlib

                    app = args.app.resolve()
                    app_version = plistlib.loads(
                        (app / "Contents/Info.plist").read_bytes()
                    )["CFBundleShortVersionString"]
                    app_package = work / "application.pkg"
                    subprocess.run(
                        [
                            "pkgbuild",
                            "--component",
                            str(app),
                            "--identifier",
                            "com.prettylisavpn.macos",
                            "--version",
                            app_version,
                            "--install-location",
                            "/Applications",
                            str(app_package),
                        ],
                        check=True,
                    )
                    full = output / "PrettyLisaVPN-macOS-with-Connect-unsigned.pkg"
                    subprocess.run(
                        [
                            "productbuild",
                            "--package",
                            str(app_package),
                            "--package",
                            str(output / filename),
                            str(full),
                        ],
                        check=True,
                    )
                packages["macos"] = (filename, "pkg", "unsigned")
            else:
                control = stage / "DEBIAN"
                control.mkdir()
                (control / "control").write_text(
                    f"Package: prettylisavpn-connect\nVersion: {version}\nArchitecture: {args.arch}\n"
                    "Maintainer: PrettyLisaVPN <support@prettylisavpn.com>\nSection: net\nPriority: optional\n"
                    "Description: PrettyLisaVPN browser-only connection component\n",
                    encoding="utf-8",
                )
                filename = f"chrome-connect-linux-{args.arch}.deb"
                subprocess.run(
                    [
                        "dpkg-deb",
                        "--root-owner-group",
                        "--build",
                        str(stage),
                        str(output / filename),
                    ],
                    check=True,
                )
                packages[f"linux_{args.arch}_deb"] = (filename, "deb", "unsigned")
                # The same immutable staged payload also serves Fedora/RHEL.
                shutil.rmtree(control)
                rpm_root = work / "rpm"
                rpm_root.mkdir()
                architecture = "x86_64" if args.arch == "amd64" else "aarch64"
                spec = work / "connect.spec"
                files = "\n".join(
                    '"/' + p.relative_to(stage).as_posix() + '"'
                    for p in sorted(stage.rglob("*"))
                    if p.is_file()
                )
                spec.write_text(
                    f'''Name: prettylisavpn-connect
Version: {version}
Release: 1
Summary: PrettyLisaVPN browser-only connection component
License: MIT AND MPL-2.0 AND Apache-2.0 AND BSD-3-Clause
BuildArch: {architecture}
AutoReqProv: no
%description
All connection methods for the PrettyLisaVPN Chrome extension.
%install
mkdir -p "%{{buildroot}}"
cp -a "{stage}/." "%{{buildroot}}/"
%files
%defattr(-,root,root,-)
{files}
''',
                    encoding="utf-8",
                )
                subprocess.run(
                    [
                        "rpmbuild",
                        "-bb",
                        "--target",
                        architecture,
                        "--define",
                        f"_topdir {rpm_root}",
                        "--define",
                        "__os_install_post %{nil}",
                        str(spec),
                    ],
                    check=True,
                )
                filename = f"chrome-connect-linux-{args.arch}.rpm"
                built = list((rpm_root / "RPMS").rglob("*.rpm"))
                if len(built) != 1:
                    raise ValueError("Expected exactly one Connect RPM")
                shutil.copyfile(built[0], output / filename)
                packages[f"linux_{args.arch}_rpm"] = (filename, "rpm", "unsigned")
        for key, (filename, kind, signing) in packages.items():
            data = (output / filename).read_bytes()
            write_json(
                output / (key + "-identity.json"),
                {
                    **identity,
                    "file": filename,
                    "package_kind": kind,
                    "signing": signing,
                    "sha256": hashlib.sha256(data).hexdigest(),
                    "bytes": len(data),
                },
            )


if __name__ == "__main__":
    main()
