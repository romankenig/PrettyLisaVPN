"""Conservative DNS entry selection, not database election or HTTP proxying.

Two existing hosts may run the controller, but an etcd lease permits only one
writer. A second, independently located observer must agree before switching.
Timeweb's external API has no fencing token or multi-record transaction: unknown
outcomes retain a durable intent and are reconciled by readback, not inverted.
"""

from __future__ import annotations

import argparse
import base64
import concurrent.futures
import http.client
import json
import os
import socket
import ssl
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any
from uuid import uuid4

ENTRIES = {"A": "72.56.83.148", "B": "62.83.149.83"}
RECORDS = {"prettylisavpn.com": 95612935, "api.prettylisavpn.com": 92177763}
PREFIX = "/prettylisavpn/operations/dns-entry/v1/"
ROOT = Path("/etc/prettylisavpn-dns-controller")
STATE = Path("/opt/prettylisavpn-ha/dns-controller")
MAX_AGE = 30


def encode(value: str) -> str:
    return base64.b64encode(value.encode()).decode()


def request_json(request: urllib.request.Request, context: ssl.SSLContext | None = None) -> Any:
    # urllib redirects must not forward a provider token to an arbitrary host.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args: Any, **kwargs: Any) -> None:
            return None

    opener = urllib.request.build_opener(NoRedirect, urllib.request.HTTPSHandler(context=context))
    try:
        with opener.open(request, timeout=5) as response:
            raw = response.read(1048577)
    except urllib.error.HTTPError as error:
        error.close()
        raise
    if len(raw) > 1048576:
        raise ValueError("oversized_response")
    return json.loads(raw)


class Authority:
    def __init__(self, node: str) -> None:
        if node not in {"timeweb", "netcup"}:
            raise ValueError("unapproved_controller")
        self.endpoint = "https://10.77.29." + ("1" if node == "timeweb" else "2") + ":2379"
        tls = Path("/opt/prettylisavpn-ha/authority/tls")
        self.context = ssl.create_default_context(cafile=str(tls / "ca.crt"))
        self.context.load_cert_chain(str(tls / "node.crt"), str(tls / "node.key"))
        self.owner = uuid4().hex
        self.lease = ""
        self.deadline = 0.0

    def post(self, path: str, data: dict[str, Any]) -> dict[str, Any]:
        value = request_json(
            urllib.request.Request(
                self.endpoint + "/v3/" + path,
                data=json.dumps(data).encode(),
                headers={"Content-Type": "application/json"},
            ),
            self.context,
        )
        if not isinstance(value, dict) or "error" in value:
            raise ValueError("authority_unavailable")
        return value

    def acquire(self) -> bool:
        started = time.monotonic()
        self.lease = str(self.post("lease/grant", {"TTL": "120"})["ID"])
        value = self.post(
            "kv/txn",
            {
                "compare": [{"key": encode(PREFIX + "lock"), "target": "VERSION", "version": "0"}],
                "success": [
                    {
                        "request_put": {
                            "key": encode(PREFIX + "lock"),
                            "value": encode(self.owner),
                            "lease": self.lease,
                        }
                    }
                ],
            },
        )
        self.deadline = started + 90
        return value.get("succeeded") is True

    def transaction(self, operations: list[dict[str, Any]]) -> dict[str, Any]:
        if time.monotonic() >= self.deadline:
            raise ValueError("lease_budget_exhausted")
        result = self.post(
            "kv/txn",
            {
                "compare": [
                    {"key": encode(PREFIX + "lock"), "target": "VALUE", "value": encode(self.owner)}
                ],
                "success": operations,
            },
        )
        if result.get("succeeded") is not True:
            raise ValueError("lease_lost")
        return result

    def read(self) -> dict[str, Any]:
        result = self.transaction([{"request_range": {"key": encode(PREFIX + "state")}}])
        rows = result["responses"][0]["response_range"].get("kvs", [])
        return json.loads(base64.b64decode(rows[0]["value"])) if rows else {}

    def save(self, state: dict[str, Any]) -> None:
        self.transaction(
            [
                {
                    "request_put": {
                        "key": encode(PREFIX + "state"),
                        "value": encode(json.dumps(state, allow_nan=False)),
                    }
                }
            ]
        )

    def check(self) -> None:
        self.transaction([{"request_range": {"key": encode(PREFIX + "lock")}}])

    def release(self) -> None:
        if self.lease:
            self.post("lease/revoke", {"ID": self.lease})


