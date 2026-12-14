# Website Google Ads — 1.0.18

Production PATCH from 1.0.17 (base c7871d02, run 49216752534/1).
The existing manual Google Ads page-view action receives one conversion per
public document load after the sanitized Ads config. The Google-supplied USD 1
value is a reporting weight. It does not represent a purchase or revenue.
Account and payment pages, testing and local previews remain excluded.
No API, schema, client or backend follow-up. Record the verified source SHA,
build run, attempt, artifact and deployment checks in the release PR.

## Website Google Ads — 1.0.17

Production website 1.0.16 → 1.0.17 (PATCH, 2026-12-14). The shared initializer
queues one AW-986263541 config and asynchronously loads gtag.js on the exact
production host. It retains the GTM container and excludes account and payment
pages from Ads. The config suppresses personalization signals, clears the referrer
and omits query and fragment from page_location. No purchase or download conversion
is defined. Google-managed settings remain external.

The [Google Ads CSP guide](https://developers.google.com/tag-platform/security/guides/csp)
informs the added origins. Live Chromium verification also required the Ads
script path on googleads.g.doubleclick.net/pagead/ and regional Google image
redirects (ru, de, fr, es, co.uk). Other regional redirects may remain blocked.
Apply the website policy on both public entries with
validation and graceful reload. Keep the prior configuration and static release
for rollback. The main push publisher verifies the same artifact on both servers.
Record source SHA, run, attempt and live checks in the PR. No backend, schema or
client changes or follow-up are required.

## Website Google Tag Manager — 1.0.8

Owner request on 2026-11-29; target **Продакшен**. Public website **1.0.7 →
1.0.8**, an owner-approved PATCH. Backend, clients and database schema are unchanged.
Base: develop `f44bddd3980e7fd50ba4d462393f17050a44d3f6`.

The shared head loads `/assets/google-tag.js` on all 102 localized pages. On the
exact production hostname `prettylisavpn.com`, it preserves `window.dataLayer`,
defines `gtag`, queues `gtag('js', new Date())`, and asynchronously loads the
owner-supplied `https://www.googletagmanager.com/gtm.js?id=GTM-WJ3FT55D`.
This is the supplied Google snippet with initialization moved to a local script
and completed before starting the asynchronous download. Local/test hosts never
initialize the queue or request the production container.

Production Caddy, preview headers and the packaged `_headers` allow the documented
Google Analytics transport origins. Inline/eval script execution remains blocked;
no advertising endpoint, remote style/font or unrestricted origin is added.
Existing IP-location, indexing, billing and download policies are preserved.

The initializer adds no custom events, account identifiers, email, OTP, payment
data or VPN traffic information. The external container's tags, destinations and
data-collection settings remain controlled in Google Tag Manager; source tests
do not establish that a GA property receives events. Review those settings there
before enabling additional tags. No Google account/container configuration is
changed by this repository task.

Verification includes Node syntax/unit tests, the 102-page build, agreement of
all CSP copies, a real Chromium fixture verifying async initialization and a
Google Analytics request under CSP, preview isolation, the existing checkout
browser suite and Caddy routing integration in CI. Fixture Google endpoints do
not send analytics. Local Docker is unavailable; Caddy runs in GitHub Actions.

Publication must use the verified push artifact with its original source SHA,
run and attempt. Production now serves website artifacts from **both HA origins**,
behind the independent edge and compatibility ingress; the legacy website deploy
job alone does not publish this topology. Preserve the current configurations and
website directories for rollback, update only the website CSP on the ingress,
and verify the actual HTTPS response and container load. Application/data workers
must not be deployed or restarted for this static-site change.

Final HEAD, workflow/job results, artifact identity and observed publication
state are recorded in the task PR after the final push. This document alone is
not proof of deployment. No backend follow-up is required by the implementation.

Sources: [Google installation instructions](https://support.google.com/tagmanager/answer/14847097)
and [Google CSP requirements](https://developers.google.com/tag-platform/security/guides/csp).
