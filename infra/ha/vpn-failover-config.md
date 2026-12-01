# VPN verification after HA takeover

Scope: Продакшен, both Timeweb and Netcup; owner requested unchanged versions.
Backend remains 1.2.0, runtime
`1.2.0+g9010a3886576c5d882bc0ae216a3bba35d853371`, original build
46121056523/1, image
`sha256:c20374050abaa707d5aee033c68123210c33483ee9227b26c1eca57be429cd50`.
Android remains 1.0.4/code79, installed source
`f0080b1a35353b5e6405bbf421ebd4d5b39d51fa`. No application rebuild, schema,
API contract, client publication or artifact substitution is required.

## Incident and immediate recovery

On 2026-11-30 Timeweb was authoritative, but its backend container retained
`FORWARDED_ALLOW_IPS=127.0.0.1`. Both saved Compose files already contained the
approved explicit proxy addresses. Netcup's stopped container was current.
The ownership guard used `up --no-recreate`, so takeover restarted the old
Timeweb container and ignored the corrected environment.

The physical Samsung SM-S731B (Android 17) received successful VPN admission but
failed connection verification, including WireGuard relay `EGRESS_MISMATCH`.
The installed Uvicorn middleware reproduced the wrong observed IP (the private
edge instead of the VPN egress) with the running environment. A healthy backend
readiness endpoint did not establish VPN probe correctness.

At 11:50:13 UTC the active backend was recreated from its approved Compose file,
preserving the exact image and version. The phone connected through AmneziaWG
in its existing selected-services mode at 11:54:19 UTC. PostgreSQL confirmed
`READY`, a new `verified_at`, and subsequent heartbeats for that phone's lease.
This verifies the initial repair, not the later guard deployment or failover.

## Recurrence prevention

The guard obtains service hashes from `docker compose config --hash '*'` and
compares them to each container's Compose configuration label. Missing/stale
hashes cannot count as current or healthy. Before activation, Compose reconciles
the approved services with `--no-build --pull never --no-deps`; it may recreate
stale containers but cannot build or download an unrelated application image.
Readiness still requires the resulting current containers, backend health, the
startup grace period and primary authority before and after the operation.
Errors still close writers; no primary election or fencing rule is relaxed.
Only hashes/state/labels are inspected, not rendered secrets or health-log bodies.

Unit tests cover stale/missing hashes, malformed/incomplete configuration,
unsuccessful reconciliation and loss of authority. The isolated Docker CI test
creates a real old container, updates its environment, and verifies recreation
both after stop and while running, correct effective settings, readiness and
idempotent subsequent checks. The test does not access production data.

## Deployment and acceptance

Use `guard-update.yml` with `ha_phase=production`, first limited to the verified
standby. It updates only the guard, retains a rollback copy and uses the existing
service/fencing configuration. Verify replication and readiness before a planned
Patroni switchover; update the former primary while it is standby. Check actual
container hashes/settings and a new authenticated VPN connection on the phone
on each active host, then restore the intended primary. Do not bootstrap data,
copy application secrets between hosts, or change a database leader manually.

The production guard and saved application settings must be validated together
after future configuration changes; restarting a container alone does not load
changed environment variables. Deploying the guard is not evidence of a
successful takeover. Exact infrastructure HEAD, all CI runs/jobs, deployed guard
hashes, actual takeover results and phone acceptance belong to the task PR.
The infrastructure source SHA is distinct from the unchanged application build.