class Provider:
    def __init__(self, token: str) -> None:
        self.token = token

    def call(self, domain: str, method: str = "GET", address: str | None = None) -> Any:
        if domain not in RECORDS or (address is not None and address not in ENTRIES.values()):
            raise ValueError("unapproved_dns_mutation")
        url = "https://api.timeweb.cloud/api/v1/domains/" + domain + "/dns-records"
        body = None
        if method == "PATCH" and address is not None:
            url += "/" + str(RECORDS[domain])
            body = json.dumps({"type": "A", "value": address, "ttl": 60}).encode()
        elif method != "GET":
            raise ValueError("unapproved_dns_mutation")
        return request_json(
            urllib.request.Request(
                url,
                data=body,
                method=method,
                headers={
                    "Authorization": "Bearer " + self.token,
                    "Content-Type": "application/json",
                },
            )
        )

    def addresses(self) -> dict[str, str]:
        result = {}
        for domain, record_id in RECORDS.items():
            records = self.call(domain)["dns_records"]
            matching = [r for r in records if r.get("id") == record_id]
            if len(matching) != 1 or matching[0].get("type") != "A":
                raise ValueError("dns_record_identity_changed")
            value = matching[0]["data"]["value"]
            if value not in ENTRIES.values():
                raise ValueError("dns_not_cut_over_or_manually_changed")
            # Multiple addresses would circumvent health selection.
            if len([r for r in records if r.get("type") == "A"]) != 1:
                raise ValueError("unexpected_additional_address")
            result[domain] = value
        return result


class EntryConnection(http.client.HTTPSConnection):
    def __init__(self, host: str, address: str) -> None:
        self.tls_context = ssl.create_default_context()
        super().__init__(host, timeout=3, context=self.tls_context)
        self.address = address

    def connect(self) -> None:
        raw = socket.create_connection((self.address, 443), timeout=3)
        try:
            self.sock = self.tls_context.wrap_socket(raw, server_hostname=self.host)
        except Exception:
            raw.close()
            raise


def probe_entry(entry: str) -> bool:
    for host, path in (
        ("api.prettylisavpn.com", "/ready"),
        ("prettylisavpn.com", "/"),
        ("www.prettylisavpn.com", "/"),
    ):
        connection = EntryConnection(host, ENTRIES[entry])
        try:
            connection.request("GET", path, headers={"X-PrettyLisaVPN-Observer": "topology-v1"})
            response = connection.getresponse()
            body = response.read(262145)
            if response.status != 200 or len(body) > 262144:
                return False
            if path == "/ready":
                value = json.loads(body)
                if (
                    not isinstance(value, dict)
                    or value.get("status") != "ready"
                    or not isinstance(value.get("dependencies"), dict)
                    or not all(
                        value.get("dependencies", {}).get(k) is True
                        for k in ("postgresql", "valkey")
                    )
                ):
                    return False
            elif b"PrettyLisaVPN" not in body:
                return False
        except (OSError, ValueError, http.client.HTTPException):
            return False
        finally:
            connection.close()
    return True


def probe() -> dict[str, Any]:
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        results = dict(zip(ENTRIES, pool.map(probe_entry, ENTRIES), strict=True))
    return {"observed_at": time.time(), "entries": results}


def remote_probe() -> dict[str, Any]:
    result = subprocess.run(
        [
            "ssh",
            "-T",
            "-i",
            str(ROOT / "probe-key"),
            "-o",
            "BatchMode=yes",
            "-o",
            "IdentitiesOnly=yes",
            "-o",
            "StrictHostKeyChecking=yes",
            "-o",
            "UserKnownHostsFile=" + str(ROOT / "known_hosts"),
            "-o",
            "ConnectTimeout=3",
            "root@5.129.211.150",
            "dns-entry-probe",
        ],
        capture_output=True,
        timeout=25,
        check=False,
    )
    if result.returncode or len(result.stdout) > 4096:
        raise ValueError("external_observer_unavailable")
    value = json.loads(result.stdout)
    if not isinstance(value, dict):
        raise ValueError("invalid_external_observer")
    return value


