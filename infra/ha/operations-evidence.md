# Production HA operations evidence

## Reachable independent ingress — 2026-11-30

See [new topology, deployment and acceptance](public-front.md). API/apex DNS now
points to 5.129.211.150, with two protected paths to the edge. This supersedes
the temporary 95.140.152.42 entry described in the historical incident below.

## Android access and VPN verification recovery — 2026-11-29

Продакшен; infrastructure/DNS correction, all application versions unchanged.
The owner reported Android 1.0.4 failing before the OTP email, and the same phone
could not open the public `/version` URL in its browser. The public address had
changed to 130.0.234.51 during cutover. Server-side readiness, OTP issue/verify,
verified TLS SMTP authentication and read-only/demo-identity route probes passed;
the phone's OTP requests were not observed on the active origin. This isolates
the reported failure to reachability before application authorization, but does
not establish the specific carrier, DNS or network-filtering cause.

At 11:45:12 UTC (14:45:12 Moscow), the DNS provider accepted changing API/apex A
records back to **95.140.152.42**, TTL 600. That host already forwards HTTPS to
130.0.234.51; direct probes of both addresses returned the accepted OTP response
for a reserved demo identity without sending mail. Authoritative propagation
and actual Android acceptance must be recorded in the incident PR, separately
from these server-side probes.

The route is now intended to be client -> 95.140.152.42 -> 130.0.234.51 -> active
HA origin. Netcup remains the active API/data host, Timeweb remains a synchronized
standby, and managed storage is not reactivated. Both ingress hosts are required:
**do not power off 95.140.152.42 as a backend-failover test**. Its application
retirement marker, stopped legacy writers and disabled automatic deployment stay
in place. This restores the prior public network entry as a temporary mitigation;
it does not prove ingress redundancy or mobile reachability of 130.0.234.51.
Authoritative DNS and Cloudflare resolver subsequently returned 95.140.152.42.
The owner first confirmed authorization on mobile data while Wi-Fi still failed
during the DNS cache window. After the proxy correction below, the owner confirmed
VPN connected and websites opened on **both Wi-Fi and mobile data**.

A second migration regression affected VPN verification: the HA environment had
changed Uvicorn's forwarded-IP trust to only 127.0.0.1. Across the new Caddy chain,
that identifies 10.77.29.3 as the client instead of the VPN node's public egress.
Android compares the authenticated session probe against the expected VPN egress
and rejects that mismatch. The deployed setting on both HA hosts now explicitly
trusts only 127.0.0.1, 10.77.29.3 and the compatibility proxy 95.140.152.42. The
active backend was recreated with the same accepted image; the standby config
was updated without activating its application. Public Caddy still strips
untrusted forwarding headers, and the backend remains bound to loopback.
Regression tests exercise direct/compatibility chains and forged headers from an
untrusted peer or intermediate. All nine fleet SSH/inspect checks also passed
from the actual Netcup fleet-worker container. At 11:56:18 UTC an isolated control
account's real WireGuard lease reached READY on netcup-aut-001; its authenticated
public probe, executed from that VPN node through the compatibility ingress,
returned `verified: true` and the expected public IP 89.58.16.22. The owner also
confirmed Android VPN connected and websites opened. Peer removal was confirmed,
then the closed control lease/account and temporary credentials were removed at
11:57:28 UTC. Final CI identities belong to the incident PR.

Any future public ingress cutover requires acceptance from the affected Android
network, including the actual OTP request, before declaring client access healthy.

## Production cutover and whole-host test — 2026-11-29

Продакшен и Тестовый контур. Working-data migration and public cutover are executed.
After the final outage test **Netcup 62.83.149.83 is the active writer/API host**;
Timeweb 72.56.83.148 is its synchronous replica, with inactive application workers.
At initial cutover, edge 130.0.234.51 served the unchanged API/website domains.
The later ingress mitigation above supersedes that DNS state. The retired
95.140.152.42 forwards public traffic to the edge; its old writers remain
stopped with restart disabled and the managed PostgreSQL application role read-only.

