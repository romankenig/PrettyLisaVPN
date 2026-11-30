# Yandex.Metrika on the public website

Owner request: 2026-11-29, **Продакшен**. **Version unchanged: website 1.0.8 →
1.0.8**, explicitly requested by the owner instead of the proposed 1.0.9.
Backend/client versions and schema are unchanged. Base: develop
`de930b54b2ecc506ae948e68332674efde01362f` (merged Google Tag Manager task).

The shared template loads `/assets/yandex-metrika.js` on public pages. It uses
counter **114764646**, the supplied async loader/duplicate-download guard and
the supplied `ssr`, `webvisor`, `clickmap`, `ecommerce: "dataLayer"`, referrer,
URL, accurate-bounce and link-tracking options. Existing GTM `GTM-WJ3FT55D` and
its data layer are preserved. No synthetic purchase events are added.

The exact production hostname enables initialization. Local/test hosts and all
localized account/payment screens are excluded; the private screens do not
contain either the initializer or the noscript image. This avoids recording
OTP/email/payment content or account handoff URLs. Public-page views, URLs,
referrers, clicks and Webvisor interaction data are sent to Yandex as requested;
this does not collect VPN browsing destinations or traffic. No business data is
added to the shared data layer by this integration.

The supplied noscript image uses `/assets/yandex-noscript.gif`: Caddy redirects
GET/HEAD to the fixed `https://mc.yandex.ru/watch/114764646` only on the production
apex, without forwarding query parameters. Other hosts and the local preview
return 204. This keeps JavaScript-disabled testing visits out of production
analytics. The image's positioning is in local CSS rather than an inline style.

`src/content-security-policy.mjs` defines explicit Yandex collector, Webvisor and
viewer origins from the official guide; the Caddy copy is checked against it.
The build and preview use that same policy. Inline/eval scripts stay disabled.
Private account/payment routes retain an additional `frame-ancestors 'none'`
response policy, so enabling Yandex's public-page viewer does not permit framing
the authenticated portal. No backend controller or database endpoint is added.

Validation: Node syntax/unit tests, the 102-page build, existing checkout/browser
acceptance plus mocked Google/Yandex requests under actual CSP, and real Caddy
integration for the fixed noscript redirect, test-host exclusion and private-page
headers. Fixture requests never reach analytics services. Local Docker is not
running; Caddy checks use an isolated container/CI.

Publication follows the existing HA topology: verify a successful push artifact,
preserve its SHA/run/attempt, back up both website origins and the ingress config,
install only the artifact and the reviewed website routes/CSP, then check HTTPS
and real counter loading. Do not deploy/restart backend/data workers. Rollback
restores the saved website files and ingress JSON. The unchanged version is not
an artifact identifier; use source SHA/run/attempt for this task.

Final source/build SHA, every workflow/job result, artifact IDs and observed
publication state are recorded in the task PR after the last push. Counter
settings and visible Yandex reports are distinct from verified HTTP delivery;
no authenticated report inspection is claimed without evidence.

Sources: [Yandex CSP guide](https://yandex.ru/support/metrica/ru/code/install-counter-csp)
and [Webvisor configuration](https://yandex.ru/support/metrica/ru/webvisor/settings).
