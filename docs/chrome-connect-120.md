# Chrome Store installation and shared Connect — 2026-12-09

Owner-approved scope: **Тестовый контур**, then **Продакшен**. macOS is limited
to code and unsigned test builds until Developer ID signing/notarization.

| Component | Before | Target | Reason |
| --- | --- | --- | --- |
| Chrome / standalone Connect, including Linux | 1.1.2 | 1.2.0 | Onboarding and desktop installers |
| Windows application | 1.0.2 | 1.1.0 | Ships and registers shared browser component |
| macOS application | 0.8.0 | 0.9.0 | Full test PKG includes the shared component |
| Backend, Android, iOS, website UI | unchanged | unchanged | No shipped application/API changes |

## Cause and compatibility

Web Store installs extension files, not OS native hosts. A clean machine therefore
had no native installation identity. The owner's old 1.1.0 host also lacked the
Store origin in its allowlist. Repairing that local registration restored the old
extension, but could not repair clean-machine onboarding. Official Store identity:
`amejodlldbgjokgmhabbecdmmmhnjchm`.

Chrome now checks the component and durable identity before OTP/DEMO admission.
First install opens an extension tab; an existing app component is reused.
Otherwise the six-language setup screen offers an OS installer and polls while
open, proceeding automatically after installation. Users must open the downloaded
file and accept OS dialogs. No browser restart, separate account or temporary
identity is required. Existing account/settings are preserved.

`com.prettylisavpn.chrome` remains compatible. App alias `com.prettylisavpn.connect`
allows discovery when an obsolete user registration shadows the system host.
Both manifests restrict origins to the existing test, production and Store keys.
Chrome / Connect 1.5.2 → 1.5.3 fixes Store 1.3.2 rejecting newer installers.
For `hello_v2`, `version` stays at the compatible 1.2.0 baseline,
`protocol_version` is 2 and `component_version` reports the real build.
Older hosts without a protocol field use the historical build list.
Existing Store users with a rejected host need the new installer or the updated extension.
No backend change. See the release PR for verified source SHA, CI run/attempt and artifacts. Legacy
`hello` retains the 1.1.2 allowlist compatibility value plus an explicit
`component_version`; updating the desktop app must not break Store 1.1.2 while
Google reviews its extension update. New Chrome also accepts the older handshake.
Windows full app uses HKLM; standalone Connect uses HKCU and fresh per-install directories
so Chrome can stay open. macOS uses system Native Messaging registration and separate
app/Connect package receipts; its app sandbox is unchanged. Linux DEB/RPM install
a static Go host and Chrome/Chromium manifests. No full Linux desktop app exists
in this repository; standalone Connect provides its installation path. Mobile and
ChromeOS are not advertised as supporting desktop native components.

All 22 native variants and HTTPS proxy remain. The existing managed core is compiled
on each platform; no new system TUN, routes, drivers or browsing logs. Native
EOF/deadline cleanup and authenticated loopback behavior remain. Upgrades and
uninstall preserve the durable identity and DEMO accounting.

## Publication

The shared publisher checks SHA/run/attempt, version, backend, hashes, package kinds
and the complete fixed companion set. `/downloads/index.json` exposes
`clients.chrome.connect`; the extension accepts only fixed matching paths on its
own channel's website. Stable files: `chrome-connect-windows.exe`,
`chrome-connect-linux-{amd64,arm64}.{deb,rpm}`, test-only `chrome-connect-macos.pkg`.
Corresponding sources/licenses stay attached to the exact Chrome artifact.
Connect packages are excluded from the extension ZIP; the legacy authenticated
Chrome ZIP/EXE contract remains. Caddy exposes an explicit companion/source
allowlist, never a directory listing. Verify route reload on both authorized
website/download targets: static website publication alone does not reload Caddy.
No backend API/database deployment is required.

Production macOS publication is gated in the shared workflow and unsigned Connect
is omitted from production Chrome catalogs. Test Mac ZIPs include the full
`PrettyLisaVPN-macOS-with-Connect-unsigned.pkg`. Do not call these packages signed,
notarized or consumer-ready. Configure Developer ID Application/Installer,
notarization and stapling before lifting the gate.

## Evidence and remaining release work

Baseline: `c08107a70a5765c6e95083352718b83773983a23`. Implementation in progress.
Local checks: Chrome unit suite, types/lint/build, installed Chromium fixture
navigation, native Go tests, publisher/archive tests, manifest staging contracts.
Fixture/registration checks do not prove live egress or all real server methods.

Before completion: all latest remote HEAD workflows/jobs/check suites; installed
Windows app/component checks; standalone install and automatic resume on each OS;
provenance and test publication; authorized production publication and Store
submission. Record actual product HEAD/build SHA/run/attempt, artifacts and final
CI/live acceptance in the PR without a docs-only push loop. This draft claims no
new build, Store publication or production deployment.

After all work, disconnect and back up the owner's local Chrome helper state;
remove only PrettyLisaVPN browser registrations/binaries and extension auth state,
preserve durable device identity, and verify missing-component onboarding.
Do not delete unrelated apps or personal files. Mac notarization reminder:
2026-12-16 10:00 Europe/Moscow.
