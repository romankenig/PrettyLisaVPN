"""Retain accepted public routes and TLS automation while staging HA upstreams."""

from __future__ import annotations

import copy
from typing import Any


def prepare(source: dict[str, Any]) -> tuple[dict[str, Any], int]:
    config = copy.deepcopy(source)
    changed = 0

    def website_proxy() -> dict[str, Any]:
        return {
            "handler": "reverse_proxy",
            "upstreams": [{"dial": f"10.77.29.{index}:18093"} for index in (1, 2)],
            "health_checks": {
                "active": {
                    "uri": "/",
                    "expect_status": 200,
                    "expect_body": "PrettyLisaVPN",
                    "interval": 2_000_000_000,
                    "timeout": 1_000_000_000,
                    "passes": 2,
                    "fails": 2,
                }
            },
            "load_balancing": {"selection_policy": {"policy": "first"}, "try_duration": 0},
            "transport": {
                "protocol": "http",
                "dial_timeout": 2_000_000_000,
                "response_header_timeout": 30_000_000_000,
            },
        }

    def visit(value: Any) -> None:
        nonlocal changed
        if isinstance(value, dict):
            if value.get("handler") == "reverse_proxy" and value.get("upstreams") == [
                {"dial": "api.test.prettylisavpn.com:443"}
            ]:
                # Preserve the accepted path rewrite and authorization headers.
                # TLS to the testing host terminates on either private relay.
                value.update(
                    upstreams=[{"dial": f"10.77.29.{index}:18094"} for index in (1, 2)],
                    health_checks={
                        "active": {
                            "uri": "/_ha/downloads/ready",
                            "expect_status": 200,
                            "interval": 2_000_000_000,
                            "timeout": 3_000_000_000,
                            "passes": 2,
                            "fails": 2,
                        }
                    },
                    load_balancing={"selection_policy": {"policy": "first"}, "try_duration": 0},
                    transport={
                        "protocol": "http",
                        "dial_timeout": 2_000_000_000,
                        "response_header_timeout": 30_000_000_000,
                    },
                )
            if value.get("handler") == "reverse_proxy" and value.get("upstreams") == [
                {"dial": "backend:8000"}
            ]:
                value.update(
                    upstreams=[{"dial": f"10.77.29.{index}:18092"} for index in (1, 2)],
                    health_checks={
                        "active": {
                            "uri": "/_ha/ready",
                            "expect_status": 200,
                            "expect_body": "^ready",
                            "interval": 2_000_000_000,
                            "timeout": 1_000_000_000,
                            "passes": 2,
                            "fails": 2,
                        }
                    },
                    load_balancing={"selection_policy": {"policy": "first"}, "try_duration": 0},
                    transport={
                        "protocol": "http",
                        "dial_timeout": 2_000_000_000,
                        "response_header_timeout": 30_000_000_000,
                    },
                )
                changed += 1
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            # Move only the public website's static handler. Dashboard, downloads,
            # redirects and their authentication remain on the independent edge.
            if any(
                isinstance(child, dict)
                and child.get("handler") == "vars"
                and child.get("root") == "/srv/public-website/current"
                for child in value
            ):
                for index, child in enumerate(value):
                    if isinstance(child, dict) and child.get("handler") == "file_server":
                        value[index] = website_proxy()
            for child in value:
                visit(child)

    visit(config)
    if not changed or not config.get("apps", {}).get("tls", {}).get("automation", {}).get(
        "policies"
    ):
        raise ValueError("accepted_routes_and_automatic_tls_required")
    # Access records are collected and privacy-filtered at the data origins.
    for server in config["apps"]["http"]["servers"].values():
        server.pop("logs", None)
    config["logging"] = {
        "logs": {
            "default": {
                "encoder": {
                    "format": "filter",
                    "wrap": {"format": "json"},
                    "fields": {
                        name: {"filter": "delete"}
                        for name in (
                            "request",
                            "resp_headers",
                            "user_id",
                            "err_id",
                            "err_trace",
                            "error",
                        )
                    },
                }
            }
        }
    }
    return config, changed
