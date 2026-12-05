# Telegram invitation — website 1.0.11

Тестовый контур. Owner-approved website PATCH **1.0.10 → 1.0.11** for a small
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
of those sources verify this card. Production publication and merge remain
separate owner actions; no existing live deployment is claimed as validation.
