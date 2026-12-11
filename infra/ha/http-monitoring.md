# Primary and reserve HTTP monitoring

## Scope and release boundary

Тестовый контур: running candidate origin/edge collectors and dashboard **0.19.0**
source (approved from 0.18.1). Продакшен: UI and regular snapshot delivery are published;
application/data cutover remains pending. Backend **1.2.0**,
clients and business schema are unchanged. This is part of the already approved
HA migration, not a new backend release or an implicit application mirror.

`sites/fleet-dashboard/src/BackendAvailability.tsx` adds
`/dashboard/backend-availability`. The protected GET endpoint
`/dashboard/api/backend-availability` reads only
`/etc/caddy/dashboard/ha-monitoring/availability.json` through the existing Caddy
dashboard authentication. The file is outside the public asset root, responses
are private/no-store and other methods do not mutate it. A missing file produces
unavailable evidence, not a healthy fallback. Existing reports retain their URLs.

## Meaning of the chart

Each node has 168 UTC hourly slots, displayed in fixed GMT+3. Website and application
API observations are independent, as are real requests and synthetic probes.
Clicking an hour shows successes, failures, rejected requests and mean/maximum
latency. The current hour is explicitly unfinished. Gaps are never interpolated
or backfilled as successful. No observations on an idle reserve means unknown.

For real requests, 2xx/3xx are successful, 5xx failed and 4xx displayed separately.
The percentage is `ok / (ok + failed)`, weighted by actual counts across hours.
It measures observed request success, not a time-based SLA or proof of a complete
client workflow. Failed requests that never reached an origin cannot appear in
that origin's access log; independent probes provide separate outage evidence.

`http_probe.py` checks the actual HTTPS origin through its private WireGuard IP,
retaining the public hostname for SNI and certificate validation. API success
requires HTTP 200 and `/ready` reporting both PostgreSQL and Valkey ready; website
success requires HTTP 200 and PrettyLisaVPN HTML. Redirects, wrong content, TLS
errors and transport failures fail the probe. Body size and socket waits are
bounded. No OTP, payment, account mutation or support message is sent.

HTTP evidence alone cannot establish the authoritative writer, replication lag,
backup validity or whether automatic failover is enabled. The edge joins current
candidate coordinator/readiness and independently verified offsite-backup evidence.
Replication lag comes from Patroni cluster observations for the actual replica; unknown values remain null. Automatic-failover certification remains UNKNOWN. Backend versions
come from each active origin's actual `/version`, never package manifests.
The dashboard expires current-state evidence after 120 seconds and retains only
historical counts on stale snapshots or fetch errors.

## Storage and privacy

`templates/http-observations.caddy.j2` assigns a fixed node/service identity at
each origin and removes the whole request, response headers, user ID and error
details **before** writing JSON. Only technical response fields remain. There is
no client IP, URL, query, cookie, authorization value, body or browsing history in
these observations. Direct probes from the observer's private address without
X-Forwarded-For are excluded from actual-request logs; the edge must always set
that header for actual forwarded traffic. Probes write their own technical result.

