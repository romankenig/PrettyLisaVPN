# Windows public download — 2026-12-10

Продакшен. Owner-approved website 1.0.12 → 1.0.13 (PATCH restoring direct
download). Windows remains 1.0.2; backend and all other clients are unchanged.
No Microsoft Store submission, signing claim, client rebuild or API change.

Restore the existing Windows download UI in all six languages. Public GET/HEAD
allowlists include windows.exe, windows-sources.tar.gz and windows-licenses.txt;
dashboard authentication and other unavailable platforms remain unchanged.
Windows pages enter the sitemap and match the production indexing allowlist.

Use the production publisher bytes, never the testing installer: Windows source
f927404ca84eb5d330821bbb5145f3f742912362, original run 48294977609/1,
SHA256 52557675949c58e5a34c9332d1ac9c8b6b4195cb4af21511ccd3259d96b807f8.
The installer is unsigned. Preserve its matching sources/licenses and catalog.

Validate Node syntax/unit tests/build and isolated Caddy GET/HEAD, attachment,
method/authentication boundaries and sitemap. Publish the exact successful CI
website artifact to both HA static origins. Back up the edge config and narrowly
extend its existing public download/indexing routes; preserve HA routing and auth.
Do not roll backend or replace its state. Keep previous site/config for rollback.

Final product/build SHA, CI run/attempt, artifact, all workflow conclusions and
live HTTP/hash checks belong in the PR after the last push. No backend follow-up.
