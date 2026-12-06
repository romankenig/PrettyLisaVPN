# Telegram invitation — website 1.0.11

Тестовый контур и Продакшен. Owner-approved website PATCH **1.0.10 → 1.0.11** for a small
presentation change. Backend and client versions are unchanged. Base source:
`8addb8d0599eeeb2e22a16d12e921b019afb52d3`.

A compact card immediately before FAQ invites visitors to the owner's
`https://t.me/prettylisavpn` channel. The existing Christalle/Purple Heart and
Viking palette, Rubik typography and product-name casing are preserved. A local
decorative SVG needs no remote asset or Telegram embed. The ordinary HTTPS link
works without JavaScript and opens in the same tab; it does not subscribe users
automatically. All six languages have localized copy. Narrow layouts stack the
content and show a full-width button, with a visible keyboard focus indicator.

No API, schema, account, payment, download or analytics contract changes; no
backend follow-up is needed. Existing FAQ anchors and content remain intact.
See the [navigation note](windows-navigation.md#website-1011-telegram-channel).

Validation includes website syntax checks, Node tests, static build and rendered
browser checks at 320/390/768/1024/1280 pixels in all six languages. The browser
review checks placement, link, fit, keyboard focus and desktop/mobile captures.
Caddy routing is covered by the existing isolated CI integration suite.

The task PR records the verified product HEAD, final push and PR workflow
SHA/run/attempt, job conclusions and artifacts after the final push. Only builds
of those sources verify this card. The owner authorized production publication of 1.0.11 on 2026-12-05.
After accepted develop/main builds, install the exact verified static artifact
on both live HA origins, preserving source SHA/run/attempt. Retain prior site
directories for rollback and verify the public HTTPS card and build contents.
Backend/data services and client downloads are outside this publication.
The task PR records actual deployment receipts and final CI evidence; source
authorization alone is not deployment proof.

## Visible handle — website 1.0.12

Тестовый контур и Продакшен. Owner-approved website PATCH **1.0.11 → 1.0.12**
on 2026-12-06; production publication explicitly authorized. Show the literal
`@prettylisavpn` in mint beside the existing subscription button, between the
copy and CTA on desktop. On narrower screens the handle sits above the button.
It remains ordinary selectable text, identical across six languages. The channel
URL, same-tab navigation and existing button accessibility are unchanged.
No backend, client, API, database, analytics or payment change.

Existing Node/browser coverage now verifies the visible handle, its fit and order
relative to the CTA across six languages and five viewport sizes. Preserve the
verified main artifact SHA/run/attempt on both HA origins, retain prior static
files for rollback, and verify public HTTPS and unchanged application/download
identities. Final source/build/CI and actual deployment evidence belong to the
publication PR after the last push; no older artifact verifies this revision.
