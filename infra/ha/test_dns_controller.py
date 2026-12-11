import copy
import http.server
import threading
import unittest
import urllib.error
import urllib.request
from unittest.mock import patch

from dns_controller import (
    ENTRIES,
    RECORDS,
    Authority,
    Provider,
    agreement,
    decide,
    request_json,
    tick,
)


class MemoryAuthority:
    def __init__(self, state=None):
        self.state = copy.deepcopy(state or {})
        self.owned = True

    def acquire(self):
        return self.owned

    def read(self):
        return copy.deepcopy(self.state)

    def save(self, state):
        self.check()
        self.state = copy.deepcopy(state)

    def check(self):
        if not self.owned:
            raise ValueError("lease_lost")


class MemoryProvider:
    def __init__(self):
        self.values = dict.fromkeys(RECORDS, ENTRIES["A"])
        self.writes = []
        self.lose_response = False

    def addresses(self):
        return self.values.copy()

    def call(self, domain, method, address):
        assert method == "PATCH"
        self.writes.append((domain, address))
        self.values[domain] = address
        if self.lose_response:
            self.lose_response = False
            raise TimeoutError("response_lost")


def samples(at, a=False, b=True):
    return [{"observed_at": at, "entries": {"A": a, "B": b}} for _ in range(2)]


