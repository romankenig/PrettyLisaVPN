# Chrome Web Store link — 2026-12-10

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
