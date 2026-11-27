"""Opt-in, account-scoped payment diagnostics. Never records browser traffic or secrets.

Server operators arm a single trace through private Valkey access. There is no public
control endpoint. Capture expires within 30 minutes; redacted records expire in an hour.
"""

import asyncio
import json
import re
from collections.abc import AsyncIterator, Awaitable
from contextlib import asynccontextmanager
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Any, cast
from urllib.parse import urlsplit
from uuid import UUID

from redis.asyncio import Redis

REDACTED = "[redacted]"
_current: ContextVar[tuple["PlategaTrace", UUID, UUID] | None] = ContextVar(
    "platega_trace", default=None
)
_safe_numbers = {"amount", "rate", "type", "paymentMethod", "interval", "intervalCount"}
_safe_strings = {
    "status",
    "currency",
    "currencyCode",
    "paymentMethod",
    "expiresIn",
    "code",
    "timeZoneId",
}
_identities = {"id", "transactionId", "payload", "recordId", "subscriptionId", "traceId"}
_objects = {"paymentDetails", "data", "chargeMetrics"}
_urls = {"redirect", "url", "return", "failedUrl", "payformSuccessUrl", "qr"}


def redact(value: object, key: str = "", depth: int = 0) -> object:
    """Allowlist business fields; unknown values and all customer metadata are masked."""
    if depth > 8:
        return "[depth limit]"
    if value is None:
        return None
    if key in _urls and isinstance(value, str):
        try:
            url = urlsplit(value)
            if url.scheme == "https" and url.hostname and not url.username and not url.password:
                return {"scheme": "https", "host": url.hostname, "path_query": REDACTED}
        except ValueError:
            pass
        return REDACTED
    if isinstance(value, dict):
        if key and key not in _objects:
            return REDACTED
        return {str(k)[:80]: redact(v, str(k), depth + 1) for k, v in list(value.items())[:80]}
    if isinstance(value, list):
        # Provider ledger export can contain other customers: never retain its contents.
        return "[list omitted]"
    if key in _safe_numbers and type(value) in (int, float):
        return value
    if (
        key in _safe_strings
        and isinstance(value, str)
        and re.fullmatch(r"[A-Za-z0-9_:.-]{1,80}", value)
    ):
        return value
    if key in _identities and isinstance(value, str):
        try:
            return str(UUID(value))
        except ValueError:
            pass
    return REDACTED


def body_view(content: bytes) -> object:
    if len(content) > 64_000:
        return "[body omitted: size limit]"
    try:
        return redact(json.loads(content))
    except (ValueError, UnicodeError):
        return "[non-JSON body omitted]"


class PlategaTrace:
    def __init__(self, redis: Redis, origin: str) -> None:
        if origin not in ("https://prettylisavpn.com", "https://test.prettylisavpn.com"):
            raise ValueError("Invalid trace origin")
        self.redis = redis
        self.prefix = "billing:platega:trace:" + urlsplit(origin).netloc
        self.control_key = self.prefix + ":control"

    @asynccontextmanager
    async def operation(self, account: UUID, operation: UUID) -> AsyncIterator[None]:
        selected = None
        try:
            async with asyncio.timeout(0.2):
                raw = await self.redis.get(self.control_key)
                if raw:
                    control = json.loads(raw)
                    remaining = float(control["expires_at"]) - datetime.now(UTC).timestamp()
                    if UUID(control["account_id"]) == account and 0 < remaining <= 1800:
                        selected = (self, UUID(control["trace_id"]), operation)
        except Exception:
            # Diagnostics must not fail or delay a payment when Valkey is unavailable.
            pass
        token = _current.set(selected)
        try:
            yield
        finally:
            _current.reset(token)

    async def append(self, trace: UUID, operation: UUID, event: dict[str, Any]) -> None:
        record = json.dumps(
            {"at_utc": datetime.now(UTC).isoformat(), "operation_id": str(operation), **event},
            ensure_ascii=True,
            allow_nan=False,
        )
        # Keep the first 2000 events; report overflow rather than silently dropping history.
        script = """
        local n = redis.call('INCR', KEYS[2])
        redis.call('EXPIRE', KEYS[2], 3600)
        if n <= 2000 then
          redis.call('RPUSH', KEYS[1], ARGV[1])
          redis.call('EXPIRE', KEYS[1], 3600)
        end
        return n
        """
        key = self.prefix + ":" + str(trace)
        async with asyncio.timeout(0.2):
            await cast(
                Awaitable[object],
                self.redis.eval(script, 2, key + ":events", key + ":count", record),
            )


async def capture(**event: Any) -> None:
    selected = _current.get()
    if selected is None:
        return
    try:
        await selected[0].append(selected[1], selected[2], event)
    except Exception:
        pass  # Diagnostic failures never change charge/recovery semantics.
