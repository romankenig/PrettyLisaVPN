# Chrome 1.1.1 — durable Windows device identity and Store compatibility

Тестовый контур, затем Продакшен. Owner-approved Chrome 1.1.0 → 1.1.1,
PATCH. Backend remains 1.4.1; no database, API or other client changes.

The previous registration path converted every failed native hello (including a
slow startup) into browser-local identity when `nativeIdentity` was not set.
Later native recovery replaced that identity with the durable helper UUID. This
could register two account devices. Existing fixed unpacked keys only preserve
Chrome storage across folder upgrades; they do not repair this fallback or
preserve storage across removal/reinstallation or different extension IDs.

Windows account/DEMO registration now resolves identity directly through the
component before sending the registration request, retries one failed startup,
and coalesces concurrent callers. It never falls back to a temporary UUID on
Windows. The component supplied by the unified EXE is required for Windows sign-in
and DEMO, including HTTPS proxy. Existing authenticated sessions/refresh remain
usable. Non-Windows browser-only profile identity remains supported. The durable
UUID file survives installer upgrades and is not a hardware fingerprint.

Existing legacy server records are not hidden, merged or revoked by name. There
is no authenticated proof that two arbitrary Chrome records are the same physical
computer. A previously registered browser-only identity can still require one
transition to the canonical helper identity; subsequent registrations reuse it.
The screenshot's actual history is not established by the code reproduction alone.

Google accepted a browser-only 1.1.0 draft on 2026-12-06 after removing `key` from
the upload manifest. Store ID: `amejodlldbgjokgmhabbecdmmmhnjchm`. Its public key
is recorded in extension-keys.json (not a signing/private key). The installer
registers that origin alongside both existing unpacked IDs. Windows CI exercises
the actual Store origin with the same compiled browser/native sources and checks
the shared identity across all profiles. Existing unpacked keys remain unchanged.

Unit tests reproduce native startup failure/recovery, persistent failure without
registration, concurrent requests, independent profiles, and non-Windows
compatibility. Controller coverage checks no OTP verification/DEMO request is
sent on identity failure. Native/installer/installed-browser CI is required.
No Kaspersky changes or real VPN connectivity test on the user's PC are required.

Build/CI/publication evidence is recorded in the PR after all runs finish. The
Store draft is not publication: final package, listing assets, privacy declarations,
publisher contact verification and Google review remain separate steps. No
backend follow-up required for preventing the temporary Windows identity.
