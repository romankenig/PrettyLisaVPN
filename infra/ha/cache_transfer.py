"""Bounded binary-safe Valkey transfer during an externally verified write freeze.

This module neither freezes writers nor changes roles. Its payload contains secrets:
pipe it directly into authenticated encryption; never log or retain it as plaintext.
Authenticate/decrypt the complete payload before restore into a fenced empty target.
"""

from __future__ import annotations

import base64
import binascii
import json
from typing import Any, Protocol

MAX_KEYS = 100_000
MAX_PAYLOAD = 32 * 1024 * 1024
MAX_CLOCK_SKEW_MS = 1_000

CAPTURE = """
local value = redis.call('DUMP', KEYS[1])
if not value then return false end
return {value, redis.call('PEXPIRETIME', KEYS[1])}
"""

RESTORE = """
local expiry = tonumber(ARGV[1])
local now = redis.call('TIME')
local now_ms = tonumber(now[1]) * 1000 + math.floor(tonumber(now[2]) / 1000)
if expiry > 0 and expiry <= now_ms then return 0 end
if expiry == 0 then
  redis.call('RESTORE', KEYS[1], 0, ARGV[2])
else
  redis.call('RESTORE', KEYS[1], ARGV[1], ARGV[2], 'ABSTTL')
end
return 1
"""


class Cache(Protocol):
    def execute_command(self, *args: object) -> Any: ...


def server_time_ms(client: Cache) -> int:
    seconds, micros = client.execute_command("TIME")
    return int(seconds) * 1000 + int(micros) // 1000


def check_clocks(source: Cache, destination: Cache) -> None:
    """Bound the destination time within two source observations before transfer."""
    before = server_time_ms(source)
    target = server_time_ms(destination)
    after = server_time_ms(source)
    if (
        not 0 <= after - before <= MAX_CLOCK_SKEW_MS
        or not before - MAX_CLOCK_SKEW_MS <= target <= after + MAX_CLOCK_SKEW_MS
    ):
        raise RuntimeError("cache_clock_skew")


def export_cache(source: Cache) -> bytes:
    """SCAN is deduplicated; DUMP and absolute expiry are captured atomically."""
    entries = []
    seen: set[bytes] = set()
    size = 0
    cursor = 0
    while True:
        cursor, keys = source.execute_command("SCAN", cursor, "COUNT", 100)
        for key in keys:
            if not isinstance(key, bytes):
                raise ValueError("binary_cache_client_required")
            if key in seen:
                continue
            seen.add(key)
            if len(seen) > MAX_KEYS:
                raise ValueError("cache_transfer_limit")
            captured = source.execute_command("EVAL_RO", CAPTURE, 1, key)
            if captured is None or captured is False:
                continue
            value, expiry = captured
            if not isinstance(value, bytes) or type(expiry) is not int or expiry < -1:
                raise ValueError("invalid_cache_capture")
            # -1 is persistent; zero in the transfer is the explicit persistent sentinel.
            entry = {
                "key": base64.b64encode(key).decode("ascii"),
                "dump": base64.b64encode(value).decode("ascii"),
                "expires_at_ms": 0 if expiry == -1 else expiry,
            }
            size += len(json.dumps(entry))
            if size > MAX_PAYLOAD - 1024:
                raise ValueError("cache_transfer_limit")
            entries.append(entry)
        if int(cursor) == 0:
            break
    return json.dumps({"schema_version": 1, "entries": entries}, separators=(",", ":")).encode()


def decode_payload(payload: bytes) -> list[tuple[bytes, bytes, int]]:
    """Validate every record before the first destination write; errors omit data."""
    if len(payload) > MAX_PAYLOAD:
        raise ValueError("cache_transfer_limit")
    try:
        document = json.loads(payload)
        if (
            not isinstance(document, dict)
            or set(document) != {"schema_version", "entries"}
            or type(document["schema_version"]) is not int
            or document["schema_version"] != 1
            or not isinstance(document["entries"], list)
            or len(document["entries"]) > MAX_KEYS
        ):
            raise ValueError
        decoded = []
        seen: set[bytes] = set()
        for entry in document["entries"]:
            if not isinstance(entry, dict) or set(entry) != {"key", "dump", "expires_at_ms"}:
                raise ValueError
            key = base64.b64decode(entry["key"], validate=True)
            value = base64.b64decode(entry["dump"], validate=True)
            expiry = entry["expires_at_ms"]
            if key in seen or not value or type(expiry) is not int or not 0 <= expiry < 2**53:
                raise ValueError
            seen.add(key)
            decoded.append((key, value, expiry))
        return decoded
    except (ValueError, TypeError, KeyError, binascii.Error):
        raise ValueError("invalid_cache_transfer") from None


def restore_cache(destination: Cache, payload: bytes) -> dict[str, int]:
    """No REPLACE or FLUSH: a partial failure stays fenced for explicit recovery."""
    records = decode_payload(payload)
    role = destination.execute_command("ROLE")
    if not role or role[0] not in (b"master", "master"):
        raise RuntimeError("cache_destination_not_primary")
    if int(destination.execute_command("DBSIZE")) != 0:
        raise RuntimeError("cache_destination_not_empty")
    restored = 0
    skipped = 0
    for key, value, expiry in records:
        try:
            result = destination.execute_command("EVAL", RESTORE, 1, key, expiry, value)
        except Exception:
            raise RuntimeError("cache_restore_failed_keep_target_fenced") from None
        if result == 1:
            restored += 1
        elif result == 0:
            skipped += 1
        else:
            raise RuntimeError("cache_restore_invalid_result_keep_target_fenced")
    return {"restored": restored, "expired_skipped": skipped}