`http_history.py` validates bounded technical fields, aggregates them in a private
SQLite operational database and atomically publishes a JSON snapshot. This is
not a business-data database and needs no Alembic migration. Aggregate and cursor
updates commit together. Inode plus first-record identity avoids duplicate counts
after restart or rename rotation; incomplete records wait for completion and
malformed records are discarded without persistence. Keep local logs available
until ingested and use rename rotation, not copy/truncate. Compression is disabled
so rolled logs retain their inode and remain readable by the cursor collector;
see [Caddy file logging](https://caddyserver.com/docs/caddyfile/directives/log).
Hourly aggregate retention is seven days; log retention is also bounded by size.

Run aggregation against logs on their owning host. Do not repeatedly copy raw
logs to new inodes and count them again. A future edge publisher must replace each
node/source's authoritative hourly aggregate, not sum repeated snapshots. Losing
a node must not erase already published history or turn old data into fresh data.

## Validation and remaining integration

Local dashboard tests cover route parsing, counts, source/service isolation, gaps,
staleness and malformed input; TypeScript and Vite build pass. Browser fixture
inspection covers the narrow layout, source/service selection, hour details and
expired-current-state warning. Synthetic fixture data is not production evidence.
Python tests cover ingestion restart/rotation, partial lines, retention, privacy,
TLS identity and semantic response checks. Ruff and strict mypy cover the collector
and probes. `test_http_route.py` uses disposable network-isolated Caddy containers
to test route authentication, method/path boundaries and privacy at actual log
encoding; it runs in the Fleet dashboard workflow. CI evidence and final product
SHA are recorded on PR #148 after the last push, without manufacturing a deploy SHA.

The accepted application image and private HTTPS origins are now installed, and
systemd services collect and atomically publish merged snapshots on the edge.
The leader API/website and reserve website pass real HTTPS semantic probes; reserve
API is inactive and returns 502 until promoted. Candidate evidence is explicitly
labelled `deployment_phase: rehearsal`. Monitoring-only SSH snapshot consumption
and dashboard 0.19.0 are now deployed on the existing production dashboard.
Exact build, served assets, encrypted restore, ingress and SMTP acceptance are
recorded in [operations evidence](operations-evidence.md).

Before production cutover, finish the remaining acceptance gates and verify the ordinary public route,
including authentication, stale/unreachable origins, no duplicate probe counts
and no private fields. The published page currently presents candidate evidence;
it does not establish production failover readiness.

SMTP alerts to help@prettylisavpn.com, durable incident events and the dashboard
publisher are running. The final real-application whole-primary outage test remains
part of [HA acceptance](README.md#owner-requested-final-application-acceptance).
The denied fault tests are not rerun or moved into CI by this monitoring change.

## Corrected standby accounting (same dashboard 0.19.0 task)

The default source is actual requests. The page labels candidate hosts as the
rehearsal pair, explicitly says they do not yet serve ordinary production traffic,
and explains both source choices and both service choices in an expandable help.
Day markers align with real GMT+3 midnight boundaries, including today's date.

A synthetic API 502 is recorded separately as `standby` only when a fresh
(maximum 20 seconds) origin observation confirms STANDBY, running/unpaused
PostgreSQL replication and an established Valkey replica link to the peer.
It is neither HTTP success nor failure. Real-request 502s, transport failures,
website failures, 503s, stale evidence and unhealthy replication retain their
failure classification. Current standby role never recolors previous hours.
SQLite migration preserves all previous failed counts and publishes the start
time of separate role accounting. Waiting hours are purple, empty hours gray.
A waiting card shows its current role and replication condition separately from
the historical request ratio. /ready success does not certify outage recovery.

Collector rollout at 18:26 UTC on 2026-11-28 confirmed healthy Netcup replication
and new standby counters while retaining the earlier failures. Later observation
also supplies Patroni's measured replica lag rather than filling unknown with zero.
The build/publication SHA and final CI audit for this correction are recorded on
PR #148; earlier dashboard artifact evidence remains historical.

## Production scope and transport

The production collector uses `--phase production --transport wireguard` and
requires PRODUCTION_DATA with no REHEARSAL_ONLY marker on every participating
host. It stores `requests.production.sqlite`, `probes.production.sqlite` and
`origins.production.json`; the rehearsal files remain intact. SQLite metadata
binds each history to its phase. Existing populated, unlabelled databases are
accepted only as rehearsal. Remote observations and incident baselines/events
are also phase-separated; switching scope cannot manufacture a failover event.

The production origin template binds only the WireGuard address: API on 18092,
static website on 18093. The observer can dial only the two fixed private
addresses and these ports. WireGuard supplies authenticated encryption; public
HTTPS still uses the independent edge's existing automatic TLS configuration.
Website health is independent of the API writer role. API routing requires
fresh ownership/readiness through /_ha/ready. Neither route retries mutations.
Only the accepted public website's file-server handler moves to port 18093;
download/dashboard/authentication routes remain unchanged on the edge.

Render `ha_http_log_directory=/var/log/prettylisavpn-ha/production` for production
origins. The production collector reads only that directory; synthetic logs
cannot inflate working-traffic counters. Mount the accepted static website at
/srv/website read-only. Preserve the source artifact identity and refresh it
against the final accepted production release before cutover.

A reachable standby with broken/unconfirmed PostgreSQL or Valkey replication
now produces NODE_UNAVAILABLE after three observations. A previously verified
offsite copy whose verification is older than ten minutes is FAILED, rather than
silently becoming UNKNOWN. This detects stopped copy jobs without asserting that
an unverified file is a usable backup. Unknown initial production backup state
must be resolved by a verified production backup before opening traffic.

On 2026-11-28 these phase-safe collectors were installed on all three hosts.
Production systemd definitions are staged in production-monitor-staged/monitor.service;
production origins/public ingress were validated with the pinned Caddy image and
network disabled. Their profiles remain awaiting-verified-cutover with restart=no.
That preparation was superseded by the 2026-11-29 production cutover. All three
collectors now publish production-scoped evidence; the edge unit explicitly uses
`--auto-failover enabled`. This is a deployment setting, separate from current
node/replica health; an unspecified setting remains unknown. The CLI rejects this
setting outside the production edge. To render the production edge unit, use
`ha_monitor_phase=production`, `ha_monitor_transport=wireguard` and
`ha_auto_failover=enabled`; omit the last option for origins.
Real site/API observations, whole-host failover and SMTP-accepted incident
notifications are recorded in [operations-evidence.md](operations-evidence.md).
# Paired observation preparation

See [A/B/C handoff](../../docs/ab-c-migration.md) for optional topology observations,
local snapshot publication and paired systemd templates. They are not deployed.
The existing `/dashboard/backend-availability` route and authentication remain.
Seed existing histories independently before enabling A/B observers; never add
the same snapshot twice. Missing or expired observations remain unknown.
