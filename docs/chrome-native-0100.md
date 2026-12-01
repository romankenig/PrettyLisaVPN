# Chrome 0.10.0: browser transports, identity and responsive actions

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
is the inactive synchronous replica (timeline 10 at promotion). Both now have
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
  Chrome native methods require backend 1.4.0; production is not upgraded here.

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
The test-only deployment does not authorize updating production or its standby;
that scope requires the owner's separate decision. Never work around this by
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
publication and live egress results. Until those results are recorded, deployment
and a fixed workstation connection remain **pending**. Previous 0.9.0 evidence is
historical in [chrome-flow-support.md](chrome-flow-support.md).
