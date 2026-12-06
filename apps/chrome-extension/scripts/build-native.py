"""Build the Windows browser proxy from the same sources as the extension."""

import argparse
import hashlib
import io
import json
import lzma
import os
import shutil
import subprocess
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--go", default="go")
    args = parser.parse_args()
    identity = json.loads(
        (ROOT / "dist/build-identity.json").read_text(encoding="utf-8")
    )
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    if identity["version"] != version:
        raise ValueError("Build extension before native packaging")
    target = ROOT / "dist/native"
    target.mkdir(exist_ok=True)
    binary = target / "PrettyLisaVPN-ChromeBridge.exe"
    subprocess.run(
        [
            args.go,
            "build",
            "-trimpath",
            "-ldflags",
            f"-s -w -checklinkname=0 -H=windowsgui -X main.version={version}",
            "-o",
            str(binary),
            ".",
        ],
        cwd=ROOT / "native",
        env={**os.environ, "GOOS": "windows", "GOARCH": "amd64", "CGO_ENABLED": "0"},
        check=True,
    )
    for name in ("install.cmd", "install.ps1", "README.md"):
        shutil.copyfile(ROOT / "native" / name, target / name)
    shutil.copyfile(ROOT / "extension-keys.json", target / "extension-keys.json")
    for name in ("install.cmd", "setup.ps1", "finish.ps1"):
        shutil.copyfile(ROOT / "installer" / name, ROOT / "dist" / name)
    backend = identity.get("backend")
    if backend not in (
        "https://api.test.prettylisavpn.com",
        "https://api.prettylisavpn.com",
    ):
        raise ValueError("Unknown source download origin")
    readme = target / "README.md"
    readme.write_text(
        readme.read_text(encoding="utf-8").replace(
            "SOURCE_DOWNLOAD", backend + "/dashboard/downloads/chrome-sources.tar.gz"
        ),
        encoding="utf-8",
    )
    payload = binary.read_bytes()
    # Windows' bundled tar.exe reads xz; no extra decompressor or protocol loss.
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w") as archive:
        entry = tarfile.TarInfo(binary.name)
        entry.size = len(payload)
        entry.mode = 0o644
        archive.addfile(entry, io.BytesIO(payload))
    (target / "bridge.tar.xz").write_bytes(lzma.compress(buffer.getvalue(), preset=9))
    binary.unlink()
    (target / "build-identity.json").write_text(
        json.dumps(
            {
                **identity,
                "sha256": hashlib.sha256(payload).hexdigest(),
                "bytes": len(payload),
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
