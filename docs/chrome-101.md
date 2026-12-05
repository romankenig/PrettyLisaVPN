# Chrome 1.0.1

Тестовый контур и Продакшен. Chrome 1.0.0 → 1.0.1 (PATCH); backend remains
1.4.1, no backend deployment or schema change. Kaspersky is unchanged.

The backend label formats the real GET /version as MAJOR.MINOR.PATCH; full runtime
identity remains available in the title and diagnostics. Lisa keeps its casing.
About adds a localized Telegram invitation below support, opening
https://t.me/prettylisavpn in a new tab without an opener.

The installed Windows host had only the test origin registered; production has a
different fixed ID. The installer now registers both official keys and preserves
previous explicit origins. This does not merge Chrome storage or authentication.
Unavailable native methods remain visible but disabled with an installation hint.
HTTPS proxy remains usable without the bridge. Native methods still produce only
an authenticated browser loopback proxy; no system tunnel or route is installed.

Existing users must run the complete new archive's install.cmd once and reload
the extension. A browser extension cannot register a Windows program itself.
The Windows acceptance test loads both fixed identities and checks host access
and stable device identity across folders/profiles. No live VPN claim follows
from these isolated fixture tests.

Final verified source/build SHA, run/attempt, CI and publication evidence are
recorded in the release PR after checks; no older artifact counts as new validation.
