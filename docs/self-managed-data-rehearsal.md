# Self-managed data: isolated migration rehearsal

## Scope and placement

**Тестовый контур.** Backend and client versions: **version unchanged**. This
infrastructure task does not change application code, schema definitions, public
DNS, production endpoints or live payment/support configuration. Production
migration requires the owner's separate approval. No support request is needed.

The owner's later approval of self-managed databases supersedes the earlier
shared-database-only design in [production-standby.md](production-standby.md).
The old production mirror remains installed and inactive. No gateway was ordered.

| Role in the proposed production placement | New host | Resources | Approved recurring price |
| --- | --- | --- | --- |
| PostgreSQL / Valkey primary | Timeweb Amsterdam `72.56.83.148`, server `9713565` | Debian 13, 2 CPU, 4 GB, 50 GB NVMe | 3,840 RUB/month including IPv4 |
| Independent PostgreSQL / Valkey replica | Netcup Nuremberg `62.83.149.83`, SCP `997557` | Debian 13, 4 vCPU, 8 GB, 128 GB | EUR 16.11/month, monthly term/billing, no setup fee |

Prices are the confirmed orders, not guarantees about future provider pricing.
Existing backend/proxy hosts and their existing costs are separate. The Netcup
data server is distinct from the older idle `62.83.148.70` backend standby.
The Netcup order has automatic renewal and the accepted 31-day cancellation notice.

## Rehearsal architecture

- Two independent, empty installations; only generated test records are admitted.
  No production database dump or live Valkey keyspace has been copied.
- PostgreSQL 17.12 physical streaming replication with a dedicated replication
  role, SCRAM authentication, checksums and a bounded 1 GB replication slot.
- Valkey 8.1.3 with AOF `everysec`, RDB snapshots, no eviction, a dedicated
  replication ACL and a read-only replica. Stale replica reads are disabled.
- Dedicated WireGuard interface `wg-data`: `10.77.28.1/32` and
  `10.77.28.2/32`, UDP 51828. Only the peer's /32 is routed. No NAT, default route,
  VPN customer traffic or existing VPN-node configuration is involved.
- Database processes bind only loopback and their WireGuard IP: PostgreSQL
  55432 and Valkey 56379. Docker host networking avoids published-port firewall
  exceptions. Public IPv4 database ports are probed from outside during the drill.
- Pinned SSH host keys, key-only SSH administration and generated rehearsal-only
  credentials. Root-only host configuration directories; no secrets in Git or CI.
- Docker waits for the tunnel on reboot. Database containers have bounded memory
  and logs. `vm.overcommit_memory=1` supports Valkey fork-based persistence.

Pinned images used in the rehearsal:

```text
postgres@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7
valkey/valkey@sha256:fea8b3e67b15729d4bb70589eb03367bab9ad1ee89c876f54327fc7c6e618571
```

Replication is asynchronous. A provider outage can lose writes not yet received
by the replica; neither a healthy connection nor Valkey `WAIT` promises zero loss.
An exhausted PostgreSQL slot budget requires reseeding the replica. Replication
does not protect against accidental deletion, corruption replicated from the
primary or compromise of both nodes. Separate retained offsite backups and alert
delivery are required before production cutover.

## Reproducible installation and checks

Use a trusted Linux Ansible controller and a private inventory based on
`infra/data-rehearsal/inventory.example.ini`. Keep SSH host-key checking enabled.
The protected vars file contains `rehearsal_only: true`, the two immutable image
references (`postgres_image`, `valkey_image`), independent 64-hex passwords
(`rehearsal_postgres_password`, `rehearsal_valkey_password`,
`rehearsal_postgres_replication_password`, `rehearsal_valkey_replication_password`)
and `rehearsal_wireguard` keyed by inventory hostname, each with `private` and
`public` base64 keys. Do not reuse any live credential.

```sh
ansible-playbook -i /secure/rehearsal.ini infra/data-rehearsal/pair.yml \
  -e @/secure/rehearsal-vars.json
python infra/data-rehearsal/verify.py \
  --primary 72.56.83.148 --replica 62.83.149.83 \
  --key /secure/admin-key --known-hosts /secure/known-hosts
```

The controller checks the synthetic-data marker and expected containers before
mutating anything. It rejects the existing production, shared test, edge and old
standby addresses. It tests real replication, replica write rejection, a link
partition with no promotion, catch-up, PostgreSQL dump/restore and Valkey restart.
Test dumps remain in the root-only `backups` directory. There is no scheduled
backup/retention system or production monitoring claim.

The explicit `--promote` drill first disables restart and stops the synthetic
primary, verifies it has no running services, then promotes the replica and
checks writes. Both nodes receive `FENCED_OR_PROMOTED`; Ansible refuses later
deployment until authority has been reconciled. This is a controlled test with a
reachable old primary, **not an automatic failure detector or distributed fencing
implementation**. Its measured promotion time excludes detection, fencing, API
startup and client rerouting. Never interpret it as a production RTO guarantee.

`reset-drill.yml` is exclusively a synthetic-test reset, not production failback.
It requires both drill fences, verifies the old primary is stopped, stops Netcup,
archives its two cleanly stopped volumes without deleting them, and reseeds empty
replica volumes from the original primary. Promoted test-only writes are retained
in those archives, but are not merged into the original primary. Never run this
against actual customer data; remove the synthetic marker before any separately
approved production-data import.

