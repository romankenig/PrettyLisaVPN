# Backend 1.4.1 production deployment

## Scope

Продакшен, owner-authorized on 2026-12-05: runtime backend 1.4.0 → 1.4.1 on both
HA application hosts. Source is already 1.4.1; this follow-up changes deployment
and documentation only (`version unchanged` in source). Chrome remains 1.0.0.
No client, website, schema, testing-environment or Kaspersky change. The retired
95.140.152.42 and legacy backend deploy flag were not used.

## Actual product/build identity

- Previous runtime: `1.4.0+g2db4e04c5bfd2cbe5cd615bcab5ef6ce73076ff5`.
- New runtime: `1.4.1+g8addb8d0599eeeb2e22a16d12e921b019afb52d3`.
- Product/build SHA: `8addb8d0599eeeb2e22a16d12e921b019afb52d3`.
- [Successful main Backend run 47511650358, attempt 1](https://github.com/romankenig/PrettyLisaVPN/actions/runs/47511650358).
- Artifact: `verified-backend-8addb8d0599eeeb2e22a16d12e921b019afb52d3-47511650358-1`.
- Archive: 75,677,905 bytes; SHA256 `279b30266967bd0f461d6e9857a38ad86edd42c0d6a5f43ece336b87b2fb6d88`.
- CI OCI index: `sha256:7e078eb5ea08eec8cfca3f5faf982af434596ce6a4e4a7481faf6e3c7ac0d27c`.
- Loaded Linux/amd64 config/image on both hosts:
  `sha256:a65dea9047ef063053471d60bc71b0f1f4b660cb2e97ee2355f3c3897bfc732f`.

Verified index → platform manifest → config, all 11 loaded filesystem layers,
and source configuration. Different index/config digests are image-format
identities, not a rebuild. CI export metadata uses the preview channel;
production runtime uses the established release-channel convention, preserving
original SHA/run/attempt. The backend tree equals test source
`5f81588107516eafd0f5535773c4a6a1f3359198`; the real main artifact above was deployed.

## Rollout and verification

Live roles were Timeweb `72.56.83.148` (`10.77.29.1`) primary, Netcup
`62.83.149.83` (`10.77.29.2`) synchronous replica, timeline 10. The prior README
roles were stale. Always query Patroni again before future operations.

1. Verified production markers, active HA-guard, retained old image and fresh
   encrypted production backup (Timeweb, `2026-12-05T12:00:21.000Z`).
2. Independently verified the archive on both hosts and locally; loaded the
   identical image. Saved private Compose backups and validated candidates.
3. Changed only image and `APPLICATION_VERSION` for `backend`, `fleet-worker`
   and `product-analytics`; compared all other configuration unchanged.
4. Recreated Netcup containers in stopped state. No replica writers started.
5. Atomically replaced Timeweb Compose; the existing HA-guard reconciled active
   services. Backend became healthy and both workers run the verified new image.

After deployment, both hosts' three container definitions have the new image and
version. Timeweb services run; Netcup services remain stopped. Roles and timeline
are unchanged; replication remains streaming/synchronous, with received and
replayed positions matching at observation time. No leader switch was performed.

Public `/health`, `/ready`, `/version` return 200, PostgreSQL/Valkey ready and the
exact runtime above. Unauthenticated `/me` returns 401 `authentication_required`.
Read-only checks inside the deployed container against production PostgreSQL
confirmed one query each for joined auth lookup and VPN principal validation;
nonexistent UUID identities are rejected, with no application-data writes.
Database revision stays `0060_device_version_history`; no migration was run.

Test runtime remains `1.4.1-dev.47318794749+g5f81588107516eafd0f5535773c4a6a1f3359198`.
The published Chrome entry equals the previously verified 1.0.0 entry, including
ZIP SHA256 `86beb4c3b120cf979e698e21a2e30663860bf8caa632f974b901137d4e0959a0`.
A local public-catalog connection attempt timed out; a bounded retry succeeded.
No network/Kaspersky change was made to obtain that result.

All 22 Actions runs/jobs/checks/suites for the actual product SHA succeeded,
including Backend unit/integration/migration/container checks; see the
[complete build-source audit](https://github.com/romankenig/PrettyLisaVPN/pull/179).
This handoff commit is not a new binary build. Its own branch/merge CI and final
HEAD are recorded separately in the deployment PR. No production latency
benchmark, new live VPN session or failover drill is claimed. Responsiveness can
be checked in existing Chrome 1.0.0 without installing another client build.

## Retained rollback

Each host retains private previous Compose at
`/opt/prettylisavpn-ha/app/rollback-backend141-47511650358-1/compose.yaml`, and old
image `sha256:f82e4d6a10870da97b3c42b895400d8ed7ebc1c06d2d684f990945cfe69afc70`.
Deployment identity is in `app/backend141-identity.json`; verified artifacts
are under `releases/backend141-47511650358-1` on both hosts.

For an authorized rollback, re-read live roles, restore retained Compose
atomically, recreate only inactive replica containers and let the HA-guard
reconcile active writers. Verify old version/readiness and synchronous
replication. Do not restore or downgrade the database: no schema changed.
Rollback inputs were verified; actual rollback/failover was not exercised.
