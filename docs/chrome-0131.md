# Chrome 0.13.1: stable selection, connection diagnosis and checkout

Тестовый контур only. Owner-approved Chrome 0.13.0 → 0.13.1 and public website
1.0.9 → 1.0.10. Backend 1.4.0 → 1.4.1 was separately approved on 2026-12-04
for test-only deployment. Other clients, managed engine and database schema unchanged.
Baseline: befa8b6b94b7fa0d48ce31e136c9588bb40c0521. No production deployment,
system tunnel, system DNS modification or Kaspersky changes.

## Implemented behavior

- Service editor freezes grouping and ordering when opened. Draft checkbox
  changes, including saved services missing from the current catalog, remain in
  place until Save. Reopening uses the newly saved selection.
- The global background-cleanup notice is removed. Durable lease recovery and
  the prohibition on allocating another lease before confirmed removal remain.
- Server admission/provisioning has a ten-second network budget and is explicitly
  labelled as preparation. Native startup and access checking then have a fresh
  ten-second budget (proof itself remains eight seconds, including its retry).
  Preparation must not consume the time available to verify a working tunnel.
  Total time including preparation can exceed ten seconds; this is not a claim
  of a ten-second end-to-end connection. Poll pauses respect abort. Cleanup has a separate eight-second
  budget and is labelled as switching methods, rather than continuing the old
  method attempt. Chrome settings/storage operations are not hard-real-time APIs.
- A cold proof can use the existing eight-second proof budget instead of being
  cut off at four seconds. Neither retries nor token refresh restart the clock.
  Expected-egress verification remains mandatory.
- Browser-native DNS races TCP 8.8.8.8 and remote DoH 1.1.1.1, routed
  through the selected VPN outbound. IPv4 resolution remains forced. No system
  resolver, direct DNS fallback, destination logging or certificate bypass.
- Confirmed lease removal avoids a redundant current-session read before the
  next attempt in the same worker. This hint is never persisted, is cleared on
  authentication/allocation, and does not replace backend admission checks.
  While idle, account refresh warms this read alongside country loading without
  delaying the UI. Cancellation/session changes invalidate its result; failures
  and existing leases retain normal recovery on Connect.
- Chrome buy/renew handoff carries `action=pay&client=chrome`. The website uses
  its existing payment-operation/idempotency workflow, preserving the intent over
  language redirects. Android return handling remains Android-specific. Required
  recurring-payment consent still precedes any operation; cancel remains separate.

## Validation and outstanding acceptance

Backend authentication and account summary read session/user/device in one joined
query, preserving invalid-session, blocked-user, revoked-device and pending-device
checks. Refresh/logout retain their existing lock order. VPN admission reads its
principals together; lease views join exit/method/optional relay; proof reads the
exit alongside the locked lease, locking only the lease. No cross-request auth
cache, entitlement change, schema migration or weakened expected-IP proof.
The two independent best-effort activity sinks run concurrently after identity
validation, preserving their individual timeouts and avoiding serial latency.
Integration tests count database queries and exercise revoked/expired/wrong-owner
principals. Full Linux/deployment/database coverage is required in CI: the local
Windows Docker daemon is unavailable and POSIX deployment tests cannot run there.

Local Chrome unit tests, installed Chromium fixture review and website unit/browser
review cover stable selection and direct buy/renew intent, including reload and
unknown payment outcomes without duplicate operations. Native DNS has a functional
test with a blackholed first resolver and a responding second resolver reached
through the VPN outbound; resolution must finish within two seconds. These checks
do not prove live VPN acceptance or payment-provider delivery.

Live diagnosis on 2026-12-03, with Kaspersky enabled, found API transactions taking
about 2.5–5.4 seconds and pooled database round trips around 250–300 ms. A VLESS
literal-IP CONNECT with valid TLS verified the expected exit in 4.65–5.10 seconds;
hostname CONNECT failed. Synthetic DNS through the same proxy succeeded over TCP
8.8.8.8 and DoH, while TCP 1.1.1.1 timed out. One candidate exit could not reach
the test probe host. These are observations, not proof that every method now works.

On 2026-12-04 the candidate VLESS hostname proof passed in 6.663 seconds cold and
4.627 seconds warm; WireGuard+ still failed. This isolated native check is not
acceptance of the aggregate browser connection flow. Windows is now unlocked.

Live acceptance of the final candidate remains pending. Earlier diagnostic DEMO admissions
hit the normal per-device rate limit; it was not reset or bypassed. Read-only server
inspection confirmed no active diagnostic leases. Do not merge or declare connectivity fixed
until the final candidate is verified. Record final source/build SHA, run/attempt,
all workflow results and test publication hashes in the task PR after validation.

The latest test backend was deployed from source
`ab23c7458909add2a08a95f410f4c7e6905a26d0`, successful Backend push run
47310547691, attempt 1. All six applicable push/PR workflows at that source
succeeded, including all jobs/checks/suites (publication/deploy skips are expected
outside develop/main). No website push run was expected for its Chrome/backend-only
diff; website PR checks ran against the full PR. A live
parallel-DNS diagnostic had a first TLS reset, then verified the expected exit in
7.013 seconds; a literal-IP retry timed out. Its lease was confirmed CLOSED.
The aggregate connection flow is therefore not accepted yet. Live UI diagnostics
confirmed preparation consumed 10.006 seconds before WireGuard+ verification and
6.285 seconds before VLESS verification. The earlier aggregate timeout cut off
proof; the candidate now separates bounded preparation and verification.
The owner completed the folder picker; the installed extension was restored and
updated in place to test 0.13.1 with its stable ID and Premium login intact. The
native helper was updated with its original executable retained for rollback.
No production or Kaspersky settings were changed. The d9166d0e candidate connected
the existing Premium account through HTTPS proxy without an initial error and
confirmed the expected German exit; an external HTTPS page also loaded during
live browser testing. WireGuard+ did not verify on this network and must not be
reported as accepted. Automatic selection is restored after individual checks.

Follow-up keeps resumed native startup/proof within the same ten-second budget.
Cancellation review now gates allocation (idle recovery can already be complete)
and verifies that cleanup reuses its idempotency key. A confirmed admission
rejection during cleanup clears the journal; ambiguous network failures preserve
it. The browser-only fixture isolates native discovery from a locally installed
host. Final candidate and complete CI/publication provenance belong in the PR.
