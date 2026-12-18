"""Construct one unsigned TV APK from four verified unsigned outputs of one CI build."""

import hashlib
from pathlib import Path
from zipfile import ZipFile

ABIS = ("arm64-v8a", "armeabi-v7a", "x86", "x86_64")


def combine(directory: Path, output: Path) -> None:
    """Use only the ABI-specific libraries from subsequent APKs. Align and sign afterwards."""
    shared: dict[str, bytes] = {}
    libraries: set[str] = set()
    with ZipFile(output, "x") as target:
        for abi in ABIS:
            with ZipFile(directory / f"{abi}.apk") as source:
                names = source.namelist()
                if len(names) != len(set(names)) or "AndroidManifest.xml" not in names:
                    raise ValueError("invalid_tv_input")
                current: dict[str, bytes] = {}
                native: set[str] = set()
                for item in source.infolist():
                    name = item.filename
                    data = source.read(item)
                    if name.startswith("lib/"):
                        if not name.startswith(f"lib/{abi}/") or not name.endswith(".so"):
                            raise ValueError("unexpected_native_library")
                        native.add(name.split("/", 2)[2])
                    else:
                        current[name] = hashlib.sha256(data).digest()
                        if shared:
                            continue
                    target.writestr(item, data)
                if not native or (libraries and native != libraries):
                    raise ValueError("inconsistent_tv_libraries")
                if shared and shared != current:
                    raise ValueError("inconsistent_tv_payload")
                shared, libraries = current, native
