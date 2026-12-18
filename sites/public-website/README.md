# PrettyLisaVPN website · 1.2.2

Production website 1.2.1 → 1.2.2 enables the Android TV card in six languages.
The universal APK route /downloads/android-tv-universal.apk and matching sources follow the signed TV
publisher. Only version, byte count and SHA-256 are read from the production
catalog. Download links work without JavaScript. No API or schema changes.
Publish the signed Android TV 1.0.0 (7) set first, then verify the exact two
public paths on both entries before deploying the site. Keep dashboard access
private. The release PR records the source commit, CI runs and deployed identity.

A compact Telegram invitation with visible `@prettylisavpn` appears before FAQ
in all six languages.
See the [handoff](../../docs/website-telegram.md).

Yandex.Metrika `114764646` is installed on production public pages alongside GTM,
with the supplied Webvisor/clickmap/link/ecommerce options. Account/payment screens
and test hosts are excluded. Version unchanged by owner instruction.
See the [Yandex handoff](../../docs/website-yandex-metrika.md).

The production apex loads Google Tag Manager `GTM-WJ3FT55D` through a local
initializer on every localized page. Testing hosts and local previews do not
initialize it. CSP permits the Google Analytics endpoints while retaining strict
script execution. See the [analytics handoff](../../docs/website-google-tag.md).

Production search indexing includes 36 public localized pages with canonical URLs
and a generated sitemap. Account, payment, operational and upcoming-platform pages
remain excluded, as do local previews and the testing host. See the
[indexing handoff](../../docs/website-indexing.md) for deployment and webmaster setup.

The shared header now includes sign-in to the existing localized account portal.
The homepage drops the launch notice, fixes hero punctuation in all six languages and preserves
platform name casing. See [handoff](../../docs/website-header-copy.md).

Current behavior: Russian language or persisted initial country RU enables RUB
checkout; other users see USD with payment unavailable. Explicit Android Buy/Renew
can replace a verified unpaid operation, while Check operation only reads status.
Result pages offer a prominent app return and one automatic return attempt.
Payment buttons use generic labels without the provider name. Windows and Chrome
downloads are marked Soon and are unavailable on the public website.
See [payment and reminder handoff](../../docs/payment-retry-reminders-110.md).
Validation includes 28 website unit tests and rendered payment/recovery scenarios.
The milestone descriptions below retain historical context.

Current production checkout uses one-time SBP. An explicit Android purchase intent
starts hosted checkout immediately; ordinary account visits and recurring consent
remain interactive. Missing-link/confirmation waits are bounded, with recovery of
the same operation and an Android return button. See the
[current handoff](../../docs/android-direct-checkout-102.md). The next sections
describe earlier milestones and do not supersede the current one-time contract.
Browser acceptance covers automatic Android Buy/Renew, the current Platega host,
30-second missing-link recovery, failed status requests followed by retry of the
same operation without a second purchase, and verified return.
Physical-device acceptance of browser-to-app links remains a separate release check.

Test restoration: monthly recurring SBP opens directly in the same tab after
inline consent. Return pages recover the authenticated operation after refresh/login
and show its verified result; unknown outcomes keep waiting. Unavailable checkout
disables Pay on the offer. See the [handoff](../../docs/website-recurring-restore.md).

Current-plan badges include matching emoji; the language picker uses local flags
for its current language and options. See the [handoff](../../docs/website-plan-emojis-language-flags.md).

The homepage uses a download CTA and spells out one account. Ready downloads
come first, followed by TV, iOS, macOS and Linux. Only downward arrows remain.
See the [handoff](../../docs/website-download-copy.md).

Download pages no longer show store placeholder cards in any supported language.
See the [handoff](../../docs/website-store-mentions.md).

Chrome now has a public ZIP download, six translated installation guides and
version/size/hash metadata from the same verified publisher used by other clients.
Successful develop builds update the public feed automatically; unpacked Chrome
installations still require replacing files and reloading. See the
[Chrome handoff](../../docs/chrome-ui-demo.md) for exact publication evidence.

The account page keeps PREMIUM, its monthly price and a visible Pay button
through email sign-in and unavailable-provider/catalog states. Pay is enabled only
for a fresh supported offer with live recurring capability and explicit consent.
Pending-operation recovery never creates another payment after an unknown result.

