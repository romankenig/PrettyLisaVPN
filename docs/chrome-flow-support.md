# Chrome 0.9.0 flow and support acceptance

**Тестовый контур only.** Owner approved Chrome **0.8.1 → 0.9.0** and backend
**1.2.0 → 1.3.0**, explicitly only the test backend. These are MINOR additions
(OTP/support flows and a diagnostic contract). Other clients, production apps and
database schema are unchanged. Base develop: `3db2c57b9baf716ce79b77f3b300578d30da2dda`.

## Behavior

- Generated test/production CSP allows the existing initial-country lookup at
  `https://ipwho.is`; no new permissions. This optional lookup no longer blocks
  worker readiness. Its errors remain isolated from connection/authentication.
- Connect immediately shows Disconnect with an animated status. Pending command
  generations and a controller cancellation epoch prevent a cancelled queued
  connect/lease lookup from allocating or activating later.
- Chrome routes all ordinary browser web traffic through its HTTPS proxy, with
  no automatic DIRECT fallback. Control API stays direct, as before. Other apps,
  incognito and non-web traffic are outside extension scope. Legacy split settings
  are ignored; this deliberately removes the pre-1.0 selection behavior.
- Guest Home → back arrow → confirmed cleanup/logout → sign-in. OTP resend has
  a worker-owned 60-second deadline; popup close/worker suspension and changing
  email retain it. Only accepted sends reset the deadline; the server remains
  authoritative for delivery, OTP expiry and rate limits. No OTP value is saved.
- Support permits an edited reply email, up to three PNG/JPEG/WebP screenshots
  (5 MiB each, 10 MiB total, 12M pixels/8192 maximum dimension), and optional logs.
  Backend image normalization/metadata removal and quotas remain authoritative.
  Preview is a snapshot on opening; collection refreshes when submitting.

## Support durability and privacy

One frozen report and exact image bytes are stored in extension-private IndexedDB
before network transmission. Status is checked before POST; uncertain outcomes
retain the same UUID/content across worker/browser restarts. A known receipt
clears the journal. Account changes and logout remove pending content; no tokens
are included in the support journal. This is local profile storage, not OS-vault
encryption. Definitive first-submission rejection permits correction.

Diagnostic schema 3/platform CHROME_EXTENSION is an additive union member of the
existing multipart API, preserving Windows schema 1 and Android schema 2. Only
versions, language/UTC, plan, ownership-checked auth/lease IDs, fixed connection
states/codes and at most 100 UTC events are accepted. No URLs, browsing history,
DNS, request contents, proxy credentials, OTPs or arbitrary exception strings.
Journal events are session-local, capped at 100 and pruned to seven days on append.
The shared JSON fixture is consumed by TypeScript and Python tests.

New mail worker sends Chrome diagnostics as diagnostics.json. Because test and
production share the support database, an older production worker may deliver
the same Chrome projection inline in the mail body (its existing generic path).
It preserves the diagnostic content and screenshots; no production rollout is
implied or required for receipt/idempotency compatibility. No real test email was
sent during automated verification; SMTP delivery is tested with a fake transport.

## FAQ contradictions

The canonical nine questions remain synchronized with the website/Android. Their
premium, protection and split answers still describe Chrome selected routing and
automatic fallback. Chrome 0.9.0 explicitly scopes these answers with a localized
notice: this build supports only all browser traffic and those instructions apply
to other versions. Canonical website/Android copy is not silently changed in this
Chrome task. A coordinated product-copy update remains a separate follow-up.

## Live network evidence — 2026-11-30

Local 0.9.0 build, both Chromium 156 and installed Chrome 147.0.7727.138 in isolated
profiles: DEMO allocation reaches READY at `5.181.49.183:40000`; browser verification
times out. Independent local curl times out during TCP connect, before TLS or proxy
authentication. Current Windows route is `Kaspersky VPN WG Nt Adapter`; Kaspersky
was never disabled, reconfigured or bypassed.

During the same active Chrome 147 lease, authenticated curl from test host
`5.129.211.150` through that exact HTTPS proxy returns HTTP 200 with
`verified: true` and expected egress `5.181.49.183`. Credentials travel only through
process stdin/in-memory, never command lines or captured output. Both disposable
sessions were closed and logout confirmed no pending cleanup.

This proves proxy authentication/egress works from the test host, **not** that the
user's workstation can reach it. A cause within the current network path is not
identified; assigning blame to Kaspersky alone would exceed the evidence. The
connection issue remains open. Repair requires a reachable path to a fleet node
and a fresh real browser proof; an API-host relay would violate the architecture,
and changes to the shared production fleet are outside this test-only deployment.

## Validation and publication

Local: 85 Chrome unit tests, lint/types/format/build; installed-browser fixture review
including cancellation, OTP reopen, screenshots/edited email, interrupted support
submission and recovery without a duplicate POST (Chromium 156 and Chrome 147).
70 backend support tests plus
Ruff/mypy pass. Full local backend run has Windows-only deployment test failures
(POSIX mode 0600/bash paths); these are verified on Linux CI, not bypassed. Local
Docker daemon is unavailable; integration/image checks run in disposable CI services.

[PR 160](https://github.com/romankenig/PrettyLisaVPN/pull/160) records the final
product HEAD, all push/PR workflow runs and jobs, actual
develop build SHA/run/attempt, runtime `/version`, and published ZIP identity/hash.
Publication is only from the successful develop build through the verified client
publisher. A fixture screenshot is not live VPN acceptance. Old historical 0.8.1
artifacts are not evidence for this task. Do not mark workstation connectivity fixed
until its own authenticated browser probe succeeds.
