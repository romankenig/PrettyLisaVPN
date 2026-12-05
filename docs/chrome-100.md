# Chrome 1.0.0 production release

Owner approved test Chrome 0.14.0 → 0.14.1 and production Chrome 1.0.0.
The client-only fix hides Home location blocks and cancels/skips metadata lookups
unless CONNECTED with a proven IP. Separate billing country initialization is
unchanged. No backend source/schema change is required for this fix.

Installed Chromium fixture covers FAILED and transitions from connected to
DISCONNECTED, FAILED, CONNECTING and VERIFYING, asserting absent location blocks
and no new location requests; connected include/exclude locations still work.
Existing unit/lint/type/build and native CI gates remain mandatory.

Production backend compatibility floor is 1.4.0 (existing native transport API).
Do not infer live backend version from the stale main manifest. Do not deploy
unrelated clients, websites or the legacy backend as part of this Chrome release.
Production HA downloads require explicit verified artifact installation on the
edge, as described in infra/ha/README.md. Preserve build SHA/run/attempt and the
matching native source archive. Final test/production CI, release identities,
catalog hashes and actual publication evidence belong to the release PR.

Kaspersky is unchanged. The owner confirmed real site access after connection
on the previous test client; no new live VPN acceptance is claimed by fixture CI.
