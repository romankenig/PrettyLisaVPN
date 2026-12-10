# Chrome Extension account messages — 1.3.0

Scope: Продакшен; Chrome Extension 1.2.0 → 1.3.0 (owner-authorized MINOR).
Backend and all other clients: version unchanged. Connect is packaged as part of
Chrome; its default version and accepted handshake versions follow 1.3.0 while
older supported companions remain accepted. Base: develop f1c0421b.

## Implementation and compatibility

The existing /messages GET/ACK API supports CHROME_EXTENSION without a backend
change or migration. The worker keeps credentials private and uses a separate
5-second no-store transport that cannot interrupt connection probes or sign out
an account on message errors. It validates v2 responses (64 KiB UTF-8 limit),
falls back to v1 only on 422, and checks session identity before/after each call.
The contract parser follows the existing Windows implementation, locally adapted
so Chrome packaging does not depend on Windows source/build triggers.

Each opening of popup.html is a visit; navigation and token refresh are not.
ONCE requires a matching account-wide ACK before closing or internal navigation;
failures retain the dialog for retry. NEXT_VISIT and REQUIRE_LINK never ACK.
Links are HTTPS only, no credentials or nonstandard ports, opened in background
tabs by explicit click so the toolbar popup remains alive to unlock closing.
This proves browser acceptance, not page load or installation. Chrome can always
close its own popup; no VPN/server enforcement or browser-tab blocking is claimed.
Required notices refresh every 30 seconds and on focus/online (10-second minimum),
retain content on failure, and disappear on expiry/withdrawal. Successful ordinary
lists are not polled. DEMO/pending devices are excluded in both popup and worker.
No content, URLs, credentials or read flags are persisted or logged by the client.

Content is plain text, paragraphs/lists, up to four links. Unknown blocks use the
server fallback, unknown actions are hidden. The six UI locales are ru/en/de/fr/es/zh;
publication content must supply its own translations in localizations. Existing
clients below Chrome 1.3.0 cannot display these messages and need an upgrade.

## Validation and release boundary

Local: TypeScript, ESLint, Prettier, Vitest; production Vite build; installed
Chromium fixture review with six screenshots and mandatory-link/Escape/reopen,
network-failure retention, withdrawal, repeat, ACK retry/navigation, revision/expiry,
and pending-device/DEMO checks. CI also runs existing browser/native/installer and
Connect suites. Fixture evidence is not a real-account delivery claim.

The task PR records final product SHA, all Actions runs/attempts/jobs and artifacts;
local build identity is local, not a released binary. No store publication, merge,
client deployment or dashboard download replacement is implied by implementation.
Those require their respective owner instruction and verified channel build.
The separately authorized personal publication is made through the existing
operator CLI; its private content and account ID do not belong in Git/CI artifacts.
