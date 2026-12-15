"""Limit the existing fleet key to the test host and the HA pair."""

from __future__ import annotations

import argparse
import os
import re
import stat
from pathlib import Path
from uuid import uuid4

RETIRED_SOURCE = "95.140.152.42"
TEST_SOURCE = "5.129.211.150"
HA_SOURCES = ("72.56.83.148", "62.83.149.83")


def prepare(existing: str, public_key: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9+/]{60,100}={0,2}", public_key):
        raise ValueError("invalid_fleet_public_key")
    pattern = re.compile(r"(?:^|\s)ssh-ed25519 " + re.escape(public_key) + r"(?:\s|$)")
    lines = existing.splitlines(keepends=True)
    matches = [index for index, line in enumerate(lines) if pattern.search(line)]
    if len(matches) != 1:
        raise ValueError("one_existing_fleet_key_required")
    index = matches[0]
    line = lines[index]
    options = line[: line.index("ssh-ed25519 ")]
    sources = list(re.finditer(r'(?:^|,)from="([^"]+)"', options))
    if len(sources) != 1:
        raise ValueError("explicit_source_restriction_required")
    source = sources[0]
    addresses = source.group(1).split(",")
    updated = [TEST_SOURCE, *HA_SOURCES]
    if len(set(addresses)) != len(addresses) or set(addresses) not in (
        {RETIRED_SOURCE, TEST_SOURCE},
        {RETIRED_SOURCE, *updated},
        set(updated),
    ):
        raise ValueError("unexpected_existing_sources")
    start, end = source.span(1)
    lines[index] = line[:start] + ",".join(updated) + line[end:]
    return "".join(lines)


def main() -> None:
    import pwd

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--user", choices=("root", "vpnadmin"), required=True)
    parser.add_argument("--public-key", required=True)
    args = parser.parse_args()
    if os.geteuid() != 0:
        raise SystemExit("root_required")
    path = Path(pwd.getpwnam(args.user).pw_dir) / ".ssh/authorized_keys"
    before = path.lstat()
    if not stat.S_ISREG(before.st_mode):
        raise SystemExit("regular_authorized_keys_required")
    existing = path.read_text()
    updated = prepare(existing, args.public_key)
    if updated == existing:
        print("already_enrolled")
        return
    os.umask(0o077)
    identifier = uuid4().hex
    backup = path.with_name("authorized_keys.before-ha-" + identifier)
    with backup.open("x") as stream:
        stream.write(existing)
        stream.flush()
        os.fsync(stream.fileno())
    temporary = path.with_name("authorized_keys.pending-ha-" + identifier)
    with temporary.open("x") as stream:
        stream.write(updated)
        stream.flush()
        os.fsync(stream.fileno())
    os.chown(temporary, before.st_uid, before.st_gid)
    if path.read_text() != existing or path.lstat().st_ino != before.st_ino:
        temporary.unlink()
        raise SystemExit("authorized_keys_changed_concurrently")
    temporary.replace(path)
    print("ha_sources_enrolled")


if __name__ == "__main__":
    main()
