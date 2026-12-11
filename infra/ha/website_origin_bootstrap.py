"""Prepare atomic current aliases in the existing private website origin, once."""

import ctypes
import os
import shutil
import tempfile
from pathlib import Path

from website_publication import RESERVED, ROOT, identity


def bootstrap(root: Path) -> None:
    import fcntl

    with (root / "publish.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        current = root / "current"
        releases = root / "releases"
        if not current.exists():
            identity(root)
            entries = [p for p in root.iterdir() if p.name not in RESERVED]
            if any(p.is_symlink() or p.name.startswith(".") for p in entries):
                raise ValueError("unexpected_origin_entry")
            releases.mkdir(exist_ok=True, mode=0o755)
            release = releases / "imported-origin"
            with tempfile.TemporaryDirectory(dir=releases) as temporary:
                snapshot = Path(temporary) / "site"
                snapshot.mkdir(mode=0o755)
                for entry in entries:
                    if entry.is_dir():
                        shutil.copytree(entry, snapshot / entry.name)
                    else:
                        shutil.copy2(entry, snapshot / entry.name)
                identity(snapshot)
                snapshot.rename(release)
            current.symlink_to("releases/imported-origin")
        identity(current)
        backup = releases / "original-origin-entries"
        backup.mkdir(exist_ok=True, mode=0o755)
        for entry in current.iterdir():
            alias = root / entry.name
            target = "current/" + entry.name
            if alias.is_symlink():
                if os.readlink(alias) != target:
                    raise ValueError("unexpected_origin_alias")
                continue
            if not alias.exists():
                alias.symlink_to(target)
                continue
            temporary_alias = root / ".origin-alias-next"
            temporary_alias.symlink_to(target)
            libc = ctypes.CDLL(None, use_errno=True)
            if libc.renameat2(-100, os.fsencode(temporary_alias), -100, os.fsencode(alias), 2):
                raise OSError(ctypes.get_errno(), "origin alias exchange failed")
            temporary_alias.rename(backup / entry.name)


if __name__ == "__main__":
    os.umask(0o022)
    bootstrap(ROOT)
    print("Existing private origin now follows atomic current aliases")
