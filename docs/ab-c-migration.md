# A/B/C migration — implementation and transition evidence

Тестовый контур и Продакшен. Owner request: 2026-12-10. This is a staged
implementation and acceptance record. No cutover, DNS mutation, contract change,
server shutdown, deletion, client publication or real payment is authorized by
version approval. Do not execute historical migration scripts against live data.

## Decisions and source baseline

### December 11 merge reconciliation

The owner explicitly authorized merging open PRs **without version changes**.
The reconciliation with develop `3cd547dbece30295be4101f019c5e45601b407c8`
therefore retains Windows/Android 1.1.1 (Android code 81), Chrome 1.3.2,
iOS/macOS 0.9.1, dashboard 0.22.1, backend 1.6.2 and website 1.0.16.
These values supersede this task's earlier version targets below.
The target-button confirmation changes, campaign charts and the verified paired
client publisher from PR #214 are retained. The generic paired publisher remains
available for static assets; clients keep their newer dedicated publication flow.
All source/CI evidence below predates this merge reconciliation. Its exact HEAD,
workflow runs and final merge result are recorded in PR #210 after verification.
Merging to develop includes its existing automatic testing deployment/publication;
it does not authorize a separate production release, DNS drill or cleanup.

### Historical preparation decisions

Owner follow-up on December 10 authorizes the described production transition.
It does not authorize new paid services, contract changes, real payments, client
release publication or data deletion. The owner asks to reuse existing servers
for DNS failover instead of buying Route 53. Keep the Timeweb authoritative DNS
zone; a self-operated health controller requires separate implementation and
acceptance, and is not equivalent to provider-managed failover.

Pre-cutover readback at about 17:56 UTC: A leader, B sync_standby, timeline 10,
lag 0. Backup `20261210T170026Z-4e63adc9` (17:00:39 UTC) restored in isolation on
B at 17:56:39 UTC: schema 0060_device_version_history, 52 tables, Valkey PING,
14.89 seconds, no application started. Encrypted bytes were subsequently copied
and hash-verified on the owner's workstation outside A/B.

The first history export safely rejected a mismatched assumption: the current
collector stores deployment phase in its transport envelope and probe SQLite
metadata, not in cleaned node rows. The export now verifies the database phase,
checks node identities and rejects any explicitly contradictory row phase. It
does not rewrite historical timestamps or relabel rehearsal data as production.
No monitoring installation or public DNS switch occurred before this correction.

Source baseline: `ec12161428c9e79e0cb6de6c9c721c75c20a90e2` (develop).
The original checkout has unrelated uncommitted material and is preserved.
Work uses the separate `codex/ab-c-migration` worktree.

Approved versions: Windows 1.1.0 → 1.2.0; Android → 1.2.0, with a code after
PR #209 (Android 1.1.0); Chrome 1.3.0 → 1.4.0; iOS/macOS 0.9.0 → 0.10.0;
dashboard 0.19.1 → 0.20.0. Backend 1.5.2 → 1.6.0 only if backend application
changes are needed. Infrastructure has no independent SemVer; version unchanged.
Website 1.0.13 remains unchanged unless separately agreed.

Concurrent PR #211 was merged from develop at
`d23e22626d5182c3c2a8eec6e5a14b691db7a93a`. It already owns backend 1.6.0
and dashboard 0.20.0. Both its campaign UI and this task's availability UI are
preserved. On December 11 the owner confirmed dashboard **0.21.0**. The
combined UI now uses 0.21.0; publication still requires verified build evidence. This task does not
add a second backend bump. Infra/docs evidence updates remain version unchanged.

**Owner decision after the price audit: keep the current Netcup tariff.**
Do not order a replacement, extend the term, downgrade or cancel the contract.
Cost saving for this task is therefore **€0**. Logical B stays on its current IP.

## Read-only observations (2026-12-10, UTC)

These observations expire; they are not current green monitoring statuses.
Roles come from live Patroni/guard queries, not the historical inventory names.

