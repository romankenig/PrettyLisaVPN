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
sizes and final Y size are not measured; ZIP entry sizes are not installed size.

Repository is public: final signed candidate must be delivered locally or encrypted,
never as an ordinary public Actions release artifact. No candidate has been built
or accepted yet. Record final product/build SHA, complete CI results and measured
before/after sizes here once available; do not reuse X checks as Y acceptance.
