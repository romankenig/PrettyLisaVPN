# Platega checkout host — backend and website 1.0.2

Superseded by [1.0.3 documented checkout](platega-documented-checkout-103.md):
GET success URLs must not be converted into checkout URLs. The following describes
the historical 1.0.2 implementation, not the current contract.

Owner-authorized **Продакшен** first and **Тестовый контур** synchronization.
Backend and website 1.0.1 → 1.0.2 (compatible PATCH). Android remains
1.0.2/code77, engine 0.9.2, other clients unchanged. No schema/API change.

## Evidence and correction

After shared PostgreSQL/Valkey connectivity recovered on 2026-11-27, both APIs
returned ready. A read-only query found today's existing renewal with a provider
ID but no checkout link. Authenticated GET of that exact transaction returned
`platigate.net/success?id=…&mh=…`; transaction, merchant, payload and description
matched the stored operation. The provider had already canceled this payment.
The published 1.0.1 adapter rejected this host, independently of the network outage.
No new provider transaction was created by these read-only diagnostics.

The backend now includes this exact host alongside existing Platega hosts and
uses the same transaction/merchant-bound query-form recovery. The website's
independent redirect validation permits the same origin. No wildcard, arbitrary
provider-supplied origin, credential, alternate port or fragment is accepted.
Canceled/confirmed receipts never produce a new payment link or second charge.
Callbacks and reconciliation still own settlement and calendar-month extension.

## Verification and publication

Unit tests cover direct create redirects, receipt recovery and adversarial URL
variants. Rendered browser checkout/retry scenarios use the newly observed host.
Run backend Ruff/mypy/unit/integration checks and website build/unit/browser checks.
CI, product/build SHA, run/attempt, exact artifact hashes, actual production/test
runtime identity and inactive standby evidence belong in the PR release receipt.
This handoff describes the change, not proof of live payment or deployment.

Physical phone acceptance uses the already installed signed Android 1.0.2 and
existing account. Test Renew → website → provider, recovery without duplicate
operations, and return to Subscription. A real charge and paid extension require
the owner's manual payment and must be reported separately from UI/fixture checks.