The test VPS 5.129.211.150 became reachable again. Both data-host SMTP tunnels
verified the original TLS hostname; the earlier mail queue drained. Its accepted
test application now uses independent HA data tunnels and GitHub testing secrets
were updated. Legacy production automatic deployment remains disabled; testing
automatic deployment was restored. A retirement marker rejects both deploy and
rollback before any Docker operation. Future backend changes still require the
owner's five-option target selection.
The retirement guard covers both secrets and immutable release directories,
including a current-directory symlink; tests exercise deploy and rollback paths.

- Fresh synthetic application/refresh checks passed at 09:51 UTC. Encrypted
  rehearsal backup `20261129T095150Z-836ef6fc` restored on Netcup, including TTL.
  Accepted production settings, fleet credentials, website, downloads and TLS
  assets were refreshed and staged configurations validated.
- Source API/fleet/analytics on both legacy hosts stopped. At 10:04:05 UTC the
  source PostgreSQL role was read-only, other same-role sessions terminated, and
  old container data ports fenced. Managed Valkey denies CLIENT PAUSE/CLIENT LIST;
  its freeze used the stopped known writers and their network fences. No source
  cache data was deleted. Source/destination Valkey clocks passed the bounded check.
- PostgreSQL 17 custom dump streamed directly through SSH into age encryption.
  Encrypted dump, cache payload and private fingerprints were copied and hashed
  on both providers before import. Restore was one transaction into the new
  `ha_production_app`, owned by `ha_app`, UTF8/C.UTF-8. Managed roles/ACLs and object
  comments were not imported; business schema remains 0060.
- At 10:06:49 UTC, all **52 public tables / 1,142,401 rows / two sequences** matched
  by counts, canonical per-row fingerprints and sequence state on frozen source,
  restored primary and replica. All four Valkey keys restored with absolute expiry;
  surviving values/expiry matched and replication acknowledged. Only the backed-up
  synthetic destination cache was cleared while candidate applications were disarmed.
- Exclusive PRODUCTION_DATA markers, production monitor/backup definitions, the
  accepted API/fleet/analytics image and private production origins were activated.
  Edge HTTPS API and website were ready at 10:07:29 UTC. Old Caddy had its admin
  endpoint disabled, so validated compatibility forwarding required a container
  restart rather than reload. Public routing/DNS changed at 10:08:12 UTC.
  Authoritative DNS confirms apex, API and inherited www at 130.0.234.51, TTL 600.
- Shared test resumed on new storage at 10:08:56 UTC. Production backup
  `20261129T100836Z-42fd289d` was verified offsite and restored on Netcup in
  network-isolated containers at 10:08:55 UTC: 52 tables, schema 0060 and Valkey
  loaded successfully. The temporary decryption key was removed. Rehearsal backup
  history was archived separately; hourly backup/five-minute copy timers remain enabled.
- Public health/readiness/version and authenticated dashboard/snapshot returned
  200; anonymous dashboard/snapshot returned 401. Histories now explicitly contain
  production observations. The edge reports the configured auto-failover setting
  separately from readiness and replica health, rather than leaving it unknown.
- **Whole production VPS shutdown, 10:18:49–10:20:13 UTC:** provider confirmed
  Timeweb powered off after 15.188 seconds; authenticated HTTPS recovered through
  the independent edge on Netcup after **24.781 seconds from the shutdown request**.
  The original session remained valid, exact refresh retry returned the same token,
  devices/billing overview and website worked. A new control-device write committed
  while the old VPS remained off. After power-on it rejoined synchronously at zero
  observed lag, the write replicated back, and its application stayed inactive.
  No preferred failback occurred. The dedicated control account was deleted and
  the independent 180-second recovery watchdog cancelled.
- Production FAILOVER/NODE_UNAVAILABLE/RECOVERED events appeared in the dashboard
  and were accepted by SMTP for help@prettylisavpn.com; this is not inbox-delivery proof.
