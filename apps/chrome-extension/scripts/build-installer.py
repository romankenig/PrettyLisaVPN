"""Bundle the current browser/native payload into one per-user Windows installer."""

import argparse
import hashlib
import json
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NAME = "PrettyLisaVPN-Chrome-Setup.exe"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--makensis", default="makensis")
    args = parser.parse_args()
    payload = ROOT / "dist"
    identity = json.loads((payload / "build-identity.json").read_text(encoding="utf-8"))
    native = json.loads((payload / "native/build-identity.json").read_text(encoding="utf-8"))
    for key in ("version", "backend", "source_sha", "run", "attempt"):
        if identity[key] != native[key]:
            raise ValueError("Browser/native installer identity mismatch")
    channels = {
        "https://api.test.prettylisavpn.com": "Test",
        "https://api.prettylisavpn.com": "Production",
    }
    channel = channels[identity["backend"]]
    prefix = "/D" if os.name == "nt" else "-D"
    output = payload / NAME
    subprocess.run(
        [
            args.makensis,
            *[
                prefix + key + "=" + value
                for key, value in {
                    "VERSION": identity["version"],
                    "CHANNEL": channel,
                    "PAYLOAD": str(payload),
                    "OUTPUT": str(output),
                }.items()
            ],
            str(ROOT / "installer/setup.nsi"),
        ],
        check=True,
    )
    data = output.read_bytes()
    (payload / "installer-identity.json").write_text(
        json.dumps(
            {
                **identity,
                "sha256": hashlib.sha256(data).hexdigest(),
                "bytes": len(data),
                "package_kind": "nsis",
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
