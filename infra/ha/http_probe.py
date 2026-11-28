"""Read-only HTTPS probes of the two approved origin hosts over WireGuard."""

from __future__ import annotations

import argparse
import http.client
import json
import socket
import ssl
import time
from typing import Any

ADDRESSES = {"timeweb": "10.77.29.1", "netcup": "10.77.29.2"}
HOSTS = {"api": "api.prettylisavpn.com", "website": "prettylisavpn.com"}
PATHS = {"api": "/ready", "website": "/"}
MAX_BODY = 262144
PRODUCTION_PORTS = {"api": 18092, "website": 18093}


class PrivateOriginConnection(http.client.HTTPConnection):
    """Authenticated encryption is supplied by WireGuard, never public plaintext."""

    def __init__(self, host: str, address: str, port: int) -> None:
        if address not in ADDRESSES.values() or port not in PRODUCTION_PORTS.values():
            raise ValueError("unapproved_private_origin")
        super().__init__(host, port, timeout=3.0)
        self.address = address

    def connect(self) -> None:
        self.sock = socket.create_connection((self.address, self.port), timeout=3.0)


class OriginConnection(http.client.HTTPSConnection):
    """Keep TLS identity and Host intact while selecting one private origin."""

    def __init__(self, host: str, address: str) -> None:
        self.tls_context = ssl.create_default_context()
        super().__init__(host, timeout=3.0, context=self.tls_context)
        self.address = address

    def connect(self) -> None:
        raw = socket.create_connection((self.address, 443), timeout=3.0)
        try:
            self.sock = self.tls_context.wrap_socket(raw, server_hostname=self.host)
        except Exception:
            raw.close()
            raise


def content_valid(service: str, status: int, body: bytes, content_type: str) -> bool:
    if status != 200 or len(body) > MAX_BODY:
        return False
    if service == "website":
        return content_type.lower().startswith("text/html") and b"PrettyLisaVPN" in body
    if service != "api" or not content_type.lower().startswith("application/json"):
        return False
    try:
        value = json.loads(body)
    except (ValueError, UnicodeDecodeError):
        return False
    if not isinstance(value, dict) or value.get("status") != "ready":
        return False
    dependencies = value.get("dependencies")
    return isinstance(dependencies, dict) and all(
        dependencies.get(key) is True for key in ("postgresql", "valkey")
    )


def probe(node: str, service: str, transport: str = "https") -> dict[str, Any]:
    if node not in ADDRESSES or service not in HOSTS:
        raise ValueError("Unknown approved origin or service")
    started = time.monotonic()
    observed_at = time.time()
    status: int | None = None
    valid = False
    if transport not in {"https", "wireguard"}:
        raise ValueError("invalid_origin_transport")
    connection = (
        PrivateOriginConnection(HOSTS[service], ADDRESSES[node], PRODUCTION_PORTS[service])
        if transport == "wireguard"
        else OriginConnection(HOSTS[service], ADDRESSES[node])
    )
    try:
        connection.request(
            "GET",
            PATHS[service],
            headers={"User-Agent": "PrettyLisaVPN-Availability/1", "Connection": "close"},
        )
        response = connection.getresponse()
        status = response.status
        body = response.read(MAX_BODY + 1)
        valid = content_valid(service, status, body, response.getheader("Content-Type", ""))
    except (OSError, http.client.HTTPException):
        # No exception strings, response body or request metadata enter operational logs.
        pass
    finally:
        connection.close()
    return {
        "ts": observed_at,
        "duration": time.monotonic() - started,
        "status": status,
        "content_ok": valid,
        "ha_node": node,
        "ha_service": service,
        "ha_source": "probes",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--node", choices=ADDRESSES, required=True)
    parser.add_argument("--service", choices=HOSTS, required=True)
    parser.add_argument("--transport", choices=("https", "wireguard"), default="https")
    args = parser.parse_args()
    print(
        json.dumps(
            probe(args.node, args.service, args.transport), separators=(",", ":"), allow_nan=False
        )
    )


if __name__ == "__main__":
    main()