- At 10:43:49 UTC both authenticated download catalogs and all 22 advertised
  artifact/source/license/simulator HEAD requests returned 200, with declared
  binary lengths matching. Anonymous catalogs remain 401. The edge cannot directly
  reach the testing VPS, so testing downloads now traverse either data host's
  WireGuard-only port 18094 and verified HTTPS to the test hostname. Both relays
  passed health checks, reject POST/unrelated routes with 404 and preserve 401
  without credentials. API, website, TLS and accepted artifact identities remain
  unchanged; rendered Caddy configurations were validated before activation.

Application provenance is unchanged: backend 1.2.0 source
`9010a3886576c5d882bc0ae216a3bba35d853371`, original build run 46121056523/1,
loaded image config `sha256:c20374050abaa707d5aee033c68123210c33483ee9227b26c1eca57be429cd50`.
Dashboard 0.19.0 remains the artifact identified below. Infrastructure HEAD and all
final CI runs are recorded in PR #148 separately from these application builds.

Limits: the installed Windows 0.31.3 client opened with its retained session and
displayed backend 1.2.0, but both attempts to interact returned
`failed to activate captured window`. New OTP login and old/new VPN connections
through the native UI were not verified during the outage. The server test used
real authenticated HTTPS, not a client fixture. A legacy workstation Python TLS
trust failure aborted one preflight before shutdown; the final observer used the
edge's verified TLS trust store (server certificate valid through 2027-02-03).
The measured recovery is a single observation, not a universal SLA.

After the successful outage test, automatic execution review separately rejected
an extra immediate Netcup backup/Timeweb copy verification with `blocked by policy`,
without a reason. That command was not retried through another path. Existing
hourly/five-minute jobs remain active; until the new writer's scheduled copy exists,
the dashboard truthfully reports UNKNOWN for that writer. The pre-outage production
restore above remains valid evidence, not proof of a new post-outage backup.
The single edge, SMTP egress via the test VPS and combined-failure limitations of
non-strict synchronous replication remain explicit dependencies.

## Historical preparation — 2026-11-28 (superseded by the cutover above)

Тестовый контур: the new HA data/application hosts still contain synthetic data.
Продакшен: dashboard 0.19.0 and its read-only monitoring consumer are deployed;
production API/data/DNS remain on the previously accepted system. Backend 1.2.0
and clients are unchanged. This does not certify automatic failover or a cutover.

## Executed failure tests — 2026-11-29

After the owner reported the execution restriction lifted and explicitly requested
another attempt, the tool started the isolated tests successfully. This supersedes
the earlier active-blocker status; it does not erase the historical refusals.
Only the synthetic candidate hosts were changed. No production writer, managed
database, public DNS or production route was stopped or switched.

- Graceful Timeweb PostgreSQL container stop: automatic Netcup data/cache/API/
  worker activation in **14.391 s** from command start. Acknowledged PostgreSQL
  row survived and a new write succeeded; the old API/workers were stopped. The
  test driver queried Patroni too early during restart and initially reported
  an unavailable HTTP endpoint. Subsequent independent validation at 08:15:34 UTC
  confirmed Timeweb synchronous replica, zero lag, reverse replication of the
  new write, no preferred failback, control-row deletion and recovery-timer removal.
- Watchdog on Netcup: both Patroni processes were suspended, leaving PostgreSQL
  itself unsuspended. A separately armed timer could resume only the exact same
  PID/start-time pairs after 45 seconds if reboot failed. The independent edge
  observer saw Netcup PostgreSQL unreachable at **10.469 s** and Timeweb primary
  at **33.255 s** from observer startup; the old port was closed at that sampled
  promotion observation. Changed kernel boot identity confirmed a real candidate
  reboot. Netcup rejoined as replica; the acknowledged row and subsequent reverse
  replication passed. Cleanup completed at 08:19:24 UTC. These observations do
  not promise <=30 s recovery or exhaustive fencing under every partition.
- The first session-continuity attempt queried ingress immediately upon guard
  activation and failed an HTTP status assertion; that driver did not retain the
  response status, so its exact cause is unproven. Data promotion/rejoin passed.
  The following test measured authenticated ingress separately with bounded GET
  polling, without blind retries of mutations.
