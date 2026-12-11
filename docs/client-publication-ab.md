# Client publication to the serving A/B pair

Scope: **Тестовый контур и Продакшен**. All component versions are **unchanged**;
this is CI/infrastructure, with no API/schema/application change.

## Incident and accepted builds

On 2026-12-11, production DNS selected B (`62.83.149.83`), while the old
publisher wrote to `95.140.152.42` and signed Android delivery wrote to C
(`130.0.234.51`). A/B served copied snapshots from before Android 1.1.0.
A catalog on C was not evidence of public publication.

The serving store on both A (`72.56.83.148`) and B is
`/opt/prettylisavpn-ha/public-entry/assets/dashboard/downloads`. Both Caddy
mounts expose its parent, so an atomic `current` symlink replacement is visible
without restarting Caddy. The earlier manual synchronization converted the
copied `current` directory into a symlink and retained its old snapshot.

Accepted production Android: 1.1.0/code80, source
`159539d3ea221430e0810c6a0cde569f82933081`, build `48609409873/1`, signed APK
`24ec47a9df537eae2b2dd892c73d52e30bd75392dcb8b4c31163ecbbdf56ffaf`.
Testing baseline: 1.0.4/code79, source
`0658b550212a1be27160a0c27a2abf15435ece01`, build `47624844071/1`.
The owner's later request to bring testing to 1.1.0 is a separate source/build
parity step; a main Debug artifact targeting production must not be substituted.

## Protocol and concurrency

`infra/ha/client_publication.py export` reuses the existing platform validator,
including original SHA/run/attempt, expected API, archive kind and matching
managed/Apple sources. One bundle retains the same publication timestamp on both
nodes. Production artifacts go directly to the serving pair, not the legacy host.

The dedicated SSH key permits only `client-publication prepare <digest>` and
`client-publication activate <digest>` through the installed forced command.
It cannot use shell/SFTP/PTY/port forwarding or upload executable helper code.
The receiver rejects unexpected/duplicate/path-traversal/symlink ZIP members,
wrong digests, missing companions and wrong environment. CI checks the installed
helper's own digest, so code drift fails rather than silently using stale logic.

Both nodes stage and preflight before either activates. Each activation takes
its local `publish.lock`, preserves unrelated current clients (including legacy
copied files), builds an immutable snapshot and atomically replaces `current`.
Older runs and conflicting same-run content fail. Retry is idempotent and repairs
a partial pair; files and original build coordinates are not rebuilt/relabelled.
Workflow concurrency serializes each platform within its branch; node-local locks
preserve concurrent publications of other platforms.

There is **no distributed atomic switch**. If A activates and B becomes unavailable,
CI fails and retains both snapshots. Restore B and rerun the same accepted bundle;
never declare success or replace it with an older run. Operators may deliberately
restore the retained pointer on A while repairing B. Do not remove old snapshots
as part of publication. Automated DNS failover policy is unchanged.

Success requires forced-IP HTTPS with normal TLS/SNI validation on **both** A/B:
the catalog entry, every published binary/companion digest, anonymous dashboard
401 and public Android/Windows download hashes. The test publisher keeps its
isolated backend/store; its final CI step checks both public testing aliases.
A proxy/copy/catalog discrepancy fails the publisher job.

## Installation and activation

1. Review and deploy the exact helper to both nodes with
   `infra/ha/client-publication.yml`, `client_publication_approved=true` and a
   dedicated `client_publication_public_key`. Inventory must contain exactly A/B.
   The playbook requires an existing atomic `current` pointer and changes neither
   DNS, Caddy routes, backend containers nor databases.
2. In GitHub **production** environment configure `CLIENT_PAIR_SSH_PRIVATE_KEY`
   and `CLIENT_PAIR_KNOWN_HOSTS`, pinning independently verified A/B host keys.
   Keep the private key outside Git, artifacts and logs. In **production** and
   **testing**, set `CLIENT_DOWNLOAD_LOGIN` to the existing public dashboard
   login JSON (`username`/`password`) for read-only HTTP verification. No credentials
   are placed in client packages. Missing configuration fails closed.
3. Land the reusable workflow on both main/develop through separately approved
   PR merges. Until that happens, installing the helper alone does not change CI.
   Existing production macOS and per-SHA publication exclusions remain effective.
4. Replay an already accepted immutable bundle to verify credentials, TLS, both
   receipts and stable links without inventing a newer application release.

Future helper changes require deployment to A/B before using that source in the
workflow; the hash check intentionally refuses mixed helper versions.

## Signed Android production

The existing Android build uploads a Debug APK; main alone is not permission to
replace the production signing identity. The shared workflow excludes that
production Debug publication. Testing Debug publication continues normally.
Signing remains the existing owner-controlled release operation, not a new CI key.

After the original main build finishes successfully and the final APK is signed,
use the same pair publisher as the last step of that release operation:

```bash
# Input contains app-release.apk, release-identity.json, managed-source.tar.gz.
# APKSIGNER/AAPT2 may point to the installed Android SDK tools.
python infra/ha/client_publication.py export-signed \
  --directory SIGNED_RELEASE --output PUBLICATION_BUNDLE \
  --sha ORIGINAL_SHA --run ORIGINAL_RUN --attempt ORIGINAL_ATTEMPT
python infra/ha/client_publication.py pair --directory PUBLICATION_BUNDLE \
  --key PRIVATE_KEY_PATH --known-hosts PINNED_HOSTS_PATH
```

Export checks the original successful **main push run/attempt** using `gh`, final
APK hash/size, `apksigner` verification against the permanent production signer,
actual package/version/code/debuggable/ARM64 manifest and corresponding sources.
Private signing keys never go to the publication nodes. An absent/failed/PR build
or Debug signer cannot enter this path. This automates distribution after signing;
it does not claim fully automated Android signing.

## Validation and handoff

Tests cover failed preparation (no activation), failed second activation (no
success receipt), retries, older/conflicting builds, corrupt payloads/sources,
archive escape attempts, production/test separation, Debug rejection, signed
provenance/certificate/manifest rejection, preservation of unrelated assets and
HTTP mismatches. Linux tests exercise actual locks and symlink switches in
isolated temporary directories. Physical VPN behavior is outside this change.

Final PR records the checked source HEAD, all Actions runs/jobs and actual helper
installation/replay evidence. Source implementation, helper deployment and active
workflow merges must be reported separately. No backend follow-up or client bump.


## Live preparation — 2026-12-11

The restricted helper and a dedicated forced-command SSH identity were installed
on both A/B; required production/testing GitHub environment secrets were configured.
The already accepted Android 1.1.0 bundle was staged and activated idempotently on
both entries. Arbitrary shell invocation with that key was rejected. Actual HTTPS
catalog/APK/source/public-link/auth checks passed on both IPs from the Linux edge.
The workstation HTTPS replay failed certificate validation while its SSH stages
succeeded; no TLS bypass was added. Independent Linux TLS verification passed.
These are helper/replay checks, not proof that an unmerged CI change is active.
The workflow change still requires approved merges into main and develop.
