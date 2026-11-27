# Fresh checkout on explicit purchase

## Scope

Продакшен, затем Тестовый контур. Owner-approved PATCH versions: Android
1.0.3/code78 → 1.0.4/code79; backend 1.1.0 → 1.1.1; public website 1.0.4 → 1.0.5.
Engine 0.9.2 and other clients unchanged. Production publication, merge and test
synchronization are authorized. Cancellation-button changes were explicitly
deferred; this task does not alter cancellation rules.

## Behavior and compatibility

- Android keeps Buy/Renew and removes the separate pending-payment status action
  and technical explanation. Its existing authenticated website handoff remains.
- Each new website/native purchase action recovers any uncertain journal POST
  using its saved UUID, without navigating to that receipt. It then reads a fresh
  overview and submits a new request, replacing the known unpaid operation.
  If recovery finds a successful payment, display that verified result instead.
- Only a checkout authorized by the current payment POST may redirect. An ordinary
  account visit/reload, GET status, or provider return cannot open an old URL.
  Fallback payment buttons start the same fresh-purchase flow, not old anchors.
- Reminder links resolve status only. A new Pay request replaces a known pending
  renewal. Replaying the same UUID reuses the stored command, including revision
  and replacement ID; a different notice cannot reuse that request key.
- The backend withholds URLs of superseded operations, including old request
  replay. It retains receipt reconciliation and exactly-once paid extensions.
  Unknown provider creation/GET outcomes still block replacement until resolved.
- Replacement remains local supersession, not a provider refund/cancellation.
  The documented Platega refund API is not called. A previously copied external
  link may still be paid; independently confirmed receipts remain payable rights.
- Existing endpoints and fields remain compatible. No migration; schema stays
  `0059_renewal_stages`. RU language OR initial RU still enables RUB payment.
  Provider-returned HTTPS URLs are used unchanged, with no browser-warning bypass.

## Verification and release ledger

Local checks: backend Ruff formatting/lint, mypy; operation-policy unit tests;
website unit tests and browser scenarios with distinct mocked receipt URLs.
Regression coverage includes ordinary reload, fresh Android entry, reminder Pay,
lost HTTP responses, old-request replay, late paid receipts and unknown outcomes.
Android keeps the 32-case AccountScreensTest suite and changes the pending-payment
case to assert enabled Buy/Renew and absence of the old checkout action.

Windows cannot run POSIX deployment permissions/shell tests or real PostgreSQL
integration checks. Those remain mandatory Linux CI checks, not waived tests.
No live payment or phone acceptance is claimed by mocked browser/emulator tests.

Product/build SHA, successful run/attempt IDs, signed artifact hashes, actual
production deployment and test synchronization receipts will be recorded in the
task PR after validation. This document alone does not claim publication.

Backend follow-up: none beyond publishing 1.1.1 before website 1.0.5, preserving
the existing payments SMTP secret, shared database and inactive standby policy.
