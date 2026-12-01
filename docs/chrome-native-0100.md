# Chrome 0.10.0: browser transports, identity and responsive actions

## Final acceptance — 2026-12-01

**Тестовый контур и Продакшен.** The owner subsequently approved backend 1.4.0
on both production servers and merging all PRs. Chrome stays on the test channel.
This evidence update is docs-only, `version unchanged`; component versions remain
Chrome **0.10.0**, backend **1.4.0**, other clients unchanged. The earlier test-only
scope and initial promotion below are historical, superseded by this section.

Verified product/build source: `2db4e04c5bfd2cbe5cd615bcab5ef6ce73076ff5`.
[PR #164](https://github.com/romankenig/PrettyLisaVPN/pull/164) merged the AUTO fix;
[PR #159](https://github.com/romankenig/PrettyLisaVPN/pull/159) merged the previously
deployed HA reconciliation fix. Every current-head run, job, check suite and commit
status was reviewed, including push and PR events. Product develop workflows:
[Backend 46596531374/1](https://github.com/romankenig/PrettyLisaVPN/actions/runs/46596531374)
and [Chrome extension 46596531393/1](https://github.com/romankenig/PrettyLisaVPN/actions/runs/46596531393)
completed successfully, including test deployment, real Native Messaging and the
shared verified publisher. PR metadata records the full branch run inventories.

Both production hosts now contain backend, fleet-worker and product-analytics
from that final source/build, with runtime
`1.4.0+g2db4e04c5bfd2cbe5cd615bcab5ef6ce73076ff5`. Timeweb is the active primary;
Netcup's matching containers stay stopped under the existing ownership guard.
Primary `/version` and `/ready` returned 200. No migration or independent writer
start was needed. The exact image was promoted, not rebuilt:

- backend original build `46596531374/1`;
- source image `sha256:4c2365e4885e1085c44f27bc374c8ae1f042998527a94cdf2bb773a2baf0c01e`;
- imported image `sha256:f82e4d6a10870da97b3c42b895400d8ed7ebc1c06d2d684f990945cfe69afc70`;
- image archive SHA256 `719421fac0acf687b7778f630362ed0b6f9f33039cddb008d654bb9105dbcb3c`.

The import's filesystem layers and effective configuration were compared as in
the initial promotion. Both hosts retain the immediately previous Compose in
`/opt/prettylisavpn-ha/app/rollback-backend140-auto/compose.yaml` and final
provenance in `backend140-auto-identity.json` in the same app directory.

The US FREE node previously lacked `proxy_host`, so HTTPS AUTO could not select
the reachable US exit. The existing managed configuration operation enabled
`204.48.17.50` without changing native identity/settings. Operation
`9ec6536a-c9b9-42fa-833f-b436228bc781` succeeded. Its existing publicly trusted
IP certificate passed trust/SAN checks and a Certbot renewal dry-run; the existing
four-hour renewal timer is active. No insecure TLS bypass was introduced.

Real Windows Chrome **147.0.7727.138**, using the published ZIP and unchanged
Kaspersky, confirmed:

| Method | Live result |
| --- | --- |
| HTTPS proxy, AUTO | CONNECTED, US `204.48.17.50`; public test page HTTP 200 and independent browser IP check HTTP 200 with exact expected IP |
| VLESS Reality, AUTO | CONNECTED, same US exit; independent browser IP check HTTP 200 with exact expected IP |
| WireGuard / AmneziaWG, AUTO | READY allocations but NETWORK_ERROR after three attempts; no verified browser egress |
| Relay (`+`) methods | Earlier live RU endpoint timed out from this workstation while reachable from the test server; not accepted as working here |

Synthetic sessions were closed and logged out; the same durable DEMO installation
identity and quota were retained. No system routing, DNS, Kaspersky settings or
other users' devices were changed. Working HTTPS needs no native installation.
Native methods use the bundled `native/install.cmd`; saved method preferences
remain intact, so users with an unreachable saved method must select HTTPS or
VLESS Reality explicitly. UDP/relay reachability remains a follow-up, not a claim
that every offered protocol works on this network.

Published test Chrome **0.10.0**, build **46596531393/1**, source **2db4e04c**:
ZIP SHA256 `99402f71929b47f0ee74d63360cb4fc4d4fd8c86a2b2dad61bac0d9327bf282f`
(12,432,977 bytes); sources SHA256
`867e0721e93d79006a2b5f6dcb6d003dda7e923f13cb6a8fe45e4ed361f16802`.
Downloaded artifacts matched the server catalog and shared publisher validation.
The [stable test ZIP](https://api.test.prettylisavpn.com/dashboard/downloads/chrome-extension.zip)
and [matching sources](https://api.test.prettylisavpn.com/dashboard/downloads/chrome-sources.tar.gz)
require dashboard access. Test backend runtime is
`1.4.0-dev.46596531374+g2db4e04c5bfd2cbe5cd615bcab5ef6ce73076ff5`.
Production client installers were not republished. Later docs-only commits do not
change these accepted binary identities.

## AUTO reachability follow-up — same component versions

The post-promotion workstation could reach the US FREE node's public measurement
port, but not the DE/NL FREE nodes or the RU relay. On one live READY VLESS Reality+
lease, the test host reached the allocated RU port while the workstation's TCP
connection and authenticated proxy request timed out. Kaspersky was not changed.

Chrome now retries a failed AUTO egress check up to three total allocations, only
for direct methods and NETWORK_ERROR after READY. It retains the previous proxy
override (fail-closed) and waits up to 60 seconds for confirmed removal before
allocating again. Cancellation, pending cleanup, explicit country selection,
egress mismatch and explicitly chosen relay methods do not silently select a
different country/protocol. A fresh native installation defaults to VLESS Reality
without a relay; existing saved choices remain intact.

The backend prefers another eligible exit after this Chrome device's unverified
AUTO session was confirmed removed within five minutes (bounded to 16 recent
attempts, same method/account/device). Normal quality ordering remains within each
group. Verified sessions and other client platforms retain their previous
selection. All existing capacity, plan, country and quota checks still apply;
no request fields or database migration are added. Regressions cover three
attempts, fresh idempotency keys, retained proxy enforcement, cancellation, cleanup
failure, successful/old history and FREE-only admission. Real egress acceptance
and the final build/deployment identities must be recorded in the follow-up PR.

## Production backend promotion — 2026-12-01

**Продакшен, оба сервера**, explicitly approved by the owner after the test-only
implementation below. Backend **1.2.0 → 1.4.0**; Chrome remains **0.10.0** within
the same logical task. Other clients and schema unchanged. Kaspersky remains on.

Live Patroni role checks supersede historical host labels: Timeweb
`72.56.83.148` / `10.77.29.1` is primary, Netcup `62.83.149.83` / `10.77.29.2`
is the inactive synchronous replica (timeline 10 at promotion). Initially both received
backend/fleet-worker/product-analytics containers and saved Compose definitions
for `1.4.0+g19d0bcfc2678638a9b6d1e52391e5dad505698da`. Standby containers remain
stopped. The installed ownership guard reconciled the primary; no independent
writer start, data migration, routing change or client publication was performed.
Public `/version` reports the new production identity; `/ready` returned 200.

The exact tested development image was exported and imported, not rebuilt:

- source SHA `19d0bcfc2678638a9b6d1e52391e5dad505698da`, original build
  `46466749678/1`;
- source Docker image ID
  `sha256:a2c60e4355a8de36132c7a1634c52d5d2bf2aa4638d28459ac01106f32736a26`;
- imported Docker image ID
  `sha256:6f1ebce6373fe7e6c7861f3ec3125923662dc924fa794d29eaf830b338faa284`;
- exported archive SHA256
  `0648cd9d7b94ec80ba29bf293b466fd34029d0f5b8ab71fb7fa3d3121a933767`.

Docker import materialized absent empty/false configuration fields; filesystem
layers, architecture, OS and effective image configuration were compared before
activation. Both hosts retain the old image and root-only rollback Compose at
`/opt/prettylisavpn-ha/app/rollback-backend140/compose.yaml`, with promotion
provenance in `backend140-identity.json`. Rollback to 1.2.0 would restore the known
Chrome native admission incompatibility and requires an explicit operational
decision. Business-data replication and HA fencing remain active.

Post-promotion real Chrome checks reached READY for VLESS Reality+, WireGuard,
WireGuard+, AmneziaWG and HTTPS without the former `VPN_ACCESS_ENDED` rejection.
They still failed egress verification with `NETWORK_ERROR`; this promotion alone
does **not** establish working browser VPN. Synthetic leases were closed and the
test login logged out. Further live diagnostics and final PR/CI identities belong
to the follow-up PR; do not substitute build or authentication success for egress.

**Тестовый контур.** Owner approved Chrome **0.9.0 → 0.10.0** (including the
Windows native component), backend **1.3.0 → 1.4.0**, and explicitly **only the
test backend**. MINOR: real native transports and additive Chrome admission.
Base develop: `1c55a0ac068a9fdadea3422dd6abe1797f343283`.
Initial product commit: `8e526194225b9df0e9f664466f1d8058ece583ff`; final product/build
identities and CI results are recorded in PR #161. Other clients and the
shared managed engine remain unchanged (engine dependency 0.9.2). No migration.
Common publisher/CI rules serve both environments; this task deploys only test.

## Implemented behavior

- HTTPS proxy remains the installation-free option. Windows x64 users can install
  `native/install.cmd` from the Chrome ZIP. Settings → Connection methods selects
  WireGuard, AmneziaWG, VLESS Reality/TLS, VMess TLS, Shadowsocks 2022, Hysteria 1/2,
  Hysteria 2 Salamander, SSTP or SoftEther, with corresponding relay (`+`) variants.
  These are real adapters from the existing managed engine, not renamed proxies.
  Availability remains server/plan/country controlled. Changing a method requires
  confirmed cleanup of an existing lease; no concurrent second allocation.
- The native host replaces the engine's TUN input with an authenticated
  `127.0.0.1` HTTP proxy **before** constructing the core. Chrome uses this local
  proxy; encrypted uplinks use the selected protocol. No system routes, adapter,
  WFP, system DNS or system proxy changes. Kaspersky remains untouched.
- Connect is confirmed only by the existing authenticated probe through the
  proxy and expected egress IP. A RUNNING engine or accepted lease is insufficient.
  Ordinary web traffic has no DIRECT fallback; the control API retains its
  existing direct exception. Other apps/incognito/non-web traffic remain outside
  scope. Literal IPv6/private destinations are blocked by the native routing.
- Host commands use bounded Native Messaging frames and an exact extension-origin
  allowlist. Keys are X25519-generated; private keys and proxy credentials remain
  in memory / trusted extension session storage, never durable identity or UI.
  No arbitrary engine configs, routing overrides, paths or log settings accepted.
  EOF/stop closes the listener; a local watchdog expires it without a renewed
  deadline (client 90 seconds, hard host bound 180, capped by lease expiry).
- Missing/expired native host cannot produce CONNECTED. Browser restart drops
  connection credentials, restores previous Chrome settings and requires a new
  connection. Existing HTTPS-only clients remain compatible with backend 1.4.0.
  Chrome native methods require backend 1.4.0; the final acceptance section records
  the separately approved production upgrade.

## Devices and UI

Unpacked copies in different folders have different Chrome extension IDs and
storage. The existing backend already reuses `(account, installation_id)`; logout
does not create a new device. Install/seed the native bridge **while upgrading in
the existing extension folder**, before moving to another folder. The bridge
retains one random installation UUID per Windows user under
`%APPDATA%/PrettyLisaVPN/ChromeBridge`; later folders reuse it. Independent Chrome
profiles on that Windows user share this device identity. Existing duplicates
are not automatically merged or revoked; revoked entries are hidden from the UI.
Without the bridge, preserve the same extension folder/profile when upgrading.

Every foreground async action shows a sticky animated status, including support
loading/submission and device refresh. The connection status keeps its own spinner
and immediate Disconnect control. Foreground work interrupts only an outstanding
egress probe; mutations remain serialized. Alarm ticks and proxy errors coalesce.
Home places the connection-method shortcut and guest sign-in on separate rows.
VPN errors appear on Home, not as an unrelated support submission error. Support's
durable idempotency journal, attachment bytes and retry semantics are unchanged.
Country rating uses the API's 0–100 score, Android's three-bar thresholds, and the
maximum available country score for AUTO; missing/invalid data displays a dash.
Live acceptance found that the country API accepts only the optional
`method=https_proxy` selector. Native methods now omit that selector, as Android
does, so DEMO/login refresh and method changes do not fail with validation_error.
This is a correction within the same 0.10.0/1.4.0 task; backend is unchanged.

Live acceptance also found a shared-worker compatibility prerequisite. The test
host uses `SHARED_CONTROL_PLANE=true` (not the historical isolated secondary
controller). Production 1.2.0's worker processes the same lease table and rejects
native `CHROME_EXTENSION` principals. Test native leases were closed with
`VPN_ACCESS_ENDED` while their account, device and auth session remained valid;
some were closed before activation. All workers that process this shared table
must admit the new platform/method pair before live native egress can be accepted.
The original test-only deployment did not authorize updating production or its
standby; the owner subsequently approved both, as recorded above. Never work around this by
registering Chrome as a different client platform or disabling principal checks.

## Packaging and evidence

The shared verified publisher checks the native binary's hash, bytes, version and
source SHA/run/attempt against the extension. Chrome ≥0.10.0 requires matching
`chrome-sources.tar.gz`, including native/managed sources, pinned core patches,
vendored dependencies and third-party licenses. Existing stable download URLs and
older Chrome packages remain compatible. The installed README links directly to
the authenticated sources download; the existing dashboard UI is unchanged.
The executable is honestly unsigned.

Local validation: TypeScript lifecycle/transport/identity/privacy tests, Python
principal/publisher tests, Go host tests and vet/license checks. Installed Windows
Chrome exercises real Native Messaging, two distinct unpacked folders through the
actual background adapter, key generation, local proxy startup and confirmed stop.
This fixture check does **not** prove live VPN egress. PostgreSQL admission,
quota/cleanup and repeated Chrome OTP/logout/login tests run in Linux CI.

[Task PR #161](https://github.com/romankenig/PrettyLisaVPN/pull/161) records the verified product HEAD, every push/PR workflow and jobs,
then the actual develop artifact SHA/run/attempt, test backend runtime identity,
publication and historical live egress results. Final deployment and accepted
HTTPS/VLESS workstation egress are recorded above and in PR #164. Previous 0.9.0 evidence is
historical in [chrome-flow-support.md](chrome-flow-support.md).