- Netcup-to-Timeweb graceful stop completed at 08:24:03 UTC: data/cache/application
  activation **15.359 s**, authenticated HTTPS `/me` and `/ready` recovery
  **18.734 s** from command start. An access token issued before the stop still
  identified the same account. Repeating the exact pre-stop refresh operation
  returned the same rotated refresh token; the Valkey control value survived.
  New writes replicated back after Netcup rejoined. Synthetic user/row cleanup
  passed; cache control values expire after at most ten minutes.
- Backup ownership followed the new leader: Netcup created encrypted synthetic
  copy `20261129T082317Z-82c1fc6f`; Timeweb verified its offsite copy at
  08:23:20 UTC. This is the reverse direction of the earlier normal-path backup.

Current candidate roles after these tests: Timeweb primary/ACTIVE, Netcup
synchronous replica/STANDBY, no simultaneous application writers. Unchanged
accepted backend 1.2.0 and dashboard 0.19.0; no new application artifact.
Production migration, further application/native-client acceptance and the
owner's final full production VPS outage test remain pending.

The owner reported a separate test VPS reboot. Read-only Timeweb API now reports
server 9643511 (`5.129.211.150`) as `on`, not blocked, standard boot; TCP 22 remains
unreachable from the workstation and both data hosts. Provider blocked-port list
does not include 22. Do not infer guest readiness from the provider's power state.
SMTP tunnels and final access to that shared-data writer still require recovery.

## Normal-path recheck and transfer preparation — 2026-11-29

At 07:44–07:55 UTC, candidate PostgreSQL/Valkey replication, replica write
rejection, expiring-key propagation and all three etcd members passed. Candidate
HTTPS /me, /devices, /billing/overview, refresh/idempotent refresh retry and website
passed; temporary synthetic accounts were removed. The initial synthetic account
used reserved `.invalid` and failed response EmailStr validation; the corrected
example.com fixture passed without an application change. Fleet inspect passed
9/9 from each data host. These are HTTP checks, not published-native-client or
outage acceptance.

Backup `20261129T074717Z-81de47fb` was restored on Netcup in network-isolated
disposable containers at 07:47:22 UTC: PostgreSQL synthetic marker/schema 0060 and
Valkey value/remaining TTL matched. The temporary decryption key was removed.
Production health/ready/version and authenticated dashboard returned 200;
anonymous dashboard access returned 401. Dashboard evidence remained rehearsal.

Both SMTP tunnels were unavailable because SSH to test VPS 5.129.211.150 timed
out. The owner explained that this VPS was rebooting. At 08:00 UTC SSH was still
unavailable; do not interpret service auto-restart or an empty alert queue as
SMTP recovery. No new email was sent during these checks.

`cache_transfer.py` was verified at 08:03:09 UTC against two disposable Valkey
8.1.3 instances on Netcup, both with network disabled and only synthetic data.
Binary keys/values, hash/list types, persistent keys, exact absolute expiration,
skipping elapsed keys and refusal to overwrite a nonempty target passed. Image:
`sha256:8c04e462c12008e3f9b974deedbd8252f2825657c58f75483643554f3686a7b1`.
At 08:03:43 UTC, the existing production Valkey accepted the required read-only
atomic capture script for a nonexistent diagnostic key and reported zero keys.
No working values were exported. A final freeze must recheck the keyspace.

Backend 1.2.0, dashboard 0.19.0 and clients remain unchanged. This infrastructure
source update adds no application build/deployment. Production migration,
fault/fencing acceptance, mail recovery and public cutover remain pending; the
owner's planned primary shutdown is not yet safe to treat as a failover test.
Final source HEAD/CI identities are recorded on PR #148 after the final push.

## Published dashboard

