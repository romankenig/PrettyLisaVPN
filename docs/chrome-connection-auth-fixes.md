# Chrome connection, sign-in and FAQ corrections

Тестовый контур, 2026-11-30. Owner-approved Chrome **0.8.0 → 0.8.1**
(compatible PATCH), based on develop
`a13b9cc8c0c3251e5e36be54f58e03d32ff86674`. The user's screenshots show 0.5.0.
Backend **1.2.0**, other clients, schema and permissions remain unchanged.
This task does not authorize production publication or changes to shared VPN nodes.

## Implemented

- Release proxy authentication guard entries on request completion/error. Previously,
  1,024 completed challenges within a minute could exhaust the guard and reject new
  unrelated requests. Repeated challenges for the same in-flight request are still
  rejected; credentials are restricted to the exact configured HTTPS proxy and realm.
  Listeners read only transient request IDs, never URLs, destinations or contents.
- Preserve HTTP failures when a gateway sends HTML/empty responses: rate limits,
  ended sessions and service outages no longer become JSON parsing errors. Broken
  response streams become network errors. Server machine-readable errors remain
  authoritative. OTP POSTs are never automatically replayed.
- Advance to code entry only after the existing `status=accepted` response, clear
  stale errors after acceptance, and translate malformed-response/service-outage
  explanations in all six locales. Tokens and OTPs are not logged.
- Render `FAQ` without inherited lowercase styling. All nine questions/answers
  already come from `content/faq/catalog.json`, shared with the website and Android;
  synchronization was verified without changing other platforms.

## Live transport diagnosis and limits

Local installed Chromium against the real test API reproduced DEMO allocation →
VERIFYING → NETWORK_ERROR, including with the changed 0.8.1 sources. The issued
proxy was `5.181.49.183:40000`. Both service-worker and extension-page probes timed
out. Independent curl from this workstation also timed out before proxy TLS/auth.
During the same active lease, curl from the test host completed trusted TLS and
received the expected **407 Proxy Authentication Required** without credentials.
Thus the workstation-to-proxy path fails independently of extension code. This is
not a claim that remote authenticated egress, all countries or the user's network
have passed. Do not remove the egress check or claim CONNECTED to hide the failure.
Disposable DEMO sessions were disconnected and logout confirmed cleanup.

The observed API runtime was
`1.2.0-dev.46381420084+ga13b9cc8c0c3251e5e36be54f58e03d32ff86674`.
Read-only test API checks returned the expected JSON validation error for an empty
OTP request and 401 for an unauthenticated probe. No OTP email was sent. A real
email/code login and the user's historical INVALID_RESPONSE incident remain
unverified; fixture acceptance covers outage → retry → OTP → login.

The owner confirmed an **unpacked** installation. No extension code disables it,
and the permission set has not changed. The actual Chrome disable reason/version
is still needed. Worker suspension/restart tests do not establish why Chrome's
enable toggle changes. See the [existing diagnostic checklist](chrome-ui-demo.md#deferred-task-chrome-disables-or-hides-the-unpacked-extension).

## FAQ platform applicability

The common answers explicitly limit Chrome to ordinary browser traffic, exclude
other applications/incognito and disclose automatic routing's possible direct
connections. The troubleshooting instruction to reset connection types is
conditional and must be skipped in Chrome when absent. Selective routing applies
to current Chrome, but not the old 0.5.0 screenshot. No unconditional contradiction
with the current Chrome capabilities was found; do not copy native full-device
protection claims into the extension.

## Verification and delivery

Local checks: 74 Vitest tests, TypeScript, ESLint, Prettier, test-origin Vite build,
Python 3.13 FAQ synchronization; installed Chromium navigation/OTP persistence,
browser/worker restart and real loopback PAC tests. Review screenshots use API
fixtures and do not prove live VPN. The FAQ screenshot was visually inspected.
One concurrent local UI run timed out at DEMO; the isolated rerun passed.

The task PR records final product HEAD, actual CI build SHA/run/attempt, every
push/PR workflow and job, artifact identity and verified test publication after
the final push. Test publication uses the existing successful develop push
publisher and the private dashboard's test channel. Production download identities
must remain unchanged. Unpacked installations require replacing files and
reloading in Chrome; there is no automatic update or Web Store release.

Remaining acceptance: reachable workstation/user → proxy → authenticated probe,
actual email OTP sign-in, and Chrome's disable reason. This patch is not a claim
that all four reported incidents are resolved.
