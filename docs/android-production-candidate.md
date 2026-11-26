# Android private production candidate

Scope: test environment is the source; production is the target API. Owner approved
Android 0.33.1/code 73 → 0.34.0/code 74 on 2026-11-26. Other versions unchanged.
Owner's follow-up on 2026-11-26 authorizes merging PR #137 to develop after all
checks pass and publishing the Android debug APK to the testing dashboard, then
returning to production migration. This supersedes the earlier no-develop-merge
restriction for this PR. Main merge, production downloads, release tags, Google
Play upload, production backend deploy and server cleanup remain unauthorized.

## Source and compatibility

Exact source X: `2a27647c3275da2dfb3ac961dc77602cb6611094`, Android CI
[45659667001/3](https://github.com/romankenig/PrettyLisaVPN/actions/runs/45659667001/attempts/3),
arm64 SHA256 `bb6539ae5fea931784622f95a719348465db0c59f54ea27a3a312199f674773b`.
Its APK is 28,456,768 bytes. Physical Google/Yandex acceptance is still pending.

Production 0.30.3/code 62 also uses `com.prettylisavpn.android.dev`, debuggable=true,
and public debug certificate SHA256
`5511544a2a08d3ad0cd10ca7990d809b7962bbab6778d0493b4c469ebb424942`.
Release uses `com.prettylisavpn.android`: separate installation and login, not an
update over `.dev`. Never delete the old installation to simulate an update test.
DEMO uses signing-key-scoped ANDROID_ID; preservation of its existing server
principal/quota across the identity transition requires a separately approved
migration. This remains a blocker, not an accepted quota reset.

## Signing and builds

One permanent RSA-3072 identity has been created outside the repository. Public
certificate SHA256: `7d75136bb5ed069dbaa46b5f6f8c899d0063faa22f73b7420c1aaabd47d57679`.
Alias: `prettylisavpn-android-release`. Encrypted PKCS12 and Windows CurrentUser
DPAPI-protected password are local only, access restricted to owner and SYSTEM.
Owner must retain an encrypted off-device backup; DPAPI alone is not a portable backup.
Never print the password or place a keystore in source, CI logs or artifacts.

Delivery build requires `PRETTYLISA_RELEASE_STORE`, `PRETTYLISA_RELEASE_PASSWORD`
and a full `-PsourceSha=<commit>`; optional `PRETTYLISA_RELEASE_ALIAS` selects the alias.
Release API and website are fixed production origins independently of debug's
`apiBaseUrl`. Missing/invalid credentials and public debug identity fail closed.
`-PreleaseVerificationOnly=true` produces **unsigned CI verification outputs**;
they are never delivery candidates. Existing public CI does not upload release APKs.
CI encrypts baseline/optimized unsigned inputs, mapping and matching sources with
a separate transport recipient certificate. Its private key stays on the owner's
computer, independent of the permanent signing identity. Only ciphertext is
uploaded for 14 days; decrypt, check provenance, sign and verify locally before delivery.

Release optimization defaults on. Use `-PreleaseOptimize=false` for the same-release,
same-ABI baseline; compare against optimized release separately from X debug.
All four ABIs, languages and required native libraries remain present.
Keep Gson persisted/wire models and JNI bindings; validate final optimized runtime,
not just debug fixtures. Final APK requires apksigner verification and a recorded
package/code/certificate/ABI/hash/source SHA/run/attempt identity.

## External blockers and acceptance

### Slow method iteration reported after 0.33.1

The exact 0.33.0→0.33.1 diff changed IPv6 TUN admission/routing and default exclusions,
not adapter timeouts. Both adapters already had up to two blocking 25-second HTTPS
probes (plus a one-second retry delay). This permits a ~51-second verification
stall but does not prove which phase stalled on the owner's device. WireGuard
with automatic/split routing uses the same managed core. No new device trace exists.

0.34.0 shares an eight-second verification deadline across retries. Requests use
cancellable callbacks, a four-second call timeout and bounded response bytes;
success still requires server verification and the expected egress IP. Initial
provisioning polling deadline is 15 seconds (was 60), native WireGuard handshake
8 seconds (was 20), network registration 4 seconds (was 10). These are phase limits,
not an eight-second total connection promise: server admission and confirmed
cleanup remain separate. Blocking control-plane calls can delay cancellation;
cleanup must not be bypassed to improve the displayed timing. Physical acceptance
and phase timings remain pending.

Audit 2026-11-25: production backend `0.54.3+g24f8e270a06ad5f19307f6a21f1b645c9b468d66`,
testing `0.56.0-dev.45632764310+gbaf564b27f56b8864d79acc5c65df48c949506eb`.
Both ready, with shared DB migration 0054 and eight enabled fleet nodes. Production
lacks `/api/web/billing/renewals/pay` and `/api/web/billing/renewals/resolve`, and
uses the old recurring payment flow rather than testing's one_time mode. Full
parity requires a separately approved backend/runtime rollout; do not deploy here.
Runtime versions, readiness and the two missing paths were rechecked on
2026-11-26 at 07:35 UTC; the result is unchanged. The testing instance also reports
`environment=production`: distinguish it by the verified deployment/runtime,
not that field or its domain alone.

Owner screenshot identifies **App scan recommended**, not a harmful-app result.
Ordinary install with Play Protect enabled and scan completion remains a manual
check. Source of installation/scan result are not yet supplied. Signing does not
guarantee removal of prompts; do not bypass scanning or submit appeals automatically.
See [Google guidance](https://developers.google.com/android/play-protect/warning-dev-guidance)
and [ANDROID_ID](https://developer.android.com/reference/android/provider/Settings.Secure#ANDROID_ID).

Pending final release checks: clean installation, session/refresh persistence,
DEMO/FREE/Premium/Platinum, device limits, countries, every supported direct/relay
method, full/include/exclude traffic, Google/Yandex, disconnect/peer removal,
network recovery/sleep, notification actions, billing portal, support, account
messages, locales/settings/FAQ/legal links and absence of debug fixtures.
No real charge or support email is authorized for testing. Phone is disconnected.

Server audit: actual freed **0 bytes**. Potential incoming-file duplicates:
production 898,404,352 allocated bytes, testing 463,372,288 bytes, matched by SHA256
against preserved archives, excluding active builds. Exact lists remain local
audit evidence. Cleanup requires separate permission and revalidation; preserve
provenance, rollback, snapshots, business data and keys. Installed code/data/cache
sizes are not measured; ZIP entry sizes are not installed size. The storage audit
precedes the new testing publication; re-inventory before any cleanup.

Repository is public: final signed candidate must be delivered locally or encrypted,
never as an ordinary public Actions release artifact. Manual acceptance remains
pending; do not reuse X checks or debug fixtures as signed release acceptance.

## Merged source and verified testing publication

PR [137](https://github.com/romankenig/PrettyLisaVPN/pull/137) merged to develop.
Product implementation: `4b96ecdd8d9fc5c3e25c89c4a1e4c9bee1a23c1e`;
premerge documentation HEAD: `142fe56f1e89856091e85e434ebc6e26a3b2fa20`.
PR build used temporary merge `64b7534ab4585a6e61fd45859c7d9e12f177d52a`.
Final merge/build SHA: `d8e082ed6d4db480c683730cb31f29c7c5ea2b51`.
The premerge HEAD, temporary merge and final merge have identical source trees.

All expected runs, jobs, check-runs, suites and statuses were inspected with
pagination. Workflows:

| Event / workflow | Run / attempt | Result |
| --- | --- | --- |
| pull_request / Android debug | [45771838024/1](https://github.com/romankenig/PrettyLisaVPN/actions/runs/45771838024) | success |
| workflow_dispatch / Android debug | [45771913933/1](https://github.com/romankenig/PrettyLisaVPN/actions/runs/45771913933) | success |
| develop push / Android debug, including reusable client publisher | [45775311224/1](https://github.com/romankenig/PrettyLisaVPN/actions/runs/45775311224) | success |

The final develop audit found one run, seven jobs/checks and one successful suite;
no commit statuses. Live WireGuard/managed jobs are intentionally skipped because
the optional live flags were not requested. Premerge publication jobs were skipped
on the feature branch. No pending or failed final runs remain. Earlier cancelled
runs are superseded commits, not evidence for this build.

Build validation: 196 JVM tests passed, none skipped; debug/release lint has only
informational hints; localization, fixture isolation, four-ABI packaging, native
licenses and fail-closed signing checks passed. Debug native/UI tests passed on
APIs 26, 35 and 36. These are not real signed-release VPN checks.

Testing [stable APK](https://api.prettylisavpn.com/dashboard/downloads/testing/android.apk):
0.34.0/code 74, `com.prettylisavpn.android.dev`, arm64-v8a, 28,458,712 bytes;
SHA256 `b9a9e878c4133dd34398524dd5d712102ef5a6c0c2e6aa3e308165675f311d49`.
Matching source archive SHA256
`6ee8c7ec28aaed4aa0b049212305e3b640018597ddc4ed8e36710396c747ed14`.
Authenticated downloads, actual bytes/hashes, source marker and relevant source
files were checked after publication. Anonymous dashboard/download requests return
401; authorized dashboard returns 200. Production and other testing client catalog
entries are unchanged. The downloaded test APK's v2 signature was verified against
the existing debug certificate, so this channel retains its package/signing identity.

## Private signed candidate and size comparison

The same final merge build produced the private baseline/optimized inputs. Encrypted
artifact ID `15096442215`, run/attempt `45775311224/1`, expires
`2026-12-10T07:36:46Z`; downloaded ZIP SHA256
`5403cc390f3601ef421f66ebaa46ccb4eb190e5976e96f2cac11a34f1d612a26` was verified.
Decryption, source/run/attempt/version/input-hash checks and permanent-key signing
were performed locally. Local signed copies do not have the CI artifact expiry.
No plaintext production APK or private key was uploaded.

All eight signed APKs pass apksigner v2/v3 verification and zipalign; package
`com.prettylisavpn.android`, 0.34.0/code74, debuggable=false, minSdk26/targetSdk36,
four standalone ABIs, production origins, source SHA, product locales and both VPN
libraries were checked. Test origins and FixtureSource are absent. Every original
APK entry is byte-identical after signing. Matching source archive hash is the same
as the verified testing source archive above. R8 mapping retains the inspected Gson
models and Mobile JNI binding. These are **static** checks; optimized-release JNI,
reflection, serialization, VPN and physical acceptance remain pending.

Owner delivery is a local `PrettyLisaVPN-0.34.0-private` folder containing optimized
and baseline APKs, per-APK verification, signed identity, size report, R8 mapping,
matching sources, Russian instructions and the exact review-only cleanup list.
Use `optimized/arm64-v8a.apk` for the owner's Samsung; other optimized files are
for their corresponding device ABI. Baseline is for comparison only.

| Optimized ABI | Bytes | APK SHA256 |
| --- | ---: | --- |
| arm64-v8a | 17,553,943 | `f92784e390abb674b8003885bd418b76e9bec64279f492ddcc09655449b1e102` |
| armeabi-v7a | 18,188,829 | `ad4dc6833e30b1c68e60ab6e34063dbe1131e23ce5772a3bc829857a86f633a1` |
| x86 | 19,253,765 | `e5f315b2bacdb0347788a2acd2b508ce940206b48728ae65c60ed714ac313f67` |
| x86_64 | 18,688,526 | `95e9ebd2879e3dbb1e8f5569c6bf8d9d9e547a7d4104ba295bd5ac7c588ce61e` |

Same release/source/ABI/signature comparison; only R8/resource shrinking changes:

| Object | Before MiB | After MiB | Saved MiB | Saved % | Validation |
| --- | ---: | ---: | ---: | ---: | --- |
| Release arm64-v8a APK | 22.911 | 16.741 | 6.171 | 26.93 | Final signed static checks above; runtime pending |
| Release armeabi-v7a APK | 23.513 | 17.346 | 6.167 | 26.23 | Same |
| Release x86 APK | 24.528 | 18.362 | 6.167 | 25.14 | Same |
| Release x86_64 APK | 23.993 | 17.823 | 6.171 | 25.72 | Same |
| Installed code/data/cache | Not measured | Not measured | Unknown | Unknown | Phone disconnected; no substitution with ZIP size |
| Server files actually freed | Existing files preserved | Existing files preserved | 0 | 0 | No cleanup |

X debug arm64 is separately 27.138 MiB (28,456,768 bytes). Its difference from Y
release is **not** counted as R8 savings. Within the arm64 release comparison,
compressed DEX drops from 7,558,209 to 1,435,801 bytes and resources from 938,106
to 602,953 bytes; compressed native libraries stay 13,128,263 bytes. No architecture,
VPN library, language or user data was removed to achieve these savings. Server
potential cleanup remains the separate 1.268 GiB audited estimate, not space freed
by a smaller new APK.

## Feature matrix and remaining acceptance

Contract presence and configured provider credentials establish dependencies only.
Every final-release device scenario below is **pending**, unless explicitly stated.
No OTP/support email, real charge or live VPN session was initiated by this audit.

| Feature retained from X | Dependency / production evidence | Final release check |
| --- | --- | --- |
| Email OTP | request/verify APIs; SMTP configured | Login, resend, expiry |
| Session restoration | refresh API, KeystoreVault, rotation journal | Restart/process death, refresh without losing credentials |
| DEMO | demo API enabled; signing-scoped device ID changes | Blocked on identity migration; 900 seconds/device/UTC day and reinstall preservation |
| FREE | shared entitlement data and free nodes | 3600 seconds/account/day, UTC cutoff, refund after confirmed cleanup |
| Premium/Platinum | entitlement/session admission APIs | Equal capabilities, paid deadline, country choice |
| Devices | list/activate/revoke APIs | Five-device limit, revocation and peer cleanup |
| Countries/AUTO | Eight enabled nodes: three free, four premium, one intermediate | Plan-correct selection and actual reachability |
| Protocols | Eleven methods with direct/relay variants; managed and WireGuard buckets READY | Each of 22 methods; bucket readiness does not prove protocol success |
| Traffic modes | full/include/exclude and service catalog | Six-service matrix, selected+auto, unchanged user lists |
| Default exclusions | Local first-use defaults | Ten requested services; preserve explicit empty/user selections |
| Connect/disconnect | VpnService, admission/provisioning, probe, cleanup | Data transfer, method timing, verified egress, confirmed peer deletion |
| Recovery/sleep | transport callbacks, heartbeat, recovery state | Wi-Fi loss/restore, background and sleep |
| Notifications | POST_NOTIFICATIONS and VPN foreground services | Grant/deny notification permission, disconnect action |
| Subscriptions/external payment flow | Different portal contract; missing renewal APIs | Blocked on backend parity; no real charges |
| Support | request/status API and separate SMTP | Form/status; sending requires separate instruction |
| Account messages | schema v1/v2 and ACK | Display/read state, revision and safe links |
| Settings | Persisted preferences | Restart, method order, automatic routing and selections |
| Localizations | Six product catalogs; static checks pass | en/ru/zh/es/de/fr UI after shrinking |
| FAQ/legal/external links | Bundled FAQ and production HTTPS origins | Open/return, no test origin or token disclosure |
| Diagnostics | Bounded structured local journal | Useful stage/duration events; no browsing destinations or secrets |

## Minimum production follow-up, not executed

1. Agree the backend release SHA/version and production rollout separately. Compare
   its one-time checkout, renewal APIs and shared-control-plane behavior with testing;
   run contract/integration tests and prove old/new worker compatibility on the shared
   schema 0054. Prepare deployment/rollback with the existing production process.
   Do not copy testing accounts/tokens or repeat an already-applied migration.
2. Design a server-authorized alias from the old DEMO principal to the new signing
   identity. Binding must prove control of the old principal, preserve used daily
   quota and survive reinstall; reject replay, parallel claims and arbitrary principal
   reassignment. An old-client handoff may be needed and needs its own agreed version.
   Public debug signing identity alone is not proof of legitimate ownership. No
   protocol/schema change or quota reset is implemented by this Android release.
3. Owner installs the private arm64 candidate normally with Play Protect enabled,
   completes scanning and records the result. Then test login/session, VPN modes,
   transfer, disconnect, Wi-Fi recovery/sleep and the matrix above. Keep the old .dev
   installation and account; this is a separate install, not an in-place migration.
4. Preserve the permanent release key in an encrypted off-device backup with a
   separately recoverable password. The current DPAPI password cannot be recovered
   merely by copying it to another computer. Do not send passwords through chat.
5. Revalidate exact incoming duplicate-file hashes, active catalog and unique
   allocated blocks before separately authorized cleanup. Preserve the corresponding
   release archives, provenance, rollback files and all business data. Expected
   maximum from the audited list is 1,361,776,640 bytes (1.268 GiB); actual freed is 0.

For developer verification outside Google Play, the owner can use the
[Android Developer Console guide](https://developer.android.com/developer-verification/guides/android-developer-console):
verify the developer identity, register `com.prettylisavpn.android` with the public
certificate fingerprint above, and complete any signed ownership challenge the
Console supplies. No Console action, registration, appeal or publication was
performed. This is separate from Play Protect scanning and does not guarantee that
the unknown-app scan prompt disappears. The supplied screenshot is not evidence
of harmful classification; if the scan produces a block, retain the exact APK hash,
certificate, version, warning and installation context before choosing an appeal.
