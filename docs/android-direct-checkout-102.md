# Android direct checkout and Platega recovery

Owner-authorized scope: **Продакшен first**, Android only among clients; synchronize
**Тестовый контур** after APK publication and PR merge. Android 1.0.1/code76 →
1.0.2/code77, backend and website 1.0.0 → 1.0.1 (owner-selected PATCH).
Engine 0.9.2 and all other client sources/versions unchanged. Schema unchanged:
0056_device_replacements. Existing callbacks, frozen prices and calendar-month
settlement remain authoritative; no new payment or subscription was created during
read-only diagnostics.

## Observed failure, 2026-11-27

The production backend and website source were cbaf633966b61c6061f7f3dbc20ba6cb582de226.
Authenticated GETs for the latest three existing Platega transactions returned
payformSuccessUrl on payment.platega.com with path /success and exactly id/mh
query keys. Merchant, operation payload, description and amount matched stored
quotes. The two latest operations had no saved payment link and were already
CANCELED by the provider. The preceding confirmed payment remained confirmed.
No raw checkout links, payer fields or credentials were exported.

Both server and browser allowed only pay.platega.io/payplatega.com. The server
also rejected an entire successful create response if its link was not allowed,
discarding the transaction ID and forcing slower ledger recovery. The old
recovery mapper recognized only /success/p/{id}?mh=, so the current form could
not be recovered. These are concrete incompatibilities; historical POST bodies
and responses were not retained, so their exact values are not asserted.

The current provider form was inspected through read-only HTTPS: root without
parameters redirects to /error; root with synthetic id/mh serves the checkout
page bundle. Recovery supports only this exact authenticated receipt shape and
requires matching transaction and merchant. Similar hosts, duplicate/extra
parameters, credentials, fragments and non-HTTPS links remain rejected.

## Checkout behavior

- Explicit Android Buy/Renew intent survives one-time handoff, locale change and
  email OTP when needed. Existing pending operations and request journals take
  priority. Opening a regular account page never automatically starts a purchase.
- The current one-time SBP route starts immediately, using the fresh server quote
  and revision. A legacy recurring route retains its explicit consent screen.
- Provider redirect is same-tab and once per operation. Back/refresh recovers the
  same request UUID. A missing link shows an error after 30 seconds; returned
  confirmation waits at most 90 seconds per visit. Neither timeout is settlement.
- An Android status-request failure stops background polling and offers return
  or explicit retry of the same operation; server-side PENDING remains intact.
- Success offers a return button; errors also attempt return after 5 seconds.
  Browsers may require the visible button. Fixed Android package/scheme targets
  carry no tokens or status. Android reloads billing; it never grants Premium
  from a link. Demo users still require their registered account in the app.
- Invalid/missing create links retain the provider ID; verified GET recovers the
  same payment. Callback and duplicate recovery cannot grant a second month.

## Verification and publication

CI retains the tested backend image for component-scoped production promotion
without deploying unrelated clients or advancing the whole historical main branch.
Only successful push builds are candidates, never temporary PR merge binaries.
Release APK keeps the existing private certificate. Record original product/build
SHA, run/attempt, hashes, all workflow jobs, live versions and standby verification
in the PR/deployment receipt after the final push (avoid documentation-only CI loops).
This document describes implementation, not proof of publication or a live charge.

## Owner acceptance after installing the new APK

1. Upgrade over the current release without uninstalling: account and settings stay.
2. Active Premium shows Renew; Free/expired Premium shows Buy. Cancel still opens
   its existing confirmation; do not confirm cancellation unless intended.
3. Tap Buy/Renew once: no second Pay button on the website, then Platega opens.
   Check the displayed amount before authorizing a real payment.
4. Return/Back before paying: no second transaction and no redirect loop. Refresh
   the page; it must recover the existing operation.
5. If choosing to pay, confirm one payment manually: Premium extends by one calendar
   month from the later of now/paid deadline; refreshing does not add another month.
6. Success → Return to app opens Subscription with the new paid-until date. Repeat
   with the app previously closed. Closing the browser must not lose a paid month.
7. Cancel/fail at the provider: error page, return attempt after 5 seconds and a
   working return button. No Premium grant on failure; existing paid access remains.
8. Lost connectivity/delayed response: no endless Preparing page, no second payment;
   after reconnecting, Check payment recovers the original result.

Real merchant payment, browser-to-installed-release return and physical phone
acceptance must be reported separately from fixture/emulator tests.
