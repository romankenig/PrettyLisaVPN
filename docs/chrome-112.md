# Chrome 1.1.2 — Chrome Web Store localization

Тестовый контур, затем Продакшен. Owner-approved Chrome 1.1.1 → 1.1.2
(PATCH metadata change). Backend remains 1.4.1. No API, identity, VPN routing,
permissions or UI navigation changes.

The existing UI translations are also exposed through Chrome's standard
`_locales` directories: en, ru, de, fr, es, zh_CN. English is the manifest fallback;
the existing UI language preference is unchanged. Product name remains PrettyLisaVPN.
Manifest description and action title use message references; the invariant brand
name remains literal for the shared publisher's package identity validation. Store descriptions
can be edited separately only after uploading this localized package.

Tests check locale coverage, message references, brand and Chrome's description
length limit. Existing installed-browser CI checks the built extension loads.
PR evidence records verified HEAD, build SHA/run/attempt and publication checks.
Store draft editing is separate from Google review/publication; publisher verification
is pending Google support. No Kaspersky changes or real user-PC VPN tests.