| Node | Confirmed seller/location | Observed services/role | Resources and disk | Evidence |
| --- | --- | --- | --- | --- |
| A, 72.56.83.148 | Timeweb API, nl-1 / ams-1, server 9713565 | Patroni leader, guard ACTIVE, backend/fleet/analytics running, etcd, Valkey, private Caddy | 2 CPUs, 3920 MiB RAM; root 50G, 7.2G used, 42G available | SSH 13:53 UTC; Timeweb read-only API |
| B, 62.83.149.83 | Netcup CCP, Nürnberg; hostname v2202611417978568336 matches SSH | synchronous streaming replica, guard STANDBY; application stopped; etcd, Valkey, private Caddy | 4 CPUs, 7947 MiB RAM; root 125G, 7.2G used, 113G available | SSH 13:53 UTC; CCP contract |
| C candidate, 130.0.234.51 | is*hosting account, service 487691, Ukraine | Existing third etcd member, required HTTP proxy and monitoring aggregator | Xeon 1x2.60 GHz, 1 GiB RAM, 20 GB SSD, 2 TB traffic; SSH root 64% used | SSH 13:53 UTC; authenticated provider overview |
| Retired backend, 95.140.152.42 | Timeweb API, de-1 / fra-1, server 9014079 | Caddy running; no running legacy backend observed | 1895 MiB RAM; root 28G, 26G used, 2.1G available (93%) | SSH 13:51 UTC; Timeweb API |
| Public/test/mail, 5.129.211.150 | Timeweb API, ru-3 / msk-1, server 9643511 | public front, test backend/fleet/analytics, two ingress relays, shared-test data tunnels | 1895 MiB RAM; root 28G, 20G used, 8.6G available | SSH 14:02 UTC; Timeweb API |

The provider account establishes C's seller; ASN registration does not. Its seller
differs from A/B. Physical infrastructure/transit failure independence and long-term
stability still require evidence. Three B→C ICMP samples averaged 35.313 ms with
no loss; B→A averaged 11.006 ms. This is not a stability study or an etcd fsync test.
The provider UI's uptime differed from the guest uptime; neither is an outage history.

Actual public and A-local `/version`:
`1.5.2+gf927404ca84eb5d330821bbb5145f3f742912362`, environment production.
Do not report that runtime for stopped B without checking its installed image.
Patroni timeline 10; B reported receive/replay lag 0 bytes at 13:53 UTC.
Live policy: synchronous_mode=true, synchronous_mode_strict=false,
synchronous_node_count=1, maximum_lag_on_failover=0. Preserve this policy.
When B is lost, A may resume writes without a synchronous copy. Combined losses
can therefore lose recent writes. Strict mode would instead block writes without
a synchronous replica. Valkey is asynchronous; etcd is not a third user-data copy.

At 13:55 UTC A reported backup `20261210T130007Z-277f4896`, created 13:00:15 UTC;
B reported that exact backup verified at 13:52:40 UTC. A's offsite status refers
to the historical B-created backup dated 2026-11-30; a fresh verification time
does not make the backup's contents new. These copies are inside A/B. Independent
storage outside the pair remains an acceptance gate. The later isolated restore below verifies a newer pair copy.

## Financial evidence, no contract action

Netcup: Products → magnifier next to v2202611417978568336 → Contract details.
`VPS 1000 G12.5 iv 1M NUE`: €15.61 base + €0.50 IPv4 = €16.11/month,
marked “Includes RU VAT where required”. One-month minimum, monthly advance
payment. Created 2026-11-28; notice at least 31 days; the UI on December 10 showed
possible cancellation **2027-01-27**, next statement **2026-12-28 12:25:07**
(provider UI timezone unspecified). No cancellation was submitted.

