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
- Admission, provisioning, native startup and proof share a ten-second network
  budget. Poll pauses also respect its abort. Cleanup has a separate eight-second
  budget and is labelled as switching methods, rather than continuing the old
  method attempt. Chrome settings/storage operations are not hard-real-time APIs.
- A cold proof can use the existing eight-second proof budget instead of being
  cut off at four seconds. Neither retries nor token refresh restart the clock.
  Expected-egress verification remains mandatory.
- Browser-native DNS uses TCP 8.8.8.8 with remote DoH 1.1.1.1 fallback, routed
  through the selected VPN outbound. IPv4 resolution remains forced. No system
  resolver, direct DNS fallback, destination logging or certificate bypass.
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
Integration tests count database queries and exercise revoked/expired/wrong-owner
principals. Full Linux/deployment/database coverage is required in CI: the local
Windows Docker daemon is unavailable and POSIX deployment tests cannot run there.

Local Chrome unit tests, installed Chromium fixture review and website unit/browser
review cover stable selection and direct buy/renew intent, including reload and
unknown payment outcomes without duplicate operations. Native DNS has a functional
test with a local TCP DNS fixture reached through the VPN outbound. These checks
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
