# Chrome Web Store link — 2026-12-10

## Layout follow-up — website 1.0.15

Owner approved 1.0.14 → 1.0.15 for production. Center the card relative to the
page heading, enlarge the two labels to the right of the Chrome emblem and keep
the install button below. Shorten the introduction to browser-tab traffic and
remove the installation-help link only on the store page. All six locales share
the layout; client/backend versions and downloads remain unchanged. Browser tests
check centering, horizontal logo/label placement, button position and no overflow.
Desktop/mobile screenshots and exact CI/publication coordinates belong in the PR.

Продакшен. Owner-approved website 1.0.13 → 1.0.14 (PATCH). Extension,
Windows and backend versions unchanged. Builds on published website adcbb93e.

Use the owner-supplied listing amejodlldbgjokgmhabbecdmmmhnjchm at
https://chromewebstore.google.com/detail/prettylisavpn/amejodlldbgjokgmhabbecdmmmhnjchm.
Drop account-specific authuser; select hl for each of the six website languages.
The localized Chrome page shows a branded card and store installation button.
The homepage Chrome card is available; no ZIP/EXE download, developer-mode
instructions, invented reviews or store approval badge are shown.
Existing Windows direct downloads and search indexing rules are preserved.

Validation: Node syntax/tests/build, six-language link/no-download assertions,
CI browser/Caddy checks, desktop/mobile visual review. Publish the exact successful
push artifact to both HA static origins; preserve previous contents for rollback.
No proxy/backend/database changes. Product/build SHA, run/attempt, all workflow
results and actual production observations are recorded in the PR after final push.
