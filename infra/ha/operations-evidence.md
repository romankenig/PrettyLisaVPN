# Candidate operations evidence — 2026-11-28

Тестовый контур: the new HA data/application hosts still contain synthetic data.
Продакшен: dashboard 0.19.0 and its read-only monitoring consumer are deployed;
production API/data/DNS remain on the previously accepted system. Backend 1.2.0
and clients are unchanged. This does not certify automatic failover or a cutover.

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

## Remaining acceptance gates

The execution tool previously rejected isolated database/fencing fault tests with
`blocked by policy`; the source of the policy is not identified. They have not
been rerun or moved to another mechanism. Automatic failover, watchdog fencing,
whole-primary shutdown and ordinary published-client recovery remain unverified.

Still required: production worker/artifact and deployment-scope configuration,
independent shared-test data connectivity, production TLS renewal and ingress,
final freeze/import/validation of existing real data, then authorized cutover and
the owner's whole-primary application acceptance. Merge all open project PRs,
resolving conflicts and checking every workflow, only after this task is finished
as the owner requested. No PR merge is claimed here.

Infrastructure source HEAD and its final workflow/job audit are recorded on
[PR #148](https://github.com/romankenig/PrettyLisaVPN/pull/148) after the final push.
The published dashboard build above remains distinct from that infrastructure HEAD.
