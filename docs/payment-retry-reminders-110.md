# Payment retry, region display and renewal reminders

## Scope and versions

Продакшен, затем Тестовый контур. Owner-approved Android 1.0.3/code78,
website 1.0.4, backend 1.1.0 (expanded from 1.0.5 for three-stage reminders).
Previous: Android 1.0.2/code77, site 1.0.3, backend 1.0.4. Engine 0.9.2 and
other clients unchanged. Production publication, PR merge and test sync authorized.

## Payment contract

New optional `replace_operation_id` is bound to the account and request fingerprint.
The server checks provider status outside DB locks, then rechecks ownership,
current operation, fresh authoritative PENDING evidence, absence of review/error
and an active lease under account/subscription locks. Unknown POST results cannot
admit a fresh payment. An operation found paid/terminal returns its existing result.
The old pending operation receives `superseded_at` and stays in reconciliation.
Migration 0058 permits only one non-superseded PENDING operation per account.
The overview keeps legacy actions empty while pending and adds `replacement_action`.

Platega's documented `/transaction/{id}/cancel` is a refund, not unpaid cancellation;
it is NOT called. The owner accepted internal replacement. The old link can still
be paid. Every independently confirmed receipt adds a month exactly once. A durable
applied-subscription timestamp permits same-chain settlement after another receipt;
manual/unrelated subscription changes remain held for review. Late settlement keeps
the accepted contract rather than replacing its price. Callback alone never grants access.
Calendar month uses `next_month` without midnight rounding; active renewal extends
from max(now, paid_until), preserving remaining time and time of day.

## Availability and navigation

Russian language OR initial RU: RUB, payment enabled subject to live server offer.
Neither: USD only, payment disabled. Unknown country does not grant eligibility;
Russian language still does. Initial direct country is persisted, independent of VPN.
The approved mixed cases (RU language abroad / another language initially in RU)
also show RUB. Prices are API-owned, never currency conversions invented by the UI.

Explicit Android Buy/Renew can replace a known pending operation. Check operation,
refresh, return and uncertain-request recovery do not create a fresh UUID. A terminal
browser journal no longer blocks a new explicit purchase. Bright return buttons
and one 5-second automatic intent attempt on results retain manual fallback.
Payment buttons do not name Platega in any locale. “platega test” removed.
Windows/Chrome public website cards/pages say Soon; their public /downloads paths
return 404. Existing dashboard artifacts and other client sources remain untouched.

## Mail scheduling and configuration

Migration 0059 adds DAY / SIX_HOURS / EXPIRED stages, unique per contract and paid
period. Old rows become DAY, preserving existing delivery and bearer tokens.
Due times are paid_until minus 24h, minus 6h, plus 1h, using aware UTC timestamps.
The durable worker checks every 30s; SMTP/inbox delivery cannot be guaranteed at
an exact second. Reminder language/origin follows the latest verified purchase, so a production
renewal does not retain a test checkout link from an older immutable contract.
No early send. On recovery, outdated stages are skipped rather
than delivering several contradictory notices together. Last-stage link expires
7 days after paid expiry. Cancellation suppresses all further reminders; renewal
invalidates old-period reminders and tokens. SMTP and settlement share an account
lock so accepted renewal does not race a stale in-flight message.

A dedicated `PAYMENTS_SMTP_PASSWORD` selects payments@prettylisavpn.com as both SMTP
login and envelope/From sender, with PrettyLisaVPN display name. Missing credential
disables reminders, never falls back to auth@. On deployed hosts set this secret in
the existing protected `/etc/prettylisavpn/platega.env`, already persisted/mounted
through PLATEGA_ENV_FILE. OTP configuration is unchanged. No secrets in artifacts.
Six localized HTML/plain-text templates use canonical logo, Rubik with Arial fallback,
Christalle/Purple Heart/Viking palette, exact deadline and payment-only renewal URL.
No tracking pixel or per-user asset URL. Mail clients may use fallback font/block images.

## Validation and rollout receipt

Implementation in progress; no publication claim in this source document.
Local focused Python suite: 166 passed; mypy: 162 source files; Ruff check/format
passed. Website: 28 unit tests and rendered browser scenarios passed, including
explicit pending replacement, stale terminal journals and lost-response UUID reuse.
Three email templates rendered at 360/800px without horizontal overflow; SMTP
authentication verified for the dedicated mailbox without sending a test email. Windows cannot execute Linux deployment shell tests; CI must verify them
against real PostgreSQL/Valkey and Caddy containers. Android instrumentation and
signed release provenance must be verified on the exact product SHA.
The account instrumentation suite now has 32 tests, including pending-payment
Buy/Renew and separate Check operation. The emulator acceptance script must require
all 32 successes; its previous hardcoded count of 31 rejected a passing suite.

Before migration: fresh native PostgreSQL backup, verify restore listing; no data
rollback over later payments. Downgrades refuse to discard replacement or staged
notice history. Deploy compatible backend to both hosts before enabling payments
SMTP so older workers cannot deliver new-stage notices using the old template.
Publish site and exact signed release APK, update inactive standby without activation,
merge approved PR and audit ALL remote HEAD Actions/check suites/statuses. Record
actual product/build SHA/run/attempt, APK SHA/certificate, images, schema, runtime
versions and standby snapshot in PR deployment receipts; no old build proves new code.

## Manual acceptance

1. Russian language / initial RU combinations: RUB + usable Buy/Renew; neither:
   USD + disabled button. VPN country changes must not change initial-country policy.
2. Buy/Renew opens checkout; return unpaid, press Renew again: a fresh transaction.
   Check operation and page refresh do not create a new transaction.
3. Complete one payment: exactly one month, same hour/minute; app refreshes on return.
   Only in an isolated provider fixture test both old/new paid receipts and lost POST.
4. Success/error shows prominent return and attempts app navigation after 5s.
5. Windows/Chrome say Soon, Android downloads; no “platega test” or provider button names.
6. Emails at all three offsets from payments@, correct deadline, branded mobile layout;
   renew after first email: no remaining reminders for the old period.