```sh
ansible-playbook -i /secure/rehearsal.ini infra/data-rehearsal/reset-drill.yml \
  -e @/secure/rehearsal-vars.json -e rehearsal_reset_after_drill=true
```

## Production transition to review separately

1. Inventory every writer: primary API, existing shared test API, fleet and
   analytics workers, support/billing/renewal jobs, provider callbacks and tools.
   The existing test API currently shares live storage; stopping only the primary
   API cannot freeze writes. Preserve payment idempotency identifiers and pending
   outcomes; never generate replacement charges during retry/recovery.
2. Add production-sized database configuration, restricted application roles,
   encrypted access from authorized backend hosts, offsite backups with restore
   evidence, disk/lag/slot monitoring and delivered alerts. Size against actual
   workload; rehearsal's 768 MB/256 MB container limits are not production sizing.
3. Audit source extensions, roles, ownership, sequences, encoding and schema.
   The managed PostgreSQL account cannot run physical replication; the observed
   Valkey account cannot run replication handshakes. Do not assume an online
   replica can be attached to either current managed service.
4. During an approved write freeze, stop all writers and take an encrypted,
   consistent PostgreSQL dump. Restore and validate schema, counts, sequences,
   grants and critical billing/session records. Seed Netcup from the new primary,
   then measure catch-up. Keep the old managed database intact and fenced.
5. Treat Valkey as ephemeral state, but do not silently discard live locks, OTP
   attempts or rate limits. Approve a drain/expiry or supported export/import
   procedure after checking current key types and TTL semantics. Preserve stable
   session/OTP secrets where compatibility requires them.
6. Apply connection changes to every authorized writer; verify authenticated
   requests, session refresh, support/billing recovery and readiness before opening
   traffic. Production DNS/proxy cutover is a separate action. Existing edge
   `130.0.234.51` remains a single ingress dependency unless redesigned.
7. Approve the data-failover model separately. Automatic promotion needs reliable
   fencing and independent authority/quorum; inability to reach Timeweb alone is
   insufficient evidence that its writer stopped. Do not enable automatic failback.
8. Before the first write on new storage, rollback may use the still-fenced old
   storage. After new writes, freeze again and reconcile/transfer the new state;
   switching endpoints back to a stale database is not a valid rollback.

## Evidence and handoff

Observed on 2026-11-28: both orders provisioned and key-based access verified.
Real verification passed replication, write rejection, partition/catch-up,
PostgreSQL restore, Valkey persistence and fresh replication connections after
restarting the replica. The partition drill initially exposed a missing peer route
after link-up; the controller now explicitly restores it and checks a fresh
connection. Base-backup configuration no longer overrides the reviewed connection
timeout. Reapplying Ansible before promotion reported `changed=0` on both hosts.

Controlled promotion after stopping/fencing the original primary passed in 7.266
seconds (not full RTO). Netcup's promoted databases were restarted and its
WireGuard channel to Timeweb disabled during application acceptance: all 17
existing OTP/session integration tests passed in 11.89 seconds. The same tests on
Timeweb passed in 9.82 seconds. They ran backend 1.2.0 source with Python 3.13.15
and frozen `uv.lock` dependencies, real PostgreSQL/Valkey, captured test emails and
live billing disabled. All migrations through 0060 were applied only to the
synthetic `rehearsal_app` database. This is source integration acceptance, not
deployment of the existing release image, public HTTPS or real-client acceptance.

The additional Windows-to-database SSH test produced a concurrent-login
`TimeoutError` (16/17 passed); the isolated retry with frozen dependencies
confirmed an asyncpg command timeout. The application retains its existing
two-second database-command timeout. Both server-local runs passed all 17 without
relaxing it. This exposes a latency/lock-duration boundary: validate the eventual
backend-to-database placement under contention before cutover; do not treat a
long-distance administrator tunnel as equivalent to that placement or silently
increase production timeouts as part of this infrastructure change.

Final topology, controller checks, infrastructure HEAD and every CI run/job are
recorded in the task PR after the final push. No production deployment is implied.

After the drill, the promoted Netcup PostgreSQL/Valkey volumes were retained under
its root-only `backups/promoted-*` paths and the original Timeweb-primary /
Netcup-replica topology was reseeded. A final full non-promotion drill passed,
including fresh replication connections. The final Ansible replay reported
`changed=0` on both hosts. Controller validation passed 7 guard tests, the 15
existing standby tests, Ruff, strict mypy, Ansible syntax and actionlint. Systemd
definitions were checked on the new Debian host with Docker installed (WSL lacks
the Docker service). Existing production and shared-test HTTPS `/ready` returned
200 using normal certificate validation.

Application source baseline is `5d660fb5b22b30893b8ffe2b0748af8f813ca279`, backend
1.2.0, schema `0060_device_version_history`. Infrastructure HEAD is distinct from
that application source/build identity. No application image rebuild, release
tag or production deployment is part of this infrastructure change.

Primary documentation:
[PostgreSQL base backups](https://www.postgresql.org/docs/17/app-pgbasebackup.html),
[PostgreSQL failover](https://www.postgresql.org/docs/17/warm-standby-failover.html),
[Valkey replication](https://valkey.io/topics/replication/).
