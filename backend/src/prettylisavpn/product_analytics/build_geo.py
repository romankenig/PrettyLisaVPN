"""Compile DB-IP Country Lite (CC BY 4.0) into sorted address ranges."""

import gzip
import sys
from ipaddress import ip_address
from pathlib import Path


def build(source: Path, destination: Path) -> None:
    with gzip.open(source, "rt", encoding="ascii") as rows, destination.open("wb") as target:
        previous = -1
        for line in rows:
            left, right, code = line.strip().split(",")
            start, end = ip_address(left), ip_address(right)
            if (
                start.version != end.version
                or int(start) > int(end)
                or len(code) != 2
                or not code.isalpha()
            ):
                raise ValueError("invalid_country_record")
            prefix = start.version << 128
            if prefix + int(start) <= previous:
                raise ValueError("unordered_country_record")
            previous = prefix + int(end)
            target.write((prefix + int(start)).to_bytes(17))
            target.write(previous.to_bytes(17))
            target.write(code.upper().encode("ascii"))


if __name__ == "__main__":
    build(Path(sys.argv[1]), Path(sys.argv[2]))
