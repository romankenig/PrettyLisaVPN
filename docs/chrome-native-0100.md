# Chrome 0.10.0: browser transports, identity and responsive actions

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
