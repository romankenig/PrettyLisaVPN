"""Only country codes enter the request context. No network calls or IP logs."""

from contextvars import ContextVar
from functools import lru_cache
from ipaddress import IPv6Address, ip_address
from pathlib import Path

from starlette.types import ASGIApp, Receive, Scope, Send

request_country: ContextVar[str | None] = ContextVar("request_country", default=None)
RECORD = 36


@lru_cache(maxsize=1)
def database() -> bytes:
    try:
        return Path("/app/country.bin").read_bytes()
    except OSError:
        return b""


def lookup(host: str) -> str:
    try:
        address = ip_address(host)
    except ValueError:
        return "ZZ"
    if isinstance(address, IPv6Address) and address.ipv4_mapped:
        address = address.ipv4_mapped
    if not address.is_global or address.is_multicast:
        return "ZZ"
    key = ((address.version << 128) + int(address)).to_bytes(17)
    data = database()
    lo, hi = 0, len(data) // RECORD
    while lo < hi:
        mid = (lo + hi) // 2
        offset = mid * RECORD
        if key < data[offset : offset + 17]:
            hi = mid
        elif key > data[offset + 17 : offset + 34]:
            lo = mid + 1
        else:
            return data[offset + 34 : offset + 36].decode("ascii")
    return "ZZ"


class CountryContext:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] != "POST":
            await self.app(scope, receive, send)
            return
        # The ASGI server applies trusted proxy rules. Ignore raw forwarded headers.
        client = scope.get("client")
        token = request_country.set(lookup(client[0]) if client else "ZZ")
        try:
            await self.app(scope, receive, send)
        finally:
            request_country.reset(token)
