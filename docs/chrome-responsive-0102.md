# Chrome 0.10.2 responsiveness and packaging

Тестовый контур. Owner approved Chrome **0.10.1 → 0.10.2**. Backend **1.4.0
unchanged**, other clients unchanged. No schema or backend application changes. Base product
SHA `7d730437810aabee7e0beab1327f968d5c439f79`. Shared publisher code accepts the
new compressed Chrome payload on either branch, while this publication targets
only develop/testing. Existing plain-executable artifacts remain valid. The existing
shared-publisher workflow also rebuilds affected client packages and automatically
redeploys the unchanged-version test backend; it does not deploy production.

Automatic method selection is a switch in Advanced settings, with no Home account
link. Turning it off pins one method; selecting another checkbox replaces that
method. Turning it on enables selection of several methods for automatic fallback.
The attempt status is localized in all six languages, including the failed prior
method and current candidate. Existing country/entitlement selection is unchanged.

Disconnect cancels in-flight API/probe requests, restores Chrome's previous proxy
policy and closes the Native Messaging port locally. The UI reports the local
disconnected state without waiting for the remote lease. Logout additionally drops
active auth/account/OTP UI without confirmation. A separate, restricted local
cleanup journal retains the retired auth and lease ID/pending idempotency record
until remote lease deletion and auth logout are confirmed; it never restores login
or stores native private keys/proxy configurations. Alarms retry after outages and
browser restarts. Rotated cleanup credentials are persisted. New connection requests
must still await confirmed cleanup; server quota is not refunded optimistically.
No Kaspersky/system routes are modified. Real local Chrome policy failures can
still be reported; remote cleanup failures do not reappear as logout dialogs.

The baseline extension ZIP is 12,435,382 bytes and its extracted files total
32,813,372 bytes. The native executable accounts for 32,117,760 bytes; the rest
is under 0.7 MB. The same complete native executable is now distributed as gzip
and expanded only into LocalAppData by the installer, with SHA256 and length
verification. Installed bridge size is unchanged; this removes the second
uncompressed executable from the extension folder. ZIP downloads were already
compressed, so their reduction is smaller. All protocols and corresponding source
delivery remain present; the publisher validates the decompressed identity with a
64 MiB bound. No executable packer or remote runtime dependency was introduced.

Validation includes offline logout, durable cleanup separated from active auth,
API cancellation, checkbox/switch behavior and existing lifecycle tests. Installed
browser review holds server responses while asserting local disconnect and logout
within two seconds, with no logout dialog; it also captures attempt labels. Native
Windows CI exercises installation of the compressed bridge. Archive tests check
both old and compressed payload identity and reject a modified compressed binary.
These fixtures do not claim universal live transport reachability. Final product
HEAD, all CI runs/jobs, build SHA/run/attempt, measured published archive sizes and
live acceptance are recorded in the PR after publication, not inferred from the
baseline artifact. No backend follow-up is required for these client behaviors.

CI follow-up (both branches, application versions unchanged): Windows runner
TypeScript resolved pnpm store hardlinks as extensionless content-addressed paths
(TS6231 for vite/client and vitest/globals). Windows build/UI-review installs now
use pnpm's explicit copy import mode; dependency versions and type checks remain
unchanged. Failed initial runs remain in Actions history; final HEAD is checked
again across all events.

Live acceptance follow-up found that cancelling `/version` was swallowed and a
background tick could start a fresh account request after cancellation. Refresh
now propagates cancellation, obsolete queued operations are discarded, and a
cancelled tick does not launch another refresh. Local test-API acceptance measured
about 0.5 seconds for disconnect and 19 ms for logout, followed by confirmed remote
cleanup. These local measurements are not a substitute for final published-build
acceptance; the native component in that local check came from PR CI unchanged.

Shared CI follow-up (test/production workflow, Apple versions unchanged): two
independent runs failed only the second cold iPhone Simulator's Safari foreground
wait, while the accepted link enabled message dismissal. The UI test now prepares
Safari before launching the app and allows 45 seconds for the foreground handoff.
It still taps the real message link and requires Safari foreground plus successful
return/close; no application code or assertion is removed. Final CI must validate
this on both Simulator sizes before merge.