- Source/build SHA: `9decb72d7e06382b27471ff74459aad96c1f3f42`.
- Artifact: `fleet-dashboard-9decb72d7e06382b27471ff74459aad96c1f3f42` from
  [Fleet dashboard push run 46167228735, attempt 1](https://github.com/romankenig/PrettyLisaVPN/actions/runs/46167228735).
- Served assets: `index-CdaVHc_s.js`, `index-kjeplemS.css`.
- Existing credentials are preserved. Authenticated page and snapshot returned
  HTTP 200, unauthenticated snapshot HTTP 401; private/no-store was observed.
- The independent edge collects every ~10 seconds. A restricted SSH key allows
  the old production host to read only the fixed snapshot. The consumer timer
  publishes it every 10 seconds. The page explicitly labels `rehearsal` data.
- Deployment rollback files are in the private dashboard's
  `deploy-ha-9decb72d` directory. Caddy 2.10.2 was validated and restarted to load
  the route; no backend restart or application release change was performed.
- The production `/ready` remained ready after deployment and `/version` reports
  `1.2.0+g9010a3886576c5d882bc0ae216a3bba35d853371`, environment `production`.

## Encrypted backups and restore

`backups.yml` installs hourly backups on both data hosts. Only the current
Patroni primary creates a custom PostgreSQL dump and a Valkey RDB snapshot.
Both are streamed through authenticated age encryption; the private decryption
identity stays with the operator. Only the public recipient is installed.
Dump completion is rechecked against writer authority. A role change invalidates
the attempt; these two files are not claimed to be one cross-store transaction.

Every five minutes the other provider pulls completed ciphertext with a dedicated
read-only restricted SSH key. Both ciphertext lengths and SHA-256 hashes must
match the manifest before offsite verification is published. Retention keeps the
latest 24 hourly copies plus the latest copy on seven dates (at most 30 with a
regular hourly schedule). Creation refuses less than 2 GiB free disk. Unknown
files are not recursively removed. Failed pending attempts require operator
inspection; the free-space guard prevents filling the entire disk.

Observed restore from Timeweb backup `20261128T170250Z-c6f5b20c` on Netcup:

- Verified at `2026-11-28T17:02:55Z` (20:02:55 Moscow).
- Separate disposable containers, `--network none`, no business-data mounts.
- PostgreSQL control row restored; schema revision `0060_device_version_history`.
- Valkey control key restored; remaining TTL `86395047` ms, preserving expiration.
- Temporary remote decryption identity removed after the check. Restore evidence
  is private at `/opt/prettylisavpn-ha/backups/restore-evidence.json` on Netcup.
- This validates synthetic recovery, not a future real-data migration or RPO.

The dashboard reports backup OK only for a recent verified copy on the other
provider. An expired/missing observation is unknown; a recent creation failure
or a verified copy older than two hours is failed. Restore validity is separate.

## Durable events and mail

The edge stores technical incident state and an SMTP outbox in SQLite. Three
consecutive observations confirm node-state changes; a new authoritative writer
produces a failover event. Initial observation of a writer is not a failover.
Backup transitions produce backup events. Repeated snapshots and process restarts
do not create duplicate events. The dashboard receives the latest 100 events.
The transport retries the same Message-ID after failure; SMTP acknowledgement
followed by a local crash can still cause a duplicate notice.

Direct SMTP connections from the new data hosts and edge timed out. Existing
test host `5.129.211.150` can reach `smtp.timeweb.ru:465`. `mail-egress.yml` adds
an unprivileged `ha-mail` identity there, permitting only local forwarding to
that exact destination, no shell, password, agent, PTY or reverse forwarding.
Each data host has its own key and a pinned host identity. SSH tunnels listen
only on loopback and the private WireGuard IP at port 1465. The edge tries these
two private entrances; end-to-end SMTP TLS still verifies `smtp.timeweb.ru`.
No mail credentials are exposed to the forwarding account.

The first real `BACKUP_OK` notice was accepted over TLS 1.3 for the fixed recipient
`help@prettylisavpn.com`; the outbox showed one accepted and zero pending. This is
SMTP acceptance, not proof of inbox placement. No customer support request or OTP
was generated. The mail path depends on the existing test host and Timeweb's mail
service, but not the old production backend or either single HA data host. If
that path is unavailable, events stay visible in the dashboard and queued.
Future production applications still need this tested egress wired to their SMTP
configuration with the original TLS name; synthetic applications keep mail disabled.

## Independent candidate ingress

`ingress.yml` runs pinned Caddy on `130.0.234.51`, listening only at loopback and
WireGuard port 18443. TLS identities are the accepted API and website identities.
It checks each origin's `/_ha/ready` every two seconds, requiring two consecutive
passes/failures and a one-second health timeout. Readiness checks current Patroni
authority, recent guard state and actual PostgreSQL/Valkey application readiness.
Only the authoritative origin is eligible; restoring the old preferred host
does not itself move authority. Request retries are disabled (`lb_try_duration 0s`).
See [Caddy reverse proxy behavior](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).

Real HTTPS requests through this ingress returned ready PostgreSQL/Valkey, the
accepted backend version with environment `test`, and the PrettyLisaVPN website.
This proves the normal private ingress path. It does not prove an outage transfer.
Public ports, DNS and production traffic were not switched. The single edge is
still an ingress point of failure; copied certificates need a production renewal
strategy before cutover.

## Application workers and production staging (2026-11-28, later preparation)

The candidate coordinator now checks every configured application service, the
API container's health and at least ten seconds of continuous process uptime.
A running backend no longer hides a missing or repeatedly exiting worker.
The accepted image runs `backend`, `fleet-worker` and `product-analytics` on the
synthetic Timeweb primary; Netcup keeps all three inactive as the replica. The
fleet inventory is empty, mail has no working destination, billing is disabled,
and client/managed VPN and DEMO remain disabled. This is normal operation, not a
failure or fencing test. Unit tests cover missing workers and authority expiry.

The longer observation caught missing synthetic fleet administrator/monitor
tokens: Docker briefly reported running before Settings rejected the worker.
Separate synthetic tokens were added without enabling real node access. Readiness
now rejects that short-lived state. The startup stability interval is part of
the recovery budget; no <=30-second failover result is claimed without measurement.

At 17:39:38/49 UTC, both hosts received a separate `production-staged` directory.
It contains the same accepted backend image and all three service settings from
the current production containers. OTP, DEMO, provider and other business
identities are retained. Only data destinations, the verified SMTP tunnel port
and local proxy trust change. The nine-entry fleet inventory and its three
required files are private and readable by the original container UID 10001;
only the fleet worker gets that mount.

Docker Compose's resolved environments were compared to the intended values in
memory. Each service's real Settings model was validated inside the accepted
image with `--network none`; no API or worker entrypoint was run. The bundle has a
different project name, an explicit inactive profile, restart disabled and no
ARMED marker. Production database `ha_production_app` is a destination for the
future verified import, not an existing imported database. No production
application container was created from this bundle.

## Independent existing-test data connectivity

`test-data.yml` prepares two separate SSH tunnels from `5.129.211.150` directly to
the new Timeweb and Netcup data hosts. Each has its own key and pinned host
identity. Unprivileged `ha-data-client` accounts allow only PostgreSQL, Valkey and
the local readiness endpoint; no shell, reverse forwarding or general network
access is granted. The old primary `95.140.152.42` is absent from this path.

Distribution HAProxy 3.2.25 exposes ports 15432 and 16379 only on loopback and the
existing Docker gateway `172.17.0.1`. Both TCP backends require `/active` from the
same fenced writer, and close existing sessions when its health is lost. They do
not replay database commands. This routing behavior is configured; transfer
during an outage remains untested.

At **17:47:27 UTC**, a separate read-only probe inside the existing test backend
container reached the new synthetic database through its Docker network:
`ha_rehearsal_app`, `pg_is_in_recovery=false`, revision
`0060_device_version_history`; Valkey PING succeeded. Timeweb's readiness was 200,
Netcup's was 503, and both proxy backends selected Timeweb. Existing application
URLs and their production-data access were not changed. Evidence is private at
`/etc/prettylisavpn-ha-test-data/acceptance.json` on the test host.

## Public ingress and TLS preparation

At **17:54:21 UTC**, the independent edge received `production-ingress-staged`,
derived from verified mirror snapshot
`c1d3d87451345e8b47ac8216e42bac8a974f56cd2008c74d7b5b8c79f2ba0770`.
`ingress_stage.py` replaces all 13 accepted backend proxy handlers with the
authority-checked data pair, without retrying requests. Existing public website,
payment callbacks, private dashboard authentication and download routes remain
in the adapted configuration. Accepted static assets were copied into staging,
so mirror retention cannot remove them. The dashboard availability route mounts
the edge's own current technical snapshot, independent of the old primary.

The public TLS automation policies are preserved and existing Caddy certificate
and account storage is copied into persistent staging storage. Production ingress
uses WireGuard's authenticated encryption to private HTTP origins at port 18092;
it does not depend on renewing copied origin HTTPS certificates. New origin
definitions trust forwarded client addresses only from `10.77.29.3/32` and retain
privacy-filtered request accounting. This avoids treating every user's address
as the edge address for rate limits.

Pinned Caddy 2.10.2 validated the edge configuration and both origin definitions
in disposable containers with no network. None of these staged listeners started;
public DNS and TLS renewal under the new public route are not yet demonstrated.
Production probe/phase configuration must move to this private origin transport
at activation; the running monitor still observes the explicitly labelled
rehearsal HTTPS origins. The source and target application versions stay unchanged.

## Remaining acceptance gates

The execution tool historically rejected isolated database/fencing fault tests.
The owner-reported removal was confirmed by the successful 2026-11-29 retry
described above, including graceful failover and watchdog-triggered candidate
reboot. Whole-production-primary shutdown and ordinary published-client recovery
remain unverified; the old execution refusal is no longer the active blocker.

Worker/artifact bundles, independent shared-test connectivity and public ingress
configuration are now staged and normally validated as described above. Still
required: remaining application/client acceptance, production-scoped monitoring and
backup activation/configuration, restored shared-test/mail access, final
freeze/import/validation of existing real data, then authorized cutover and
the owner's whole-primary application acceptance. Merge all open project PRs,
resolving conflicts and checking every workflow, only after this task is finished
as the owner requested. No PR merge is claimed here.

See [the execution refusal diagnostic](execution-blocker.md) for the historical
refusal and the now-confirmed successful execution retry.

Infrastructure source HEAD and its final workflow/job audit are recorded on
[PR #148](https://github.com/romankenig/PrettyLisaVPN/pull/148) after the final push.
The published dashboard build above remains distinct from that infrastructure HEAD.


## Monitoring correction and production backup preparation

On 2026-11-28, the ongoing task retains dashboard 0.19.0, backend 1.2.0 and
unchanged clients. New HTTP standby counters preserve historical evidence and
require fresh healthy PostgreSQL/Valkey replica observations; they do not certify
application failover. Independent collectors on all three hosts were updated.

Backup programs now select an explicit scope and its fixed database name.
Production requires PRODUCTION_DATA and absence of REHEARSAL_ONLY; rehearsal
requires the inverse. The bootstrap playbooks remain rehearsal-only. Both hosts
have a **staged-only** production backup configuration. Its scope check was
verified to reject the currently synthetic data; no production marker or timer
configuration was activated. Backup manifest verification checks both phase and
database, and a rehearsal copy cannot satisfy production backup health.

The updated job actually created encrypted synthetic backup
`20261128T183057Z-8b6caa58`; Netcup verified its files at **18:30:58 UTC**.
This is a normal-path backup/copy test, not a production restore or outage test.
The existing offline restore evidence above remains distinct.

Remaining production work includes the private production-origin probe transport,
phase-separated monitoring history, final verified import and writer cutover;
the failure/fencing acceptance prerequisite remains unresolved. The ordinary
production domain still points to the old deployment. An outage of that old
server is not yet covered by these candidate nodes.


## Live dashboard correction and direct fleet access

Dashboard 0.19.0 correction was published from exact source/build
`c80b45025eca3305d252a2d49367b2185a9c2336`, Fleet dashboard push run
[46176416377](https://github.com/romankenig/PrettyLisaVPN/actions/runs/46176416377),
attempt 1. Assets: `index-BTV11xYU.js`, `index-3qonKCWf.css`. All six runs for
that HEAD (Backend, Fleet dashboard and Standby infrastructure, push and PR)
completed successfully, including their required jobs; deployment jobs were
expected skips outside the deployment branches. The production static symlink
was updated atomically without restarting Caddy/API or changing authentication.
The same artifact is also in the inert edge ingress bundle. At **18:39 UTC**,
authenticated public dashboard and snapshot returned 200, anonymous snapshot 401,
and existing production /ready 200 with verified HTTPS. Candidate Netcup reported
healthy replication and a measured 120-byte PostgreSQL lag at that observation.

A read-only fleet preflight found SSH rejection on **all nine VPN nodes** from
both new hosts. Existing fleet-key source restrictions allowed only old production
95.140.152.42 and test 5.129.211.150. `fleet_access.py` extends that exact existing
key to the two approved HA source IPs, keeps all other restrictions and keys,
rejects ambiguous/broader-than-expected inputs, saves the old file and atomically
replaces it with concurrency checking. No new key or unrestricted source was added.

After applying on all nine nodes, read-only `inspect` from the accepted backend
image (its actual container UID, pinned known_hosts and staged credential mount)
passed **9/9 on Timeweb at 18:37:42 UTC** and **9/9 on Netcup at 18:37:48 UTC**.
No VPN peers or fleet configuration were changed, and no real application worker
was activated. Private evidence is `production-staged/fleet-connectivity.json`
on each data host. New deployment tooling must preserve these four source IPs;
replacing this key with an old two-source enrollment would break the HA worker.

## Phase-safe production monitoring preparation

On 2026-11-28 the phase-aware collector/history/incident programs were installed
on Timeweb, Netcup and the independent edge. Existing monitor services were
restarted normally; data/API ownership was not changed. Production units are
staged at production-monitor-staged/monitor.service with explicit production
scope and WireGuard transport. Separate databases, log directories and incident
baselines prevent candidate history from becoming working-traffic evidence.
Reachable but unhealthy replicas and stale offsite verification now raise incidents.

The staged origin serves API on private 18092 and website on private 18093.
Both data-host configurations passed Caddy validation with network disabled.
The edge's accepted configuration was inspected: exactly 13 backend routes and
one public website handler now target these private services. Its complete
configuration also passed offline Caddy validation. Public TLS automation,
authentication and download routes remain intact. All production profiles stay
awaiting-verified-cutover and restart=no; no public listener was activated.

At **19:01:09 UTC**, active monitoring still correctly reported rehearsal:
Timeweb ACTIVE/ready, Netcup STANDBY with healthy PostgreSQL/Valkey replication
and **0-byte measured PostgreSQL lag**, offsite backup OK. The public authenticated
dashboard/snapshot returned 200, anonymous access 401, and current production
/health, /ready and /version returned 200 over verified TLS. Its actual version
remained 1.2.0+g9010a3886576c5d882bc0ae216a3bba35d853371.

Local validation: 66 HA tests on Linux, Ruff format/lint, strict mypy for all 12
HA runtime modules, monitor/origin Ansible syntax, and diff checks. The initial
Windows test attempt lacked PyYAML and hit an existing SQLite temporary-file
cleanup restriction; a new test's metadata-column typo was corrected before
the successful Linux run. Final remote-HEAD workflow results are recorded on
PR #148, separately from the unchanged published dashboard build.
The Caddy integration fixture now renders the configurable log directory and
checks actual privacy-filtered HTTP logs in both rehearsal and production paths.
An additional real HTTP test found that an IP in the Caddy site address would
reject the original public Host header. The staged origins now use port-only
site addresses with explicit WireGuard bind addresses. Three network-isolated
Caddy tests passed, including public API/site Host headers and private health-check
Host headers; the corrected configurations were revalidated on both data hosts.

Read-only source Valkey preflight confirmed SCAN/PTTL/DUMP permissions and zero
keys at the observation; no working data was exported. The source application
image lacks pg_dump. The [production-data transition handoff](production-data-transition.md)
records the remaining export tooling, full writer freeze, final state validation,
rollback boundary and ordinary-client acceptance. These are still required in
addition to resolving the recorded fault-test refusal. No production reserve
readiness, completed migration, automatic failover or safe primary shutdown is claimed.
