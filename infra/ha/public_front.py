"""Add an SSH/WireGuard-only ingress without changing existing public routes."""

from __future__ import annotations

import copy
import hashlib
import json
from typing import Any


def share_health_handlers(server: dict[str, Any]) -> None:
    """Provision identical proxy health loops once per server, not per route."""
    found: dict[str, list[dict[str, Any]]] = {}

    def collect(value: Any) -> None:
        if isinstance(value, dict):
            if value.get("handler") == "reverse_proxy" and value.get("health_checks", {}).get(
                "active"
            ):
                key = json.dumps(value, sort_keys=True, separators=(",", ":"))
                found.setdefault(key, []).append(value)
            for child in value.values():
                collect(child)
        elif isinstance(value, list):
            for child in value:
                collect(child)

    collect(server["routes"])
    for key, handlers in found.items():
        if len(handlers) < 2:
            continue
        name = "ha_shared_" + hashlib.sha256(key.encode()).hexdigest()[:16]
        routes = server.setdefault("named_routes", {})
        candidate = {"handle": [json.loads(key)]}
        if name in routes and routes[name] != candidate:
            raise ValueError("named_health_route_collision")
        routes[name] = candidate
        for handler in handlers:
            handler.clear()
            handler.update(handler="invoke", name=name)


def private_ingress(source: dict[str, Any]) -> dict[str, Any]:
    result = copy.deepcopy(source)
    servers = result["apps"]["http"]["servers"]
    public = [server for server in servers.values() if server.get("listen") == [":443"]]
    if len(public) != 1:
        raise ValueError("one_accepted_https_server_required")
    private = copy.deepcopy(public[0])
    private.update(
        listen=["10.77.29.3:18095"],
        automatic_https={"disable": True},
        trusted_proxies={"source": "static", "ranges": ["10.77.29.1/32", "10.77.29.2/32"]},
        trusted_proxies_strict=1,
    )
    private.pop("tls_connection_policies", None)
    # Relay liveness must not generate synthetic traffic in real-user counters.
    # Backend readiness/failover remains owned by the existing origin checks.
    private["routes"].insert(
        0,
        {
            "match": [{"path": ["/_ha/front-ready"]}],
            "handle": [{"handler": "static_response", "status_code": 200, "body": "ready"}],
            "terminal": True,
        },
    )
    servers["private_front"] = private

    def visit(value: Any) -> None:
        if isinstance(value, dict):
            if value.get("handler") == "reverse_proxy" and value.get("upstreams") == [
                {"dial": "api.prettylisavpn.com:443"}
            ]:
                # Production download aliases re-enter their local authenticated
                # route after rewriting. Public DNS now points at a host which
                # this edge cannot reach; never send this local hop back outside.
                value["upstreams"] = [{"dial": "10.77.29.3:18095"}]
                value["transport"] = {"protocol": "http", "dial_timeout": 2_000_000_000}
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)

    visit(result)
    for server in servers.values():
        share_health_handlers(server)
    return result
