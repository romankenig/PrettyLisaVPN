# Account-scoped Platega diagnostics — backend 1.0.4

Owner authorized **Продакшен**, followed by **Тестовый контур** synchronization.
Backend 1.0.3 → 1.0.4 is a compatible diagnostics PATCH; website 1.0.3, Android
1.0.2/code77, engine 0.9.2 and other clients stay unchanged. No schema, payment
contract, navigation or provider URL changes. This does not resolve Yandex's warning.

## Capture boundaries

Normal logs never contain provider bodies. Private, opt-in Valkey diagnostics
capture only reconciliations for the selected account and authenticated one-time
callbacks linked to its durable operation. Browser traffic and browsing history
are not captured. No public endpoint can enable diagnostics.

The server operator writes `billing:platega:trace:<website-host>:control` with
`account_id`, random `trace_id` (UUIDs), and `expires_at` (UTC Unix seconds), with
an equal TTL of at most 1800 seconds. Production and testing use distinct keys,
even with the shared database/cache. Expired, malformed and nonmatching controls
capture nothing. Delete the control after the phone test.

Records are stored under the same prefix plus `:<trace_id>:events`; the companion
`:count` counts attempted appends. Records expire after an hour of inactivity.
The first 2000 records are retained; count greater than length means overflow and
must be disclosed. Match request/response IDs to identify incomplete exchanges.
Cache failures are isolated from payments and can leave gaps; never describe an
incomplete trace as all traffic. This is temporary diagnostic evidence, not an audit
ledger. Export the redacted records privately, then delete both capture keys.

Outgoing events include UTC time, operation/request IDs, method, fixed API origin,
API path, masked headers, allowlisted body fields, response HTTP status or transport
failure. Incoming callback events record processed authenticated notifications
and their HTTP result; unrelated/unparseable/unauthenticated requests are excluded.
Redaction happens before persistence. Secrets, merchant identity, email/customer
metadata, card fields, free text and unknown values are masked. Checkout URLs keep
only the HTTPS host; their path/query and QR contents are removed. Ledger lists and
non-JSON/oversized bodies are omitted, explicitly marked. No raw body is retained.

## Acceptance

Test account isolation, concurrent context reset, expiry/retention and overflow,
redaction before writes, provider HTTP/transport failures, and callback account
binding. Linux CI supplies real PostgreSQL/Valkey integration. Existing settlement,
lost-create, idempotency and callback duplication checks must remain successful.

Record source/build SHA/run/attempt and all CI results in the PR after actual
verification. Promote only verified artifacts, verify production readiness and
inactive standby image identity, then merge/synchronize testing. No APK publication
is required because client bytes are unchanged.

Phone acceptance uses the existing account and configuration: Renew → hosted
checkout, correlate one operation with its provider exchange, inspect status and
return. Do not create a replacement charge while an existing result is uncertain.
Do not bypass browser security warnings or submit a bank payment automatically.
If the provider form is blocked, CONFIRMED callback and paid extension remain
unverified; distinguish captured exchanges from expected but unobserved steps.