def agreement(observations: list[dict[str, Any]], now: float) -> dict[str, bool | None]:
    if len(observations) != 2 or any(
        not isinstance(o.get("observed_at"), (int, float))
        or not 0 <= now - o["observed_at"] <= MAX_AGE
        for o in observations
    ):
        return {entry: None for entry in ENTRIES}
    return {
        entry: observations[0].get("entries", {}).get(entry)
        if all(type(o.get("entries", {}).get(entry)) is bool for o in observations)
        and observations[0]["entries"][entry] == observations[1]["entries"][entry]
        else None
        for entry in ENTRIES
    }


def decide(state: dict[str, Any], health: dict[str, bool | None], now: float) -> dict[str, Any]:
    current = state.get("current")
    if current not in ENTRIES:
        raise ValueError("invalid_dns_state")
    result = dict(state)
    other = "B" if current == "A" else "A"
    consecutive = state.get("failures", 0) if 0 <= now - state.get("observed_at", 0) <= 45 else 0
    result.update(observed_at=now, health=health, failures=0)
    if health[current] is False and health[other] is True:
        result["failures"] = consecutive + 1
        # Three successive independent confirmations, never one transient failure.
        if result["failures"] >= 3:
            result["intent"] = other
    return result


def tick(
    authority: Authority,
    provider: Provider,
    observations: list[dict[str, Any]],
    now: float,
    apply: bool,
) -> dict[str, Any]:
    health = agreement(observations, now)
    if not authority.acquire():
        return {"status": "another_controller_owns_lease"}
    addresses = provider.addresses()
    state = authority.read()
    if not state:
        values = set(addresses.values())
        if len(values) != 1:
            raise ValueError("initial_dns_records_disagree")
        state = {"current": next(k for k, v in ENTRIES.items() if v in values)}
    state = decide(state, health, now)
    target = state.get("intent")
    if target is None:
        if set(addresses.values()) != {ENTRIES[state["current"]]}:
            raise ValueError("dns_changed_without_intent")
    elif target not in ENTRIES:
        raise ValueError("invalid_dns_intent")
    if apply:
        authority.save(state)  # Durable intent precedes all external writes.
        if target is not None and health[target] is True:
            for domain, address in addresses.items():
                if address != ENTRIES[target]:
                    authority.check()
                    provider.call(domain, "PATCH", ENTRIES[target])
            authority.check()
            if set(provider.addresses().values()) != {ENTRIES[target]}:
                raise ValueError("dns_write_unconfirmed")
            state.update(current=target, intent=None, failures=0, switched_at=now)
            authority.save(state)
    return {"status": "applied" if apply else "dry_run", **state}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--probe", action="store_true")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    if args.probe:
        print(json.dumps(probe(), allow_nan=False))
        return
    config = json.loads((ROOT / "config.json").read_bytes())
    if args.apply and config.get("enabled") is not True:
        raise ValueError("dns_controller_not_approved")
    authority = Authority(config["node"])
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            local = pool.submit(probe)
            remote = pool.submit(remote_probe)
            observations = [local.result(), remote.result()]
        result = tick(
            authority,
            Provider((ROOT / "timeweb.token").read_text().strip()),
            observations,
            time.time(),
            args.apply,
        )
    except Exception as error:
        # Do not log HTTP bodies, provider tokens, SSH stderr or arbitrary errors.
        result = {"status": "unconfirmed", "error_type": type(error).__name__}
    finally:
        try:
            authority.release()
        except Exception:
            pass  # Own lease expires; never delete another owner's lock.
    STATE.mkdir(parents=True, exist_ok=True, mode=0o700)
    result["checked_at"] = time.time()
    temporary = STATE / "status.next"
    temporary.write_text(json.dumps(result, allow_nan=False))
    temporary.replace(STATE / "status.json")
    print(json.dumps(result, allow_nan=False))
    if result["status"] == "unconfirmed":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
