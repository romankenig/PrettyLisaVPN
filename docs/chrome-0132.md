# Chrome 0.13.2 — method status and WireGuard investigation

Тестовый контур only. Approved Chrome 0.13.1 → 0.13.2 (PATCH); backend remains
1.4.1, website 1.0.10, shared engine and other clients unchanged. No schema or
Native Messaging contract change. Kaspersky remains enabled. Chrome continues
to use an authenticated loopback browser proxy, never a system WireGuard tunnel.

Home retains the method name throughout server preparation and transport proof.
A failed method is identified during cleanup, before the next attempt begins.
No preparation/switching implementation captions are shown. Existing cleanup
journals, expected-egress verification and fail-closed routing remain intact.
An exhausted initial connection is now terminal: alarms, queued proxy errors and
worker restart preserve the failed result instead of repeatedly probing the same
method. Explicit retry clears this state; recovery after a previously verified
connection remains unchanged. The failed lease is not renewed and retains normal
server/native expiry and explicit disconnect cleanup.

## Checks

Chrome unit tests, lint, typecheck, formatting, test-target build and installed
Chromium fixture review passed locally. The fixture covers preparation and failed
attempt captions. Native vet/tests passed, including an actual encrypted WireGuard
peer and HTTP CONNECT round trip followed by a second connection. The test peer
listens on loopback and uses an in-memory stack; it does not install routes or TUNs.
This local peer test does not prove Internet or kernel-peer interoperability.

## Live diagnosis — 2026-12-04

Installed 0.13.1 (not this candidate) loaded Wikipedia and returned the expected
German external IP through AmneziaWG. Selecting WireGuard+ alone reproduced a
failed connection in Chrome. Diagnostic DEMO sessions used the existing durable
device identity and ordinary admission limits; their removal was confirmed.

The Android WireGuard API alias reaches the same backend handler as Chrome's
generic API. Android full-tunnel mode waits for a fresh handshake before its
network-bound HTTPS proof. Chrome uses Xray's browser-only memory stack instead.
This difference is being investigated; no system-wide tunnel is introduced.

An isolated WireGuard+ run received zero UDP bytes at the native host while the
exit peer counted initiation requests and response bytes without a completed
handshake. Direct WireGuard did complete a handshake, but HTTPS proof still failed.
Only aggregate diagnostic counters were examined, never browsing destinations,
DNS queries, packet contents, or private keys. These observations do not yet
establish the root cause or implicate Kaspersky specifically.

The local 0.13.2 candidate at 52072cc8b928c19e80935cb465d431e2e1ea47aa was
installed in the existing stable-ID folder, preserving the account and device
count. Its push and pull_request Chrome workflows passed (47326303787/1 and
47326363304/1); these checks do not cover subsequent terminal-attempt changes.
Live WireGuard+ still failed. A same-core Linux test-host diagnostic confirmed
expected egress once, whereas a second proof was not accepted. Connected UDP
and a diagnostic-only 1200-byte MTU did not resolve Windows HTTPS failures;
neither experiment is shipped. The owner reports Android WireGuard+ works on
the same Wi-Fi and authorized diagnostic-only Wi-Fi socket binding while keeping
Kaspersky enabled. No general bypass of that VPN is authorized or implemented.

WireGuard+ acceptance and final CI/publication are pending. Do not merge or claim
connectivity fixed on the strength of fixture tests. The task PR records current
product/build SHA, run/attempt, workflow/job/check results and live observations.
