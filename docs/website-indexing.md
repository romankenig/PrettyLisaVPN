# Public website indexing and webmaster setup

## Scope and versions

Owner request on 2026-11-28: **Продакшен**, open public pages for indexing,
publish a sitemap and connect Yandex Webmaster and Google Search Console.
Website **1.0.5 → 1.0.6** is explicitly approved. Backend and clients are unchanged;
no billing, authentication, database or client-download publication is involved.
Shared repository proxy configuration also preserves **Тестовый контур** exclusion;
changing source configuration does not itself mean either environment is deployed.
The owner also requested synchronizing the test website with production. Publish
the same successful website CI artifact and proxy source to both hosts, preserving
the test hostname/environment and its robots/noindex exclusion. Test and production
backend, databases, credentials and client downloads remain separate and unchanged.

Baseline observed on production: website source
`f0080b1a35353b5e6405bbf421ebd4d5b39d51fa`, build run **46036019296 / 1**, version
1.0.5. Its website/proxy sources match develop `5d660fb5b22b30893b8ffe2b0748af8f813ca279`.
The historical main branch is behind the live site and must not replace it.
Final verified product SHA, actual CI build SHA/run/attempt, artifact and deployment
evidence are recorded in the task PR after the last push, without another docs push.

## Search boundary

`src/seo.mjs` generates a sitemap from the existing languages, published platforms
and legal documents. Currently 36 canonical HTTPS URLs are included: six homepages,
six Android download information pages and 24 legal pages. Every sitemap entry is
a real static page, has a self-canonical link and retains localized hreflang links.
No fabricated last-modified dates, query strings, fragments or build identities
enter the sitemap. Adding a public platform requires updating the Caddy matcher;
integration tests compare every sitemap entry against actual production-host HTTP.

Only the production apex permits indexing. Caddy excludes all other hosts and
all routes outside the explicit search allowlist through X-Robots-Tag. Account,
account results, 404 and upcoming platform HTML also retain meta noindex.
Payment responses, API/probes, binary/source downloads and build metadata remain
excluded. Existing authentication and path allowlists are unchanged: noindex is
not access control. Assets remain crawlable for rendering the public pages.

Production robots.txt refers to `https://prettylisavpn.com/sitemap.xml`. It does
not block account/placeholder HTML, so crawlers can read their noindex directives.
The local preview server and non-production Caddy host serve a separate robots.txt
with `Disallow: /` and retain noindex headers. The fallback `_headers` file remains
closed for accidental static-host previews; production Caddy does not read it.

## Verification and publication

- Node syntax checks, all website tests and clean build.
- Caddy tests in an isolated container without host ports: parse the XML, verify
  all 36 GET/HEAD URLs and canonical links, check every excluded generated page,
  verify test-host exclusion, MIME types and unchanged private routing.
- Formatting/lint and diff review. No rendered UI/layout changes or client builds
  are required for metadata-only website changes.
- Publish only the successful current-source CI artifact using the existing
  `infra/deployment/publish_website.py`. Preserve original SHA/run/attempt.
- Back up the active Caddy configuration and previous website symlink; validate
  the narrowly updated proxy configuration before activating it. Update only the
  public website/proxy; do not roll an unrelated backend release or promote the
  stale main branch. Keep the existing environment, certificates and mounts.
- Verify live robots/sitemap, all sitemap pages, excluded routes and build identity.
  Verify the matching website/config snapshot on the inactive standby as required
  by [production mirroring](production-standby.md). No failover activation.
- Rollback: restore the saved Caddy configuration and previous relative website
  release symlink, restart only Caddy if required, and verify both hosts again.

## Owner account setup

Account login and confirmation tokens must come from the owner's actual accounts.
Do not invent tokens or verify ownership under a different account.

On 2026-11-28 the owner supplied the Yandex HTML verification file
`yandex_457093ed2da9a3f7.html` with body `Verification: 457093ed2da9a3f7`.
It is retained verbatim under `sites/public-website/public/`, copied by the build,
and served through Caddy's exact GET/HEAD allowlist. This public verification token
is not a secret. The file stays out of the sitemap and retains the service-file
noindex header. Website remains 1.0.6 as part of this same indexing/setup task;
backend and clients are unchanged. The final PR records its own successful build
and production/standby verification, separately from the initial indexing build.
Do not remove the file after confirmation: Yandex may recheck ownership.

1. Google Search Console: add Domain property `prettylisavpn.com` and obtain the
   exact DNS TXT value. Add it to the existing DNS zone without replacing other
   records, verify ownership, then submit the production sitemap. Alternatively,
   a URL-prefix property may use the supplied HTML file or meta tag.
2. Yandex Webmaster: add `https://prettylisavpn.com`, obtain its actual DNS TXT
   verification value (or HTML/meta alternative), verify and submit the sitemap.
3. Request inspection/recrawl of `/` and `/download/android/` and examine indexing
   diagnostics. A submitted request is not proof of completed indexing.
4. Retain ownership records after verification; both services may recheck them.

No additional backend work is required. Account verification and sitemap submission
are complete only after the respective services show successful confirmation.
Official references: [Google noindex](https://developers.google.com/search/docs/crawling-indexing/block-indexing),
[Google sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap),
[Yandex ownership](https://yandex.ru/support/webmaster/ru/service/rights).
