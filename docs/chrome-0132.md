# Chrome 0.13.2 — method status and WireGuard investigation

Тестовый контур only. Approved Chrome 0.13.1 → 0.13.2 (PATCH); backend remains
1.4.1, website 1.0.10, shared engine and other clients unchanged. No schema or
Native Messaging contract change. Kaspersky remains enabled. Chrome continues
to use an authenticated loopback browser proxy, never a system WireGuard tunnel.

Home retains the method name throughout server preparation and transport proof.
A failed method is identified during cleanup, before the next attempt begins.
No preparation/switching implementation captions are shown. Existing cleanup
journals, expected-egress verification and fail-closed routing remain intact.

## Checks

191 Chrome unit tests, lint, typecheck, formatting, test-target build and installed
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

WireGuard+ acceptance, candidate installation, complete remote CI and publication
are pending. Do not merge or claim connectivity fixed on the strength of the
fixture tests. The task PR must record final product/build SHA, run/attempt,
all workflows/jobs/checks and published artifact identities after acceptance.
