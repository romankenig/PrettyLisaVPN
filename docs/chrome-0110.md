# Chrome 0.11.0: installation, connection and website selection

**Тестовый контур. Chrome 0.10.2 → 0.11.0, approved by owner. Backend 1.4.0
unchanged; other clients unchanged.** No schema or production deployment.
Baseline product/build SHA: `8bdc34d7aabf6b65520c3be691ca9d81a1a769a8`.
Final product SHA, CI build SHA/run/attempt, all workflow results and publication
evidence belong in the task PR after verification; local builds are not releases.

Home exposes all/include/exclude website routing. Connection methods are only
selectable in Advanced settings, with the automatic-method switch and checkboxes. Only installed
methods are displayed; the unified Windows setup prepares all native methods
before Chrome loads the extension. DEMO remains AUTO/full browser traffic.
Website catalogs and custom masks use the existing routing package; no browsing
history is read or logged. Selected traffic has no DIRECT fallback. Native
connections remain authenticated loopback proxies, never system-wide TUNs.
Unlike Android TUN packets, Chrome CONNECT carries hostnames. The native VPN
outbound now resolves IPv4 through its encrypted DNS resolver before forwarding
the target, preventing dual-stack names from matching an exit IPv6 deny rule.

A fresh Connect interrupts slow popup account refresh only when there is no
lease/allocation to recover. Newly allocated READY responses are used immediately;
the duplicate current-session GET is removed. Recovery of an ambiguous persisted
allocation still checks current state and retains its idempotency key. Build
identity emission runs only during builds, so Vitest cannot rewrite a test
manifest to production CSP/extension identity. Egress
probe timeout is six seconds for HTTPS and twelve for a native listener whose
encrypted handshake/DNS is not yet ready; cancellation and confirmed lease
cleanup remain enforced. A failed network proof is retried once on the same
lease before any method/node fallback, without accepting an unverified IP.
Manual selection attempts one node rather than three
AUTO allocations. Returning to automatic restores the previous checked methods
across browser restart. No arbitrary server readiness deadline is shortened.

The root `install.cmd` invokes one setup sequence: copy browser files to
`%LOCALAPPDATA%/PrettyLisaVPN/ChromeExtension/Test` (Production is separate),
verify/extract/register the bridge, then open Chrome's extension installation UI.
No extension-ID copy/paste is required. Consumer Chrome still requires explicit
Load unpacked confirmation; setup does not bypass it or edit profile databases.
On updates use the same stable folder and Reload, not Remove. The bridge's
existing durable random identity is retained across folder changes/reinstalls.
Without a native host, separate/recreated browser profiles cannot be reliably
identified as the same physical device. Previously created random device IDs
cannot safely be merged merely because both are named Chrome. Obsolete entries
remain revocable in Devices; no other device is silently revoked.

The full native executable is losslessly packed in a single-file XZ tar.
Windows 10/11 bundled tar extracts it; size/SHA-256 are verified before replacing
the installed binary. The publisher validates exactly one regular member and its
matching build identity, retaining backwards compatibility with gzip/EXE builds.
No native protocols are removed. A baseline measurement reduced the compressed
native payload from 12,050,523 to approximately 8,864,000 bytes. The total offline package is
still above the desired 5 MB; the browser-only installed directory excludes the
native archive and executable. Installed native binary size is unchanged.

Baseline normal-profile Chrome acceptance with Kaspersky on: Premium AUTO/DE
and explicit US obtained expected IPs 5.181.49.183 and 204.48.17.50; independent
HTTPS page and IP page loaded. The reported no-sites failure was not reproduced
in those checks. Baseline first connection took 21–31 seconds; the US observation
was sampled at 20 and 73 seconds and is not a precise connection timing.
These observations are not acceptance of the new source/build. Record final
new-build timings, method/website tests and any unresolved network cases in PR.

Validation covers lifecycle cancellation/recovery, routing boundaries and DEMO,
installed-browser site editing/persistence, native registration/identity across
folders and XZ archive integrity. No backend follow-up is required for these
existing API contracts. Kaspersky settings are unchanged.

Local new-build acceptance (2026-12-02): the HTTPS US connection reached
CONNECTED in 19 seconds after one cold proof retry; an independent HTTPS page
and external IP check returned HTTP 200, with the expected 204.48.17.50 exit.
VLESS Reality reached CONNECTED in 22 seconds and passed the same independent
HTTPS/IP checks. Disconnect returned DISCONNECTED without a pending cleanup
error. This is a local build, not a published artifact. Final CI acceptance
must still be recorded in the PR; a listener starting is not live VPN proof.
WireGuard on the same US node completed a real handshake and exchanged bytes,
but its browser egress proof timed out; this method is not claimed accepted on
the current network. Automatic selection can use the verified VLESS/HTTPS
alternatives; WireGuard and WireGuard+ remain included.
The NL exit currently cannot reach the test probe host (TCP connect timeout),
while the DE and US exits can. No server routing/firewall or Kaspersky settings
were changed during these read-only checks.
