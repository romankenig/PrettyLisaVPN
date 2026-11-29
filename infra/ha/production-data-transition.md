# Working-data transition: executed 2026-11-29

Scope: Тестовый контур and Продакшен, continuing the authorized HA task.
Backend 1.2.0, dashboard 0.19.0 and clients remain unchanged. This is a migration
handoff. The final freeze/import, verification, public cutover and server-side
whole-primary shutdown are complete; [current evidence](operations-evidence.md)
records timestamps, identities, recovery and remaining native-client limits.
The sequence below retains the reviewed pre-cutover plan for operational context;
do not rerun it against the live dataset.

## Historical source audit and destination preparation

- Existing production 95.140.152.42 and shared test 5.129.211.150 still use the
  same managed PostgreSQL and Valkey. Both environments include live providers.
  Neither can remain an independent writer during a consistent final transfer.
- Read-only source audit found PostgreSQL 17.12, schema
  0060_device_version_history, only plpgsql and approximately 306 MB of data.
  Recheck these values at the final freeze; they are point-in-time evidence.
- On 2026-11-28 at approximately 19:00 UTC, a read-only probe through the current
  production application's existing private Valkey connection confirmed SCAN,
  PTTL and DUMP permissions. DUMP/PTTL used a fixed nonexistent diagnostic key;
  no customer value or key name was output. DBSIZE was zero at that instant.
  This does not justify dropping keys created before the final transfer.
- The existing application container has no pg_dump binary. Prepare a PostgreSQL
  17 client on an approved migration host and a temporary encrypted path to the
  managed private endpoint before any freeze. Do not expose the managed endpoint
  publicly or make the old server a permanent dependency of the new deployment.
- Destination: Timeweb 72.56.83.148 and Netcup 62.83.149.83, PostgreSQL 17.12 and
  Valkey 8.1.3, independent quorum on 130.0.234.51. They currently contain only
  ha_rehearsal_app. A final import targets ha_production_app with application role
  ha_app. Never relabel the synthetic database as the production dataset.

## Cutover gates and sequence

1. The owner-reported restriction removal was confirmed by actual execution on
   2026-11-29: graceful leader loss, watchdog reboot, replica recovery, application
   activation and authenticated session/refresh continuity passed in the synthetic
   contour. Preserve the measured evidence and complete remaining acceptance;
   configuration alone is not proof. Restore access to shared test VPS
   5.129.211.150 and verify mail/shared-data connectivity before the final freeze.
2. Revalidate the accepted production image/settings, all nine fleet connections,
   source schema/extensions/encoding/ownership, destination capacity, quorum,
   replication and fresh restorable offsite backup. Refresh staged website,
   downloads and certificates from the final accepted source. Keep all staged
   production application profiles inactive while checking prerequisites.
3. Inventory and fence every writer in both old environments: API, fleet,
   analytics, billing/support/background operations, callbacks and administrative
   tools. Define temporary public maintenance behavior and verify that callbacks
   cannot be acknowledged and lost. Capture the freeze boundary only after
   confirming no old writer can commit. Do not infer a freeze from a DNS change.
4. Export a consistent custom-format PostgreSQL 17 dump through the encrypted
   migration path. Encrypt any retained dump, checksum the encrypted artifact and
   record source revision and capture time. Restore with explicit owner/grants
   into the empty destination production database; avoid importing managed
   superuser/host-specific roles. Verify schema, per-table counts, constraints,
   sequence positions and critical billing/session/DEMO identifiers privately.
5. Inventory Valkey again under the same freeze. If it remains empty, record
   that fact and verify an empty destination. Otherwise use binary-safe SCAN/DUMP
   export with atomic per-key expiry capture and absolute expiry on restore;
   preserve persistent keys and skip keys already expired at import time. Do not
   restart relative TTLs, recreate expired locks, log keys/values or assume the
   earlier empty observation remains true. `cache_transfer.py` now provides the
   bounded binary-safe export/import core, verified against isolated Valkey 8.1.3.
   The migration runner must check source/destination clocks with `check_clocks`,
   call `export_cache` only under the verified write freeze, pipe its sensitive
   payload directly into authenticated encryption and authenticate the complete
   payload before `restore_cache`. The source supports the required EVAL_RO,
   DUMP and PEXPIRETIME read-only script. Limits are 100,000 scanned unique keys
   and 32 MiB serialized payload; exceeding either aborts export without mutation.
   Restore rejects a replica/nonempty destination and validates every record
   before writing; it never uses FLUSH or REPLACE. A partial restore failure must
   leave the destination fenced for explicit recovery. This core does not itself
   freeze writers, create an encrypted transport or authorize production activation.
6. Wait for Netcup PostgreSQL/Valkey catch-up and verify the imported production
   state on the replica. Keep former managed data intact and fenced. Switch
   the exclusive scope markers on all three hosts as part of the reviewed
   transition, install the staged production backup and monitor definitions,
   and verify a new encrypted production backup on the other provider.
7. Install the staged accepted application bundle as the guard-managed bundle.
   Preserve payment idempotency keys, OTP/session/signing secrets and server-side
   device identities. Open only the authoritative writer's API and workers.
   Update the shared test environment to its already verified independent
   data tunnels; retain its accepted application build and live settings.
8. Activate the private production origins and independent public edge with
   existing authentication/TLS/routes. Validate the unchanged public domains and
   ordinary published applications, then perform the owner's final whole-primary
   outage acceptance. Record actual recovery time, current writer, replica rejoin,
   dashboard/email events and data continuity. Keep automatic preferred failback
   disabled. Merge the open PRs only after the complete task passes acceptance.

## Rollback boundary

Before any new production writes, the still-fenced original data can be retained
as the rollback source. After new writes, the old dataset is stale: a DNS switch
back is not rollback. Freeze and reconcile/transfer the new authoritative state
before returning writers to it. Never let both datasets accept writes.

The preparation was subsequently followed by the verified working-data transfer,
exclusive marker switch, production activation and public cutover. Current writer
is Netcup after the real whole-Timeweb shutdown test. Source managed data remains
fenced; after new HA writes it is not a rollback target. Exact runtime evidence is
in [operations-evidence.md](operations-evidence.md).