Version 0.5.2 combined the already live legal templates with Windows guest identity
disclosure; see the [publication handoff](../../docs/windows-android-parity.md#website-publication-reconciliation).

The privacy policy and terms now follow the owner's supplied templates, with
numbered sections, contents links and six synchronized translations. See the
[legal revision handoff](../../docs/public-website-legal.md) for adaptations,
validation and the distinction between editing and legal approval/publication.

Minimal static website on https://prettylisavpn.com. Five homepage sections,
seven platform pages, four documents, a billing portal and six translated languages.
The informational website was previously authorized for publication. The new billing
portal is implemented, but real Platega payments remain disabled pending merchant
credentials and live acceptance. See [billing handoff](../../docs/platega-billing.md).
This revision preserves the deployed 0.3.1 moderation copy, document buttons,
currency layout and native Android capture from PR #52. Its prices now come from
the database API, and purchase/manage links open the authenticated billing portal.

## Run and verify

Node.js 24, no website runtime npm dependencies. Rendered acceptance reuses the
locked Playwright dependency from `apps/chrome-extension`; run
`node tests/browser-review.mjs` after installing that workspace's dev dependencies.
From this directory:

```text
npm run dev
npm run check
npm test
npm run build
python3 tests/test_caddy.py
```

Preview listens only on http://127.0.0.1:4180. `PORT` selects another port.
Rebuild and reload after edits. Caddy integration tests require Docker and use an
isolated disposable container without host ports or production changes.

`npm run check:release` / `SITE_RELEASE=1` intentionally fail while commercial
requirements remain unresolved. They do not block the authorized informational
website publication and do not activate payments.

## Structure

- `src/locales/*.json`: complete ru/en/de/fr/es/zh UI and legal content.
- `src/structure.mjs`, `src/pages.mjs`: 102 static pages; contextual language links.
- `src/app.js`, `src/downloads.mjs`: accessible language menu and safe optional
  version/size/hash metadata; no browsing analytics.
- `src/portal.mjs`: OTP/cookie-authenticated billing portal; payment-authorizing
  prices and operations come only from the backend API. A public cached/reference
  price is display-only when account offers are unavailable. The browser holds no provider secrets
  or card details. Its account-scoped local journal stores only operation/request
  identifiers and the original command for safe retries; the session cookie is
  Secure, HttpOnly and SameSite=Strict. Bank agreement happens on Platega's page.
- `src/model.mjs`: internal commercial readiness; not shipped to browsers.
- `assets/screenshots/`: unchanged native captures and exact CI provenance.
- `scripts/build.mjs`: clean static output, local Rubik/brand assets and build ID.
- `tests/`: Node and real Caddy checks, including public-file/private-path boundary.

`Public website preview` checks and packages a CI ZIP; it never deploys. Deployment
uses the verified push artifact and an atomic website symlink on the main server.
The existing verified client publisher supplies `/downloads/android.apk` and
`/downloads/windows.exe`, source archives, licenses and metadata automatically.
Only those exact files become public; dashboard authentication is preserved.

See [handoff](../../docs/public-website-redesign.md) for versions, validation,
commercial follow-up, publication evidence and rollback. Build identity records
source SHA/run/attempt; live deployment evidence is separate and recorded in PR50.


### Checkout URL contract (1.0.3)

The portal opens the exact HTTPS redirect returned by its authenticated billing API.
Provider domains are not a fixed list; no URL is constructed from a success-page
address. Unknown checkout hosts are covered by `node tests/browser-review.mjs`
using intercepted fixtures, without contacting a provider or charging a customer.
See [the documented contract and release handoff](../../docs/platega-documented-checkout-103.md).

### Fresh purchase actions (1.0.5)

Buy/Renew/Pay starts a fresh checkout, including Android handoffs and reminder
links. Recover uncertain POSTs with their original request UUID before replacing
a known unpaid receipt. Account reload and status checks never reopen old provider
links. The UI uses ordinary payment labels without link-replacement explanations.
`node tests/browser-review.mjs` also runs `fresh-checkout-review.mjs`, with distinct
mock receipt URLs, lost responses and rejected-request recovery. No live charge
is made by these tests. See [handoff](../../docs/fresh-checkout-111.md).

## Pricing actions (production 1.0.18 → 1.0.19)

Free opens the localized account page. DEMO links to the current page's
`#download` platform picker. Both use the quieter secondary style across all
six locales. No client, checkout, backend or schema changes are needed.
See the release PR for verified source SHA, build run/attempt, paired website
artifact and live checks. Rollback uses the retained 1.0.18 website release.
