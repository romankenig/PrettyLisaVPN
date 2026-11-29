"""Transfer invariants and optional real Valkey Unix-socket acceptance."""

import json
import os
import time
import unittest
from unittest.mock import Mock

from cache_transfer import check_clocks, decode_payload, export_cache, restore_cache


def payload() -> bytes:
    return b'{"schema_version":1,"entries":[{"key":"aw==","dump":"dg==","expires_at_ms":0}]}'


class CacheTransferTests(unittest.TestCase):
    def test_scan_duplicates_and_disappeared_keys(self) -> None:
        source = Mock()
        source.execute_command.side_effect = [
            (7, [b"a", b"gone"]),
            (b"dump\x00\xff", -1),
            None,
            (0, [b"a", b"b"]),
            (b"value", 123456),
        ]
        self.assertEqual(
            decode_payload(export_cache(source)),
            [(b"a", b"dump\x00\xff", 0), (b"b", b"value", 123456)],
        )
        self.assertEqual(source.execute_command.call_count, 5)

    def test_all_payload_records_checked_before_writes(self) -> None:
        document = json.loads(payload())
        document["entries"].append({"key": "invalid!", "dump": "dg==", "expires_at_ms": 1})
        target = Mock()
        with self.assertRaisesRegex(ValueError, "^invalid_cache_transfer$"):
            restore_cache(target, json.dumps(document).encode())
        target.execute_command.assert_not_called()

    def test_duplicates_and_invalid_expiry_are_rejected(self) -> None:
        for expiry in (True, -1, 1.5, "1", 2**53):
            document = json.loads(payload())
            document["entries"][0]["expires_at_ms"] = expiry
            with self.assertRaises(ValueError):
                decode_payload(json.dumps(document).encode())
        document = json.loads(payload())
        document["entries"] *= 2
        with self.assertRaises(ValueError):
            decode_payload(json.dumps(document).encode())

    def test_nonempty_or_replica_target_is_never_modified(self) -> None:
        for replies in ([[b"slave"]], [[b"master"], 1]):
            target = Mock()
            target.execute_command.side_effect = replies
            with self.assertRaises(RuntimeError):
                restore_cache(target, payload())
            self.assertEqual(target.execute_command.call_count, len(replies))

    def test_restore_error_is_redacted_and_keeps_target_fenced(self) -> None:
        target = Mock()
        target.execute_command.side_effect = [[b"master"], 0, RuntimeError("private-key-content")]
        with self.assertRaisesRegex(RuntimeError, "^cache_restore_failed_keep_target_fenced$"):
            restore_cache(target, payload())
        self.assertEqual(target.execute_command.call_count, 3)

    def test_clock_skew_blocks_transfer(self) -> None:
        source, target = Mock(), Mock()
        source.execute_command.side_effect = [(100, 0), (100, 100000)]
        target.execute_command.return_value = (110, 0)
        with self.assertRaisesRegex(RuntimeError, "cache_clock_skew"):
            check_clocks(source, target)


@unittest.skipUnless(os.getenv("CACHE_TRANSFER_SOCKET_DIR"), "isolated Valkey sockets required")
class RealCacheTransferTests(unittest.TestCase):
    def test_binary_types_expiry_and_collision_guards(self) -> None:
        import redis

        directory = os.environ["CACHE_TRANSFER_SOCKET_DIR"]
        source = redis.Redis(unix_socket_path=directory + "/source.sock", socket_timeout=3)
        target = redis.Redis(unix_socket_path=directory + "/target.sock", socket_timeout=3)
        try:
            self.assertEqual(source.dbsize(), 0)
            self.assertEqual(target.dbsize(), 0)
            source.set(b"binary\x00\xff", b"value\x00\xff")
            source.hset("hash", mapping={b"field\xff": b"data\x00"})
            source.rpush("list", b"a", b"b")
            source.set("ttl", "limited", px=30000)
            source.set("expired", "skip", px=200)
            expiry = source.pexpiretime("ttl")
            check_clocks(source, target)
            snapshot = export_cache(source)
            time.sleep(0.3)
            self.assertEqual(restore_cache(target, snapshot), {"restored": 4, "expired_skipped": 1})
            self.assertEqual(target.get(b"binary\x00\xff"), b"value\x00\xff")
            self.assertEqual(target.pttl(b"binary\x00\xff"), -1)
            self.assertEqual(target.hgetall("hash"), source.hgetall("hash"))
            self.assertEqual(target.lrange("list", 0, -1), [b"a", b"b"])
            self.assertEqual(target.pexpiretime("ttl"), expiry)
            self.assertIsNone(target.get("expired"))
            with self.assertRaisesRegex(RuntimeError, "cache_destination_not_empty"):
                restore_cache(target, snapshot)
        finally:
            source.close()
            target.close()


if __name__ == "__main__":
    unittest.main()