class DNSControllerTests(unittest.TestCase):
    def test_only_the_two_reachable_data_nodes_may_control_dns(self):
        with patch("dns_controller.ssl.create_default_context"):
            self.assertEqual(Authority("timeweb").endpoint, "https://10.77.29.1:2379")
            self.assertEqual(Authority("netcup").endpoint, "https://10.77.29.2:2379")
        with self.assertRaisesRegex(ValueError, "unapproved_controller"):
            Authority("edge")

    def test_http_adapter_reads_json_and_never_follows_credential_redirect(self):
        visited = []

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                visited.append(self.path)
                if self.path == "/redirect":
                    self.send_response(302)
                    self.send_header("Location", "/must-not-receive-token")
                    self.end_headers()
                else:
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(b'{"ok":true}')

            def log_message(self, *_args):
                pass

        with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            thread = threading.Thread(target=lambda: server.serve_forever(poll_interval=0.01))
            thread.start()
            try:
                base = f"http://127.0.0.1:{server.server_port}"
                self.assertEqual(request_json(urllib.request.Request(base + "/ok")), {"ok": True})
                with self.assertRaises(urllib.error.HTTPError):
                    request_json(
                        urllib.request.Request(
                            base + "/redirect", headers={"Authorization": "Bearer fixture-token"}
                        )
                    )
                self.assertEqual(visited, ["/ok", "/redirect"])
            finally:
                server.shutdown()
                thread.join()

    def test_requires_two_fresh_agreeing_observers(self):
        self.assertEqual(agreement(samples(100), 110), {"A": False, "B": True})
        self.assertEqual(agreement(samples(100), 131), {"A": None, "B": None})
        self.assertEqual(agreement(samples(100), 99), {"A": None, "B": None})
        observations = samples(100)
        observations[1]["entries"]["A"] = True
        self.assertIsNone(agreement(observations, 101)["A"])
        self.assertEqual(agreement(observations[:1], 101), {"A": None, "B": None})

    def test_three_confirmations_no_preferred_return(self):
        state = {"current": "A"}
        state = decide(state, {"A": False, "B": True}, 100)
        self.assertNotIn("intent", state)
        state = decide(state, {"A": False, "B": True}, 120)
        self.assertNotIn("intent", state)
        state = decide(state, {"A": False, "B": True}, 140)
        self.assertEqual(state["intent"], "B")
        stable = decide({"current": "B"}, {"A": True, "B": True}, 200)
        self.assertNotIn("intent", stable)

    def test_gap_unknown_and_recovery_reset_failure_streak(self):
        state = {"current": "A", "failures": 2, "observed_at": 100}
        self.assertEqual(decide(state, {"A": False, "B": True}, 200)["failures"], 1)
        self.assertEqual(decide(state, {"A": None, "B": True}, 110)["failures"], 0)
        self.assertEqual(decide(state, {"A": True, "B": True}, 110)["failures"], 0)
        self.assertEqual(decide(state, {"A": False, "B": False}, 110)["failures"], 0)

    def test_ambiguous_partial_update_reconciles_same_durable_intent(self):
        authority = MemoryAuthority({"current": "A", "failures": 2, "observed_at": 100})
        provider = MemoryProvider()
        provider.lose_response = True
        with self.assertRaises(TimeoutError):
            tick(authority, provider, samples(110), 110, True)
        self.assertEqual(authority.state["intent"], "B")
        result = tick(authority, provider, samples(120), 120, True)
        self.assertEqual(result["current"], "B")
        self.assertIsNone(result["intent"])
        self.assertEqual(len(provider.writes), 2)
        self.assertEqual(set(provider.values.values()), {ENTRIES["B"]})

    def test_dry_run_does_not_change_dns_or_persistent_state(self):
        authority = MemoryAuthority({"current": "A", "failures": 2, "observed_at": 100})
        before = copy.deepcopy(authority.state)
        provider = MemoryProvider()
        self.assertEqual(tick(authority, provider, samples(110), 110, False)["intent"], "B")
        self.assertEqual(provider.writes, [])
        self.assertEqual(authority.state, before)

    def test_other_controller_and_unexplained_divergence_do_not_write(self):
        authority = MemoryAuthority()
        authority.owned = False
        provider = MemoryProvider()
        result = tick(authority, provider, samples(110), 110, True)
        self.assertEqual(result["status"], "another_controller_owns_lease")
        self.assertEqual(provider.writes, [])
        authority.owned = True
        provider.values[next(iter(RECORDS))] = ENTRIES["B"]
        with self.assertRaisesRegex(ValueError, "initial_dns_records_disagree"):
            tick(authority, provider, samples(110), 110, True)

    def test_lost_lease_prevents_provider_write(self):
        authority = MemoryAuthority({"current": "A", "failures": 2, "observed_at": 100})
        provider = MemoryProvider()
        original_save = authority.save

        def lose_after_intent(state):
            original_save(state)
            authority.owned = False

        authority.save = lose_after_intent
        with self.assertRaisesRegex(ValueError, "lease_lost"):
            tick(authority, provider, samples(110), 110, True)
        self.assertEqual(provider.writes, [])

    def test_provider_rejects_extra_records_or_manual_target(self):
        provider = Provider("fixture-token")
        for value in ("5.129.211.150", "203.0.113.8"):
            with patch.object(
                provider,
                "call",
                return_value={
                    "dns_records": [{"id": 95612935, "type": "A", "data": {"value": value}}]
                },
            ):
                with self.assertRaisesRegex(ValueError, "dns_not_cut_over"):
                    provider.addresses()
        with self.assertRaisesRegex(ValueError, "unapproved_dns_mutation"):
            provider.call("attacker.invalid", "PATCH", ENTRIES["A"])
        with self.assertRaisesRegex(ValueError, "unapproved_dns_mutation"):
            provider.call("prettylisavpn.com", "PATCH", "203.0.113.8")

    def test_authority_fences_each_transaction_and_expired_budget(self):
        authority = Authority.__new__(Authority)
        authority.owner = "test-owner"
        authority.deadline = 200
        with (
            patch("dns_controller.time.monotonic", return_value=100),
            patch.object(authority, "post", return_value={"succeeded": False}),
        ):
            with self.assertRaisesRegex(ValueError, "lease_lost"):
                authority.check()
        with (
            patch("dns_controller.time.monotonic", return_value=201),
            patch.object(authority, "post") as post,
        ):
            with self.assertRaisesRegex(ValueError, "lease_budget_exhausted"):
                authority.check()
            post.assert_not_called()


if __name__ == "__main__":
    unittest.main()