Administration offered same-size longer terms or larger servers, no smaller VPS.
Selecting `VPS 1000 G12.5 iv 12M NUE` for inspection showed €14.01/month,
€0 setup, 12-month minimum and billing period. It was not applied. The owner
subsequently chose to keep the current monthly product. The public
[upgrade documentation](https://www.netcup.com/de/helpcenter/dokumentation/general/tarif-upgrade)
also says an upgrade cannot be reversed as a downgrade. Never infer a new charge
or saving from a VM resource limit. No “cheapest sufficient” server is certified:
the samples do not cover primary peaks, restores or updates.

is*hosting [service overview](https://my.ishosting.com/en/vps/487691/overview):
Lite Linux SSD, $6.99 / one month; a separate pending invoice showed $6.64.
Auto-renew enabled, next charge 2026-12-18 UTC. Discount recurrence, taxes and
payment fees have not been established. No tariff or billing setting was changed.

## Current dependencies and intended order

Timeweb's read-only apex DNS API confirms its A record points at
5.129.211.150 with TTL 600. Subdomains use separate provider endpoints. A's
resolver returns that IP for api; C resolves api and www there. The desktop resolver returned a synthetic 198.18/15 address and is not
authoritative evidence. api-a/api-b did not resolve on A at the observation.
C's recursive resolver reported no AAAA for apex/api/www, no apex CAA or DS,
and MX mx1/mx2.timeweb.ru (priority 10), with four Timeweb nameservers.
A direct query to ns1.timeweb.ru timed out; this is not authoritative verification.
Managed DNS health checks remain unconfirmed for the current provider.

Configured production route remains public front → either A/B relay → C's
private listener → active A/B origin. A/B SMTP tunnel services still depend on
the public/test host. Shared test data also depends on A/B; preserve its isolation
and do not run destructive fault tests on those live databases.

Prepare direct entries and mirrored accepted static artifacts first; test them
with forced destination and valid SNI before altering shared DNS. Retain the old
route throughout a separately agreed observation/rollback period. With Netcup
replacement removed, do not combine cutover with a provider migration.

Rollback restores ingress/configuration to the old route toward the **current**
authoritative database. Never restart retired writers or restore stale data over
accepted writes. C's etcd identity/membership stays unchanged. After acceptance,
remove C's HTTP role; it must not become the only monitoring/backup host.
Production website CI still explicitly targets 95.140.152.42. Fleet inventory
currently leaves timeweb-de-001 available; reserve/recheck it before enrollment.
No Free/Premium group was assigned. The host remains a pending VPN candidate until dependency clearance,
retention agreement, provider policy verification, naming/group selection,
clean provisioning permission and full enrollment acceptance.

## Requirement ledger

Each item needs implementation, isolated checks and (where relevant) separately
authorized live acceptance. A checked audit fact is not a completed migration.

| Request | Current evidence / remaining gate |
| --- | --- |
| 1 Boundaries | Both contours named; versions approved; dangerous actions remain gated |
| 2 Roles | Live A leader/B replica observed; no preferred failback introduced |
| 3 Existing C | Seller/resources confirmed; preserve etcd; assess independence and remove HTTP only after acceptance |
| 4 Netcup | Contract audited; owner chose unchanged tariff; no replacement/cancellation |
| 5 Dependencies | DNS, running services, SMTP and test tunnels inspected; complete credentials/fleet/restore map |
| 6 Direct entries/clients | Implementation in progress; DNS/certificates/live client acceptance pending |
| 7 Website/Platega | Preserve routes, authentication and durable inbox; paired artifact publication and DNS failover pending |
| 8 SMTP/data | Live non-strict sync policy recorded; independent SMTP and off-pair restore evidence pending |
| 9 Old backend → VPN | Timeweb Frankfurt confirmed; disk 93%; not enrolled or cleared for deletion |
| 10 Transition/drills | Isolated acceptance and production cutover/rollback plan required; no outage performed |
| 11 Cleanup | No deletion; inventory candidates individually before owner review |
| 12 Completion | No production migration or client publication claimed; final SHA/run/attempt/CI pending |
| 13 Existing report | Keep /dashboard/backend-availability; dashboard version approved |
| 14 Dynamic diagram | Inventory + timestamped observations required; target and observed routes must differ |
| 15 Detail panels | Missing observations stay “нет данных”; no secrets or fake metrics |
| 16 Honest status/history | Preserve source history; separate readiness, automation setting and actual drills |
| 17 Independent monitoring | A/B collectors/publication required; C must not be required aggregator |
| 18 Price/migration view | Keep B tariff/history; record €0 saving and pending old-backend conversion |
| 19 Report acceptance | Failure/staleness/accessibility fixtures and authorized live publication checks pending |

## Prepared implementation and validation

Windows/Chrome share the fixed API transport; Android/Apple have native adapters.
Only api-a, api-b and the legacy API identity can receive credentials. Successful
entries remain selected; failed entries cool down for 15–240 seconds. Existing
durable POST contracts replay sequentially with unchanged body/ID. OTP and unknown
mutations never replay. Authentication, rate limits and structured business errors
stop iteration. Test builds retain their testing endpoint. Native VPN probes retain
their existing tunnel binding. Entry selection does not prove VPN egress.
Apple refresh persists a rotation UUID before transmission and resumes it after an
ambiguous response; legacy pending rotations without a UUID fail closed.

`direct_entries.py` prepares, but does not deploy, public Caddy JSON derived from
accepted routes. It preserves auth/static/callback handlers, prohibits proxy
retries and uses guard-gated private backend origins. Independent TLS automation,
accepted assets and forced-SNI tests on A/B are prerequisites. Do not apply old
rehearsal playbooks to these production hosts.

The report consumes optional schema-1 topology without replacing hourly history.
Collectors cover guard, resources, container state/image, Patroni, Valkey and mTLS
etcd health. Public checks use normal TLS/SNI, fixed hosts and no mutations. These
are node-vantage checks, not an independently hosted external monitor. Missing
payment, restore, SMTP queue, peak-load and config-comparison evidence is labeled.
Paired observer/report units, the gated `paired-monitoring.yml` installer and
local snapshot consumption prepare independent A/B collection. `seed_history.py`
exports live SQLite using its backup API, including committed WAL data, and
retains original observation timestamps. It never replaces A/B request history.
Installation, history transfer and protected publication remain pending.

Local checks: 93 infrastructure unittests (two Docker opt-in skips), ruff and strict
mypy; dashboard build and 77 tests; Chrome lint/build and 228 tests. Windows initial
full run found two mocked-transport expectations; both fixed, then 50 targeted
home/failover tests passed. Final full/native CI is pending. Local Rust compilation
stopped at missing packaged engine/Wintun resources; it is not a successful native
check. CI builds the current engine. Backend schema/application remain unchanged.

## Managed DNS proposal — not purchased or applied

Current provider: Timeweb; observed TTL 600. Native managed health-based failover
has not been confirmed. Optional `infra/ha/dns-failover` Terraform proposes Route 53
for an approved/imported zone, direct names and health-checked common records.
It does not delegate NS or migrate mail/verification/DNSSEC records.

Two non-AWS HTTPS + string-match checks and one standard zone cost an estimated
**USD 10/month + queries + applicable tax/payment charges**:
2 × (0.75 + 2 + 2) + 0.50. Account eligibility and actual billing are unconfirmed.
Source: [AWS price list](https://aws.amazon.com/route53/pricing/), checked 2026-12-10.
No Traffic Flow policy record or paid fast interval is proposed.
[Health selection](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/health-checks-how-route-53-chooses-records.html)
can fail open when all entries are unhealthy: Caddy/HA-guard must still refuse
unavailable writers. TTL 60 is a target, not an instantaneous RTO. Full authoritative
A/AAAA/www/CAA/NS/MX/TXT inventory, certificate renewal and account access are gates.

## SMTP blocking evidence

At approximately 14:20 UTC on 2026-12-10, direct TCP attempts from A and B to the
configured smtp.timeweb.ru on ports 465/587 timed out at a four-second deadline.
No message was sent. This does not prove a permanent provider ban, but is insufficient
for replacing the current tunnel. Preserve it until direct egress is confirmed or
an approved independent mail path passes real delivery acceptance. Single-provider
SMTP remains a separate dependency. An unused probe to another provider is not
evidence about the configured service.

## Cutover and rollback gates

1. Complete latest-head CI and isolated drills; freeze source/build SHA/run/attempt
   and configuration digests. Recheck PR #209's final Android code before merge;
   retain its Firebase changes.
2. Verify a fresh independent off-pair encrypted backup and isolated restore.
   Pair copies alone do not satisfy this gate. Do not contact live payment providers
   during restore acceptance.
3. Prepare verified site/dashboard/download files on A/B with original identities.
   Check every stable URL and hash at both destinations. `paired-publication.yml`
   stages and validates both copies before per-node atomic publication, reusing
   the verified publishers. CI activation and acceptance remain pending; do not
   cut over before them. A second-node failure is explicit, not distributed atomicity.
4. Install staged authenticated public configs and independent monitoring. Seed
   history separately without adding duplicate snapshots. Validate with pinned Caddy,
   forced SNI and client-IP spoofing checks.
5. Resolve SMTP and managed DNS prerequisites. Obtain explicit approval naming
   provider/cost, exact records and maintenance window. Reduce TTL, then wait at
   least the previous TTL. No purchase/NS/DNS mutation has been performed.
6. Enable direct names; verify TLS, ready/version, static/downloads, dashboard auth,
   callback method/body/auth and OTP/refresh/VPN with disposable identities.
   Do not perform a real charge for a probe.
7. Switch common domains through approved health checks. Proposed retention of the
   old route: **7 days**, subject to owner agreement. It must route to the current
   authoritative database. Do not combine with data-policy or Netcup changes.
8. In separately approved windows test A/B/C individually, A–B partition, hung app,
   client entry failure and old leader return. Measure new clients, old clients/site
   and payment reconciliation separately. Verify one writer and one worker set.
9. On failed invariants restore ingress/DNS toward the current elected writer.
   Never start retired writers or overwrite accepted writes with old backups.
   Check DNS-cache tails and callback reconciliation after rollback.
10. After acceptance/retention, approve exact cleanup and old backend provisioning
    separately. No production fault drill is recorded for this change.

## Cleanup review ledger

The read-only [inventory](ab-c-cleanup-inventory.json) records containers, volumes,
listeners, units and selected directory sizes for A/B/C/front. It is not a deletion
list. Container writable size does not measure volumes or reclaimable shared images.
Freed space: **0 bytes**.

| Candidate | Disposition and missing evidence |
| --- | --- |
| A/B `prettylisavpn-data-rehearsal-*` | Keep: running shared test-data dependency |
| B `prettylisavpn-ha-app-*` Created | Keep: expected standby preparation |
| C `prettylisavpn-ha-public-caddy-1` | Keep: current mandatory route and rollback |
| C `prettylisavpn-ha-ingress-caddy-1` exited | Keep pending configuration/history archive review |
| Front `prettylisavpn-test-data-test-*` exited | Keep pending volume ownership and migration evidence |
| Front ingress/tunnels | Keep during rollback; test and SMTP remain independently required |
| Data/authority volumes, TLS/SSH, backups | Keep; no blanket prune or age-based release deletion |
| Old 95.140.152.42 | Keep; detailed archive, credentials, naming/group and clean-provisioning review pending |

## Observation contract

| Block | Source | Collection / TTL | Report |
| --- | --- | --- | --- |
| A/B | guard, /proc, statvfs, Docker state | ~10 s / 120 s | node details |
| PostgreSQL | Patroni role/config, replica lag | ~10 s / 120 s | node and history heading |
| Valkey | allowlisted INFO, asynchronous | ~10 s / 120 s | node details |
| etcd A/B/C | endpoint health mTLS | ~10 s / 120 s | node details, majority count |
| Public entry | TLS/SNI, semantic HTTP, connected peer | ~10 s / 120 s | external services |
| Seller/cost | manual authenticated provider audit | dated inventory | node details |
| HTTP requests/probes | separate existing SQLite histories | hourly / seven days | unchanged history/incidents |
| Product drills/restore/mail/payment queue | not implemented/accepted yet | no fabricated timestamp | missing-data panel |

The initial preparation did not deploy a runtime or report. The later dated live
ledger below supersedes that preparation status. Source/build SHAs and CI links
in the draft PR do not by themselves prove live acceptance or client publication.

## Isolated restore evidence and publication preparation

At **2026-12-10 15:02:20 UTC**, the encrypted A backup
`20261210T140046Z-828c0067` (created 14:00:53 UTC) was verified and restored
on B in disposable containers with `--network none`, no published ports,
read-only image roots and bounded CPU/memory. PostgreSQL restored schema
`0060_device_version_history` and 52 public tables; Valkey loaded the snapshot
and answered PING (0 keys). Elapsed: 14.95 seconds. No application, workers,
mail or payment provider was started/contacted. The ephemeral age key was removed.
[Machine-readable evidence](ab-c-restore-evidence.json) records exact image digests.
This verifies this backup's restoration, **not** independent off-pair retention.
Subsequent Patroni/guard readback still showed A ACTIVE, B STANDBY,
timeline 10, sync_standby streaming with lag 0.

Client, website and dashboard CI now include an optional paired publisher.
It stays disabled until `PRODUCTION_PAIRED_PUBLICATION=true` is explicitly
approved and configured with `HA_PUBLISH_SSH_PRIVATE_KEY` and independently
verified `HA_PUBLISH_KNOWN_HOSTS`. No variable/secret has been activated by this
change. The existing macOS production publication restriction is preserved.
Both nodes validate the same source SHA/run/attempt and bytes before promotion;
client catalog and published binary/source/installer digests are checked afterward.
The playbook fails on partial publication and preserves prior assets for repair.

Before activation, align accepted Caddy mounts with these publisher destinations:
`/opt/prettylisavpn/public-website`, `/opt/prettylisavpn/dashboard-static/current`,
`/opt/prettylisavpn/secrets/dashboard/downloads`, and the protected
`/opt/prettylisavpn/secrets/dashboard/ha-monitoring` directory. The private website
origin on port 18093 currently uses a legacy static mount; its reviewed mount must
point to the paired website `current` release. Merely copying new files is not
proof that the public route serves them. Common-domain ACME validation/renewal
requires an approved strategy compatible with DNS failover; DNS-01 account
access was not available at initial preparation; the later ledger records the
approved DNS-01 work. Do not cut over on the assumption that ordinary
HTTP-01 automatically works independently on both nodes.

Current local preparation checks: 102 infrastructure tests (2 opt-in Docker checks
skipped locally), strict typing/lint, paired-publication and paired-monitoring
Ansible syntax, Chrome's actual Chromium PAC/routing browser scenario. Native
Windows UI CI passed for the preceding head; final-head evidence belongs in PR
#210 and must be checked again after the last push.

Additional preparation checks: Caddy 2.10.2 accepted both transformed live-source
configs without deployment (A SHA-256 `272e0eec752a0eeff7fea16750a77a7c195de612c707934904f193a86aca4147`,
B `f69825a7dc2e493623d9c24ad47c4a1e6176855efc0ed2441e0547367b8844b5`).
Private origin health probes cannot succeed from the workstation; validation is
syntax/provisioning evidence, not live entry acceptance. Terraform 1.17.3
`init -backend=false` and `validate` passed with signed AWS provider 6.75.0;
no account credentials, plan, apply or DNS change was used. actionlint 1.7.12
passed all eight changed workflow definitions (shellcheck/pyflakes disabled).
Dashboard build and 78 tests passed. Additional fixtures cover each etcd member
loss, majority loss, Valkey disconnect/catching-up/write errors and TLS/DNS/API
readiness failures. Runtime version and lag now expire with their observations.
Full production fault drills and the uncollected payment/mail metrics remain gates.

Timeweb read-only API matched server tariff IDs to the current catalog at about
15:16 UTC: A preset 6811 `Cloud NL-50`, price field 3640, 2 CPU / 4096 MiB /
50 GiB / bandwidth 1000; old backend preset 6821 `Cloud DE-30`, price 2660,
1 CPU / 2048 MiB / 30 GiB / bandwidth 200; front preset 6869
`Cloud MSK Ultra 30`, price 2800, 1 CPU / 2048 MiB / 30 GiB / bandwidth 1000.
These are catalog fields, not verified account invoices; currency/period,
IPv4, discounts and ancillary charges must be confirmed before a total is stated.
The provider's [preset documentation](https://github.com/timeweb-cloud/terraform-provider-timeweb-cloud/blob/main/docs/data-sources/presets.md)
distinguishes catalog selection from actual server billing. No resource was resized.
The separate api DNS endpoint confirmed record 92177763, A=5.129.211.150, TTL=600;
www's separate endpoint returned 404 despite recursive resolution, so do not
invent a provider-side www record to replace it.

## Approved transition ledger — 2026-12-10

Scope: **Тестовый контур и Продакшен**. Owner approved executing the transition,
retaining the Netcup tariff and reusing existing servers for DNS health selection.
Infrastructure **version unchanged**. This does not publish new client binaries,
purchase services, cancel contracts or authorize deleting the rollback path.

- Committed monitoring source `33ee33488c84a04c97013383dbcb07341217dacd`
  was installed on A/B after its infrastructure checks passed. Both origin
  collectors, paired observers and report timers are running, with fresh protected
  reports. Online SQLite backups preserved request/probe history and timestamps.
  Guard file digest remained unchanged; A ACTIVE / B STANDBY remained intact.
  Rollback configuration archives on each node:
  `/opt/prettylisavpn-ha/migration/ab-c-20261210T180040Z/monitor-before`.
- Backup `20261210T170026Z-4e63adc9` (17:00:39 UTC) restored on B at
  **17:56:39 UTC** in network-isolated disposable containers: schema
  `0060_device_version_history`, 52 public tables, Valkey PING/0 keys, 14.89 s.
  The encrypted files were copied and hash-verified on the owner's workstation
  outside A/B. This is a verified point-in-time off-pair copy, not scheduled
  independent retention. No application or external payment/mail call was run.
- Dashboard/download assets from C were staged identically on A/B (154 files,
  219,630,791 bytes; archive SHA-256
  `56303a8830f8750a24addba67be07def334488d44807613c6bc5bd0542362ef7`).
  Source download catalog identities remain intact; no client release was made.
  The archive's website directory is **historical 1.0.7** and must not replace the
  actually served website. Readback found the private website origins serving
  **1.0.15**, source `f580c7db7ca0964f80b563d4adf8d5ae6cb113e8`, run
  `48553930660`/1. This task preserves that route; repository version 1.0.13
  described earlier is not proof of the current production website version.
- DNS-01 staging issuance succeeded on A. The pinned official lego 5.10.0
  Linux amd64 executable SHA-256 is
  `a34ddb7e97ccbb8d5e422d5e88e147a9a2d3167545ff2b0f8202e9f53b202e41`.
  Existing Timeweb account access is used privately. Temporary validation TXT
  propagation took minutes (approximately 6–10 observed); this is not a measured
  A-record failover time. Production issuance/entry acceptance remains separately
  evidenced in the PR live ledger. Common A records were not changed at this step.
- C also timed out to all three smtp.timeweb.ru IPv4 addresses on TCP 465/587.
  The existing SMTP relay through 5.129.211.150 remains required. TCP/TLS probes
  do not prove message delivery. No support ticket or email was sent.

### DNS selection using existing infrastructure

The owner selected existing infrastructure instead of a paid Route 53 service.
Timeweb remains authoritative DNS. A and B can run `dns_controller.py`; an etcd
lease permits one writer. The front host is an independent, read-only HTTPS
observer through an SSH forced command. C is not an HTTP transit requirement
in the target route. C was considered as controller, but its TCP connection to
the front observer timed out; the final controller placement is A/B. A C outage
leaves B plus A with etcd majority; a lost front
observer suspends DNS changes rather than fabricating health.

Only apex record 95612935 and api record 92177763 may be changed, only between
A/B's fixed public addresses. Direct api-a/api-b records and www must be prepared
and verified separately. The controller refuses the legacy front IP, so it cannot
perform the first cutover accidentally. Two fresh agreeing observers, followed by
three consecutive current-entry failures with a healthy alternative, are required.
Recovery of the preferred server alone does not trigger a return. A durable intent
precedes provider writes; ambiguous/partial results are reconciled by readback.
If the intended target becomes unhealthy, pending reconciliation waits for it;
an operator must inspect mixed records before any compensating change.

The provider has no multi-record transaction or fencing token. Local lease checks
and a bounded service runtime reduce competing writes but cannot make the external
API atomic. Provider propagation and resolver caches extend outage duration;
TTL=60 is requested, not a guarantee of 60-second recovery. Measure real external
answers before claiming any failover bound. No DNS controller timer is considered
enabled merely because its unit exists in the repository.

### Direct entry and renewal procedure

1. Retain the old route, record live configuration hashes, and prepare accepted
   dashboard/download assets. Keep the actual website origin, not C's stale copy.
2. Run `direct_entries.py --dns01-certificates` on the accepted private Caddy JSON.
   Keep output private: it contains the existing dashboard authentication hash.
   Place it under `/opt/prettylisavpn-ha/public-entry/configuration/caddy.json`;
   `assets` must resolve to the verified staged directory. The supplied
   `direct-entry.compose.json` mounts configuration directories read-only and
   keeps the reload socket container-local. It does not expose a TCP admin port.
3. Install verified lego and `entry_tls.py` in the root-only `public-entry-tls`
   directory. Keep Timeweb credentials in mode-0600 `provider.env`, with
   `TIMEWEBCLOUD_AUTH_TOKEN`, propagation timeout 900 and poll interval 5.
   Staging and production account/certificate storage are separate. After the
   approved staging check, record node-specific `approval.json`, issue production
   with `entry_tls.py --node timeweb|netcup --production`, then validate Caddy.
   Hostnames, seven-day validity margin, key matching and trusted issuer chain
   are checked before serving. Never serve staging certificates.
4. Start the new entry only after validating its exact mounted configuration,
   port ownership, privacy/authentication and trusted proxy settings. Verify each
   public address with correct TLS/SNI, website identity, protected report and
   download hashes; check callback routing without issuing a real payment.
5. Install `prettylisavpn-entry-tls@<node>.timer` only after successful entry
   acceptance. Renewal checks twice daily with jitter and reloads Caddy only
   when the validated certificate changes. An unsuccessful renewal must be
   investigated before expiry; a timer's existence is not renewal evidence.
6. DNS controller configuration and token are root-only under
   `/etc/prettylisavpn-dns-controller`. Its isolated etcd namespace is
   `/prettylisavpn/operations/dns-entry/v1/`; Patroni keys are never changed.
   Install a dedicated source-restricted, no-forwarding forced-command probe key
   and pinned front host key. Verify dry-run observations before setting
   `enabled: true`, manually accepting the initial DNS cutover and enabling timers.
   Keep the private status file and pending intent for operational diagnosis.

Dashboard static paths use the paired publisher's parent mount and `current`
pointer, so a later verified atomic publication does not require Caddy recreation.

Local checks for these additions: 119 infrastructure tests (3 opt-in Docker
checks skipped locally), strict typing/lint/format, OpenSSL rejection checks,
systemd unit verification; the isolated real-etcd lease test also passed on B
using a disposable loopback-only container. Full final-head CI and actual public
fault drills remain separate evidence; the PR must state their current results.

## Executed public transition — 2026-12-10, UTC

The following is actual production evidence, distinct from the earlier preparation
and historical observations. Source `1f51ad10105350bb542ccf9ac12d71d9a59b5754`
contains the merged implementation; final source CI is recorded in PR #210.

- Separate direct Caddy entries started on A at 18:48:44 and B at 18:59:51.
  Trusted production DNS-01 certificates cover each direct API name and the
  three common names. Independent renewal services completed successfully on
  both nodes, with active twice-daily timers. The Caddy admin endpoint is a
  container-local Unix socket. The public route uses guard-gated private A/B
  origins and does not traverse C or the old front.
- `api-a` and `api-b` resolve to A and B respectively, TTL 60. Forced-IP checks
  verified trusted TLS, semantic readiness, apex/www content, anonymous 401 and
  authenticated 200 for protected reports/downloads. All 13 existing download
  artifacts matched their catalog SHA-256 on both entries. No new client was
  released. Existing unsigned Apple labels and source/run/attempt were retained.
- A concurrent campaign deployment changed production to
  `1.6.0+gb8d718d80a40d97786fae7383d0460aee376dfe2`. Its live Caddy changes and
  dashboard release directory
  `b8d718d80a40d97786fae7383d0460aee376dfe2-48622174084-1` were preserved.
  Dashboard index SHA-256 is
  `b4affb8c7e7c40ea6be23248e1f2bf992584aeb5949a6675a4db0838549c2de4`;
  `/build-identity.json` returns 404, so the directory is the observed build
  coordinate, not an asserted identity endpoint. The combined availability UI
  is not yet published. Protected JSON monitoring is running on A/B.
- Current website 1.0.15 remains on the existing private origins, preserving
  source `f580c7db7ca0964f80b563d4adf8d5ae6cb113e8`, run `48553930660`/1 and
  its actual `preview/not-published` identity labels. The stale C archive did
  not replace it.
- Backup `20261210T190051Z-dc55f77b`, created 19:00:59, restored at 19:08:03:
  schema `0061_message_campaigns`, 54 public tables, Valkey PING/4 keys, 15.47 s.
  Disposable containers had no network or application/provider execution.
  Encrypted files were hash-verified outside A/B on the owner workstation at
  19:09:51. See `ab-c-restore-evidence.json`. Scheduled independent retention
  remains unfinished.
- Common apex/API TTL was lowered from 600 to 60 at 19:08:41 without changing
  the old IP. After waiting the original TTL, the records switched to A at
  **19:18:58**. All four authoritative servers agreed on A by **19:33:27**;
  external recursive and ordinary HTTPS checks passed by 19:34:04. The observed
  first authoritative convergence took about **14 minutes 29 seconds**, despite
  TTL 60. `www` mirrors apex in Timeweb; no invented separate record was changed.
  NS, mail records and unrelated subdomains were preserved.
- A/B DNS controller timers were enabled, using one etcd lease and independent
  front-host observations. C's unused controller credentials were removed after
  its connection to the independent observer timed out; its timer stayed disabled.
- A controlled **observer-only** drill began at **19:34:14**. A returned 503 only
  for marked `/ready` probes from the two controllers and independent observer.
  Normal user readiness remained 200. A's controller timer was stopped for the
  drill, leaving B to decide. B recorded the switch at **19:35:17**, and provider
  readback completed at **19:35:18**: both common records pointed to B. This is
  about 64 seconds to provider confirmation, not DNS convergence or physical-node
  recovery. A safety restore timer was prepared before injection. At **19:38:41**
  the exact injected rule was removed from the latest configuration, preserving
  parallel changes, and A's controller timer restarted. Both local and independent
  observers then reported A/B healthy; there was no automatic return to A.
  At 19:38:50 three authoritative servers advertised B, while ns3 still advertised
  A. Both entries served healthy ordinary HTTPS during propagation. Later
  convergence evidence belongs in the PR live ledger.

No PostgreSQL role change, physical-node outage, real OTP/payment callback or
released-client acceptance is implied by the DNS drill. Full A/B/C failure and
partition tests remain separate gates. SMTP still requires the front relay;
backend mail uses its existing private tunnel. The `TunnelSMTP` fallback in the
monitoring incident sender is not a backend OTP failover implementation.

The inventory now marks direct client-to-A/B routes active and legacy HTTP routes
as compatibility paths; cross-node origins represent forwarding to whichever
guard authorizes writes, not a proxy cycle. Common DNS selects an entry dynamically
and must not be interpreted as a fixed PostgreSQL primary assignment. Keep old
front/C routes, data and contracts until observation/cleanup is separately accepted.
