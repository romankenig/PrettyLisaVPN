# Geography of registrations and connections

Тестовый контур and Продакшен (A/B). Owner selected backend 1.6.6 → 1.6.7 and dashboard 0.23.1 → 0.24.0. No client or website release.

Migration 0064_source_country adds nullable source codes to users and client_wireguard_leases. Deploy the migration first. Older binaries ignore the new columns and use the unchanged analytics contract. Do not downgrade the schema during binary rollback. The optional country_history field is computed under the existing report transaction. The first-silence display was removed while the compatible fields remain available.

Both app and web registration capture country on account creation only. A connection uses the source at lease creation and counts once on the Moscow date of verification, including DEMO, with the original session tariff. Registration uses the latest activity tariff that day. Both exclude reserved test accounts. Unknown geography is ZZ. Rows without collected country remain LEGACY and are never attributed to a VPN destination. Shares use all daily events. Six leading countries are shown with the remainder grouped. Selecting any country highlights it against the rest.

The ASGI peer must be supplied by the existing trusted proxy configuration. Never consume a client-provided country or raw forwarded header. Another tunnel or proxy can affect the visible source. The offline database is [DB-IP Country Lite](https://db-ip.com/db/download/ip-to-country-lite), December 2026, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The builder verifies the compressed archive checksum and converts ranges to a binary index. Refresh the dated URL, checksum and attribution together. Missing or private peer addresses produce ZZ. No additional address storage or external lookup at request time.

Verify source and built SHA, CI run and attempt, database revision, live artifact identity, authenticated filtered report and private-route controls in PR receipts.
