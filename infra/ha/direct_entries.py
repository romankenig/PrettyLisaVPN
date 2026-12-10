"""Prepare paired public entries from accepted Caddy JSON; never apply or change DNS.

Internal origins terminate on each node's guard-gated backend, never on a public
entry. No retry budget is allowed at this proxy layer, including callback POSTs.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
from pathlib import Path
from typing import Any

from public_front import share_health_handlers

NODES = {
    "timeweb": ("10.77.29.1", "api-a.prettylisavpn.com"),
    "netcup": ("10.77.29.2", "api-b.prettylisavpn.com"),
}
PUBLIC_ADDRESSES = {"timeweb": "72.56.83.148", "netcup": "62.83.149.83"}


def prepare(
    source: dict[str, Any], node: str, *, dns01_certificates: bool = False
) -> dict[str, Any]:
    address, hostname = NODES[node]
    result = copy.deepcopy(source)
    servers = result["apps"]["http"]["servers"]
    public = [s for s in servers.values() if s.get("listen") == [":443"]]
    if len(public) != 1:
        raise ValueError("one_accepted_https_server_required")
    public_server = public[0]
    # Existing private/test listeners already own WireGuard :443. Never bind a
    # wildcard public listener over them, nor implicitly expose IPv6.
    public_server["listen"] = [f"{PUBLIC_ADDRESSES[node]}:443"]
    # Keep www on the same accepted website routes. Nested canonical/robots
    # matchers are preserved; callbacks remain unredirected on the apex.
    for route in public_server.get("routes", []):
        for matcher in route.get("match", []):
            if matcher.get("host") == ["prettylisavpn.com"]:
                matcher["host"].append("www.prettylisavpn.com")
    # Public requests cannot assert a trusted proxy identity. Backend trusts only
    # the WireGuard origin and Caddy's freshly constructed forwarding headers.
    for key in ("trusted_proxies", "trusted_proxies_strict", "client_ip_headers"):
        public_server.pop(key, None)
    servers.pop("private_front", None)
    matched = 0

    def visit(value: Any) -> None:
        nonlocal matched
        if isinstance(value, dict):
            if value.get("root") == "/etc/caddy/dashboard/site":
                # Mount the publisher parent, so later atomic current-pointer
                # swaps are visible without recreating the public entry.
                value["root"] = "/etc/caddy/dashboard/static/current"
            hosts = value.get("host")
            if isinstance(hosts, list) and "api.prettylisavpn.com" in hosts:
                if hostname not in hosts:
                    hosts.append(hostname)
                matched += 1
            if value.get("handler") == "reverse_proxy":
                upstreams = value.get("upstreams", [])
                if upstreams in (
                    [{"dial": "10.77.29.3:18095"}],
                    [{"dial": "api.prettylisavpn.com:443"}],
                ):
                    value["upstreams"] = [{"dial": f"{address}:18095"}]
                    value["transport"] = {"protocol": "http", "dial_timeout": 2_000_000_000}
                if any(
                    u.get("dial") in {"backend:8000", "10.77.29.1:18092", "10.77.29.2:18092"}
                    for u in upstreams
                ):
                    # These ports never proxy to another public entry. Only the
                    # elected writer reports ready; loss of authority fails closed.
                    value["upstreams"] = [{"dial": f"{ip}:18092"} for ip, _ in NODES.values()]
                    value["health_checks"] = {
                        "active": {
                            "uri": "/_ha/ready",
                            "expect_status": 200,
                            "expect_body": "^ready",
                            "interval": 2_000_000_000,
                            "timeout": 1_000_000_000,
                            "passes": 2,
                            "fails": 1,
                        }
                    }
                    value["transport"] = {
                        "protocol": "http",
                        "dial_timeout": 2_000_000_000,
                        "response_header_timeout": 30_000_000_000,
                    }
                value["load_balancing"] = {
                    "selection_policy": {"policy": "first"},
                    "try_duration": 0,
                }
            for child in list(value.values()):
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)

    visit(public_server)
    if not matched:
        raise ValueError("accepted_api_host_required")
    private = copy.deepcopy(public_server)
    private.update(
        listen=[f"{address}:18095"],
        automatic_https={"disable": True},
        trusted_proxies={"source": "static", "ranges": [f"{address}/32"]},
        trusted_proxies_strict=1,
    )
    private.pop("tls_connection_policies", None)
    servers["private_front"] = private
    # Add the direct identity to accepted explicit ACME policies, retaining issuer
    # settings. Otherwise Caddy infers certificate subjects from host matchers.
    for policy in result.get("apps", {}).get("tls", {}).get("automation", {}).get("policies", []):
        if (
            "api.prettylisavpn.com" in policy.get("subjects", [])
            and hostname not in policy["subjects"]
        ):
            policy["subjects"].append(hostname)
        if (
            "prettylisavpn.com" in policy.get("subjects", [])
            and "www.prettylisavpn.com" not in policy["subjects"]
        ):
            policy["subjects"].append("www.prettylisavpn.com")
    for server in servers.values():
        share_health_handlers(server)
    if dns01_certificates:
        # Each node renews its own certificate through DNS-01. Reload only over
        # a container-local Unix socket; no public administrative listener.
        result["admin"] = {"listen": "unix//run/caddy-admin.sock"}
        public_server["automatic_https"] = {
            "disable_certificates": True,
            "disable_redirects": True,
        }
        result["apps"]["tls"] = {
            "certificates": {
                "load_files": [
                    {
                        "certificate": f"/etc/caddy/entry-tls/certificates/{hostname}.crt",
                        "key": f"/etc/caddy/entry-tls/certificates/{hostname}.key",
                    }
                ]
            }
        }
        servers["public_redirect"] = {
            "listen": [f"{PUBLIC_ADDRESSES[node]}:80"],
            "routes": [
                {
                    "match": [
                        {
                            "host": [
                                hostname,
                                "api.prettylisavpn.com",
                                "prettylisavpn.com",
                                "www.prettylisavpn.com",
                            ]
                        }
                    ],
                    "handle": [
                        {
                            "handler": "static_response",
                            "status_code": 308,
                            "headers": {
                                "Location": ["https://{http.request.host}{http.request.uri}"]
                            },
                        }
                    ],
                }
            ],
        }
    validate(result)
    return result


def validate(value: Any) -> None:
    if isinstance(value, dict):
        if value.get("handler") == "reverse_proxy":
            for row in value.get("upstreams", []):
                dial = str(row.get("dial", ""))
                if dial.startswith(("10.77.29.3:", "130.0.234.51:", "api-a.", "api-b.")):
                    raise ValueError("public_entry_or_C_in_upstream")
            if value.get("load_balancing", {}).get("try_duration", 0) != 0:
                raise ValueError("proxy_retry_forbidden")
        for child in value.values():
            validate(child)
    elif isinstance(value, list):
        for child in value:
            validate(child)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--accepted", type=Path, required=True)
    parser.add_argument("--node", choices=NODES, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--dns01-certificates", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    payload = json.dumps(
        prepare(
            json.loads(args.accepted.read_bytes()),
            args.node,
            dns01_certificates=args.dns01_certificates,
        ),
        indent=2,
    ).encode()
    # Never overwrite an accepted or already prepared configuration implicitly.
    with args.output.open("xb") as stream:
        stream.write(payload)
    print(
        json.dumps(
            {"node": args.node, "sha256": hashlib.sha256(payload).hexdigest(), "deployed": False}
        )
    )


if __name__ == "__main__":
    main()
