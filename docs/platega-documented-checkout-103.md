# Documented Platega checkout — backend/site 1.0.3

Owner-authorized **Продакшен** first, followed by **Тестовый контур** after merge.
Backend and website 1.0.2 → 1.0.3 are compatible PATCH fixes. Android remains
1.0.2/code77; engine 0.9.2 and other clients remain unchanged. No new public API.

## Contract audit (2026-11-27)

The official [authorization page](https://docs.platega.com/) now specifies
`https://api.payplatform.cc` (optional European host `api.eu.payplatform.cc`).
Use the primary documented origin, verified TLS, bounded responses and no HTTP
redirect following or automatic POST retry. Merchant credentials never reach a
checkout host. Read-only GET of an existing production payment on the documented
origin returned 200 with matching transaction, merchant and payload; no payment
was created by this check.

Verified API routes in the official documentation:

- [Create payment](https://docs.platega.com/создание-платежной-ссылки-с-заданным-методом-29203843e0):
  POST `/transaction/process`, method 2, server quote and existing account metadata.
  Only the returned `redirect` is a checkout link; its domain is provider-owned.
- [Payment status](https://docs.platega.com/проверка-статуса-оплаты-платежа-29203844e0):
  GET `/transaction/{id}`. `payformSuccessUrl` is not a checkout recovery contract.
- [Recovery export](https://docs.platega.com/выгрузка-транзакций-в-json-37991987e0):
  POST `/transaction/export/json`, followed by GET of bound transaction IDs.
  The documented JSON array is supported. Download URLs are not followed.
- Legacy recurring recovery uses documented
  [creation](https://docs.platega.com/создать-подписку-40029698e0),
  [list](https://docs.platega.com/список-подписок-40029720e0) and
  [cancel](https://docs.platega.com/отменить-подписку-40029730e0) routes.
  Subscription IDs no longer generate a guessed hosted URL either.

## Behavior and migration

The owner explicitly authorized using the exact API `redirect`, even when its
host differs from documentation examples. Backend and website validate absolute
HTTPS, no userinfo, alternate port, fragment, backslash or control characters,
then preserve the original string. No hardcoded checkout host/path/query mapping.
The website obtains it only from its authenticated billing API, never query input.
Other providers retain their host policy; Windows native restrictions are unchanged.

Migration `0057_platega_redirect_source` adds nullable `create_redirect_url` to
payment and agreement evidence. Only successful authenticated POST responses
populate it. Historical links have unknown provenance, so pending public link
caches are cleared without changing payment IDs, request fences, subscriptions,
paid deadlines or operation status. New API reads also reject legacy cache writes
from an old worker during rolling deployment. Reconciliation can restore a cache
from retained POST evidence; it cannot reconstruct missing evidence from GET.

An uncertain/missing POST response remains PENDING and is reconciled by existing
provider ID, ledger and callbacks. It never creates a replacement charge merely
because the link is absent. Website bounded waiting/error/return still applies.
Terminal confirmation alone extends Premium once, by a calendar month; navigation
is not payment proof. Browser warnings are never bypassed.

## Verification and release receipt

Local checks: backend unit/Ruff/mypy; website unit/build/syntax and rendered browser
flows with a synthetic unknown checkout host. CI additionally exercises PostgreSQL
migration of populated legacy rows, cached URLs from an old worker, restart/retry,
lost POST, missing link, callback deduplication and paid-period preservation.
The deployment uses only successful exact push artifacts. Product/build SHA,
run/attempt, full Actions/jobs audit, production readiness, shared schema and
inactive standby identities are recorded in the PR receipt after actual checks.

Retain a private pre-migration database backup. Migration is additive; never restore
an old snapshot over new purchases. A populated downgrade is refused; use a
compatible forward correction. An emergency old binary rollback retains DB schema
but reintroduces legacy URL behavior and is not acceptance of this fix.

Phone acceptance uses the existing signed Android APK/account. No new Android
build/publication is required. Verify Renew → website → the POST-returned provider
form, same-operation recovery and return. A bank payment/callback/paid extension
requires separate observed evidence; fixture checks do not prove a real charge.
