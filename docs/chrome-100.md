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

## Scoped production promotion

Chrome package, manifest and native version move from 0.14.1 to 1.0.0; the
previous native versions remain accepted. Backend source version is unchanged
at 1.4.1; the live production 1.4.0 transport contract is sufficient. No backend
image, migration, environment or service is deployed in this release.

Promote the accepted develop commit to main as required by test-environment.md.
Before the fast-forward, pin PRODUCTION_SKIP_CLIENTS_SHA and
PRODUCTION_SKIP_WEBSITE_SHA to that exact commit. The latter skips only the
website deploy job on main, including reruns; all build/test jobs and testing
publication remain enabled. Keep PRODUCTION_DEPLOY_ENABLED=false: the legacy
backend target is retired. Record the source promotion separately from runtime
deployment. Publish only the verified main Chrome artifact through the shared
publisher on the HA edge, retaining the previous catalog pointer for rollback.
The existing other-client catalog entries must be byte-for-byte unchanged.

## Subsequent backend performance deployment

After the Chrome release, the owner separately approved production backend 1.4.1
on both HA servers. See [the deployment handoff](backend-141-production.md).
Chrome remains 1.0.0 with the same published artifact. Backend 1.4.0 was
API-compatible; 1.4.1 supplies the previously tested reduction in authentication,
admission and proof API overhead.
