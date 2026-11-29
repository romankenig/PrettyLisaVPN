# Website header and copy — 1.0.7

Owner request, 2026-11-29: **Тестовый контур и Продакшен**. Website
**1.0.6 → 1.0.7**, owner-approved PATCH. Backend and native/browser client versions
are unchanged; there are no API, database, payment or download-policy changes.

The local starting checkout was stale (0.7.2), and develop still listed 1.0.5.
Read-only production inspection identified the already published indexing revision
`f4e7aabc56b67810ecc55929dc33a3de9d7073db`, website 1.0.6, run 46136999587/1.
This task builds on that source, preserving sitemap, canonical/indexing rules and
the Yandex verification file. See [indexing handoff](website-indexing.md).
The historical main branch must not replace the actual live website baseline.

## Implemented behavior

- Remove the general launch-soon notice from all six homepages. Upcoming platform
  labels and their existing availability remain accurate and unchanged.
- Every localized headline uses a comma before the existing line break:
  «ваш интернет, / ваши правила.» and its equivalents in all six languages. Chinese
  uses its full-width comma «，». This owner clarification remains in task 1.0.7.
- Platform cards and download headings use Android, Windows, Chrome, TV, iOS,
  macOS and Linux; descriptions preserve iPhone, iPad and Mac spelling.
- Every shared header has a localized sign-in link to the existing `/account/`
  route. Guests see the current email OTP guard; authenticated users see their
  existing subscription portal. Clicking the header does not create a payment,
  bypass consent, or introduce another authentication flow. The current locale
  stays selected, and the existing portal still determines applicable currency.
- Header controls wrap at smaller widths, retaining keyboard-accessible links,
  language selection and the existing brand styling.

## Validation and publication

Node syntax checks, website tests, clean static build (102 pages), existing rendered
checkout/return suite, plus header navigation and casing checks in six languages
at 320/390/768/1024/1280px. Browser fixtures do not send real OTPs or charge money.
Desktop/mobile captures are generated from the task source. CI additionally checks
real Caddy routing in an isolated container, including search and private routes.
Review formatting, changed-file diff and documentation links before publication.

Publish only the successful current-source push artifact through the existing
atomic website publisher, retaining original SHA/run/attempt. Preserve active
host-specific proxy configuration and backend containers; this is a website-only
publication. Verify both HTTPS sites and the inactive production standby snapshot.
Rollback restores the previous relative website symlink; no data rollback is needed.

The task PR records final product HEAD, push and PR build SHAs, all workflows/jobs,
artifact identity and actual publication/standby evidence after the final push.
The immutable build-time `deployment: not-published` field is not a live status;
deployment receipts and HTTPS observations establish publication. No backend
follow-up is required.
