# Android / backend 1.0.0 production preparation

Тестовый контур и Продакшен. Owner approved Android **0.34.0/code74 → 1.0.0/code75**
and backend **0.56.0 → 1.0.0** on 2026-11-26. Engine remains **0.9.2**; website and
all other clients unchanged. This is the owner-selected first 1.0 release, not a
claim that physical acceptance or production activation has happened.

Base product/build: `d8e082ed6d4db480c683730cb31f29c7c5ea2b51` (PR #137).
The branch also retains the 0.34.0 acceptance report from docs commit
`ec7efdecbd9774f871bb69fea889ab938797cd8a` / PR #138. Prior evidence is in
[the 0.34.0 handoff](android-production-candidate.md), not evidence for this APK.

## DEMO signing transition

The new release keeps the permanent private certificate already used for the
private 0.34.0 candidate, SHA256
`7d75136bb5ed069dbaa46b5f6f8c899d0063faa22f73b7420c1aaabd47d57679`.
Package `com.prettylisavpn.android` upgrades that private candidate; it is a separate
installation from legacy `com.prettylisavpn.android.dev` signed with the public
debug key. Never reuse the public key as the production signing identity.

The 1.0.0 `.dev` transition build retains its old package/key and current account,
settings and service selections. Its debug-only local provider accepts only the
exact release package and permanent release certificate, verified against Binder
caller UID. After that check it clears Binder caller identity to read its own
ANDROID_ID scope. It returns only the existing domain-separated hash in memory;
no credentials/account data are read or exported. Other provider operations are
denied. Release contains no exported legacy provider.

On an explicit DEMO login, release checks for the old installation. If found without
the bridge it requests its update and fails closed. With the bridge it obtains its
own new DEMO credentials from the configured production API using the previous
hash, calls authenticated `POST /auth/demo/migrate-identity` with the new hash, and
only then saves its session. It never falls back to a fresh principal after conflict
or network failure. Email login and the old app's registered session are unchanged.

Migration **0055_demo_identity_aliases** adds a unique, immutable alias to the
existing canonical DEMO record. Admission resolves aliases even when new migrations
are disabled; an authenticated retry of an existing binding also remains available
while the old installation is still present. The existing user, installation/device and quota rows are reused;
lease reservations remain until confirmed removal. Migration requires a live,
non-revoked Android DEMO session; registered and other-platform sessions are denied.
Same-target retries are idempotent, a second different alias or an already-owned
target conflicts, and per-target advisory/user locks serialize competing admissions.
No old/new quota is erased or combined without evidence.

**Limitations:** this preserves the existing hash-based DEMO trust model, not hardware
attestation. If the old `.dev` was removed before migration, reinstall its transition
build with the same old signer before starting release DEMO. There is no legitimate
way for the new signer alone to recover an unknown old scoped Android ID. A target
that already received its own DEMO principal (for example during private 0.34.0
testing) is rejected instead of silently resetting/merging usage; resolution needs
separate reviewed accounting, not an automatic reset. Factory reset/new OS profile
remain the existing documented identity boundary.

## Shared backend rollout and rollback

Read-only preflight on 2026-11-26 at 10:39 UTC found production backend
`0.54.3+g24f8e270a06ad5f19307f6a21f1b645c9b468d66` and website **0.7.2**
(run `44555520350/1`); testing has backend **0.56.0** and website **0.9.0**
from `baf564b27f56b8864d79acc5c65df48c949506eb` (website run `45632764221/1`).
Both APIs are ready. Production lacks the two renewal endpoints and has the old
portal contract. The external account page is also a rollout dependency:
one-time renewals first shipped in website 0.8.0; cancellation controls in 0.9.0.
Updating backend alone cannot establish parity with the new external billing UI.
The website source/version remains unchanged in this task. Its publication is
excluded by the original attachment and needs a separate owner instruction;
do not silently include website/client publication in a broad main promotion.

1. Build/test the exact approved source; retain runtime identity, CI run/attempt and
   prior images/configuration. Backend 1.0.0 includes the already implemented 0.56.0
   one-time subscription/renewal flow; there is no second payment implementation.
2. Keep `DEMO_IDENTITY_MIGRATION_ENABLED=false` on both hosts. Apply additive 0055
   and update both shared-data API hosts/workers to alias-aware backend 1.0.0.
   Preserve existing PostgreSQL/Valkey, DEMO HMAC secret, account/fleet/provider data
   and pending operation identities. Do not transfer a test database or tokens.
3. Coordinate the separately approved matching production account-page publication.
   Verify both actual `/version`, readiness, renewal API contracts, portal behavior
   and `PLATEGA_CHECKOUT_MODE=one_time`. Real charges and support/OTP emails are not
   part of the automated acceptance. Check old pending payment/worker compatibility
   before switching; retain their provider adapters and immutable terms.
4. Only after both hosts are confirmed alias-aware may the existing root-only DEMO
   overlay enable migration admission. Publish/install the transition `.dev` before
   release DEMO acceptance. Do not activate aliases while an old backend can admit
   the new identity as an unrelated principal.
5. Verify production standby mirroring of the runtime/configuration/artifacts after
   any actual production change, following [standby rules](production-standby.md).
   Mirroring is not proof of automatic failover.

**Rollback:** before aliases exist, the additive table can be removed; afterward
downgrade refuses to erase it. Disabling migration stops new bindings but preserves
existing alias resolution. Every rollback API must remain alias-aware; rollback
to pre-1.0.0 code after activation would reset some guest budgets and is prohibited.

## Verification and delivery status

New tests cover endpoint authentication/errors, immutable binding/retry, concurrent
claims, reinstall, disabled admission, original quota reservations and independent
FREE budget. Android tests cover exact caller identity, ordering of migration before
credential persistence and no fresh-budget fallback. A separate emulator harness
exercises actual optimized release Gson models and managed JNI creation/stop plus
WireGuard library loading. It re-signs copies with an ephemeral CI identity; the
original encrypted release inputs and permanent signing identity remain separate.
This proves release payload behavior, not the final signer's IPC acceptance or a
real VPN connection. No plaintext release APK is uploaded by this harness.

Local Windows backend tests need Linux CI for deployment shell/POSIX permission
checks; do not weaken them to make Windows pass. All expected workflows and every
final HEAD check must complete before delivering a signed candidate. Exact hashes,
build identities, runtime deployment and final device/Play Protect results are
pending and will be recorded in the task PR / delivery report.

The previous phone remains disconnected. Manual final-signature bridge/DEMO,
OTP/session, real VPN/method timing, Google/Yandex, sleep/network recovery and normal
Play Protect installation are still required. The 1.0.0 version does not certify
these checks. Server cleanup is separate; this task has freed no server storage.
