# HA candidate bootstrap — production migration incomplete

**Тестовый контур:** synthetic infrastructure on new Timeweb `72.56.83.148`
and Netcup `62.83.149.83`; existing `130.0.234.51` participates in the private
authority only. These playbooks do not change the live production API, shared
test application, DNS, application workers or managed databases.

**Продакшен:** cutover and automatic failover were authorized by the owner, but
have **not** been performed. Infrastructure is `version unchanged`; backend
remains 1.2.0. Dashboard 0.19.0 was approved, but its HA panel is not implemented
by this bootstrap. Email alerts to `help@prettylisavpn.com` are also still pending.

## Implemented boundary

- Full-mesh WireGuard on UDP 51829, private addresses `10.77.29.1`–`.3`.
- Three etcd 3.7.4 members with mutual TLS for both clients and peers. Each host
  receives only its own leaf key/certificate and the public CA certificate.
- PostgreSQL 17.12 with Patroni 4.1.5, synchronous replication and a required
  software watchdog. The image is built once and copied with identity verification.
- Watchdog access uses a dedicated supplementary group (20001), avoiding access
  for an unrelated host service whose UID happens to match container postgres.
- Valkey 8.1.3 starts as an unavailable read-only follower. No leader coordinator
  or application activation is installed yet, so it intentionally cannot write.
- Restricted, source-IP-bound SSH keys can read only the peer's artifact export.
  They have no shell or write authority; administrator private keys stay local.

Synchronous mode is non-strict: after losing its only replica, the primary may
resume writes. This is not a promise of zero data loss under combined failures.
An out-of-date replica must not be promoted as if those later writes were present.
There is no automatic preference-based failback. The watchdog cannot protect
against every kernel/hypervisor fault; its observed activation is not an end-to-end
reboot/fencing test. The edge also remains a future ingress single point of failure.

## Controller inputs and execution

Use pinned administrator host keys and a trusted Linux Ansible controller. Supply
the actual private-key and known-hosts paths in a private inventory. Never commit
the private variable file, certificates' private keys, exports or production data.

The private variable file supplies `ha_phase: rehearsal`, `ha_pki_dir`,
`ha_wireguard` (each inventory host's `private` and `public` keys), `ha_etcd_token`,
`ha_patroni_image` (verified local `sha256:` image ID), and independent 64-hex
passwords: `postgres_admin_password`, `postgres_replication_password`,
`postgres_rewind_password`, `patroni_api_password`, `valkey_app_password`,
`valkey_admin_password`, `valkey_replication_password`.

The CA directory has `ca.crt`, plus `<inventory-host>.crt` / `.key`. Leaf
certificates require server/client authentication and SANs for their private
address, localhost and inventory hostname. Keep the CA private key offline.

```sh
ansible-playbook -i /secure/ha.inventory.ini infra/ha/authority.yml -e @/secure/ha.vars.json
ansible-playbook -i /secure/ha.inventory.ini infra/ha/transfers.yml
# Build infra/ha/Dockerfile once with the hashed lockfile, transfer and verify
# that exact image ID on both data hosts before the next command.
ansible-playbook -i /secure/ha.inventory.ini infra/ha/data.yml -e @/secure/ha.vars.json
```

The authority/data bootstrap refuses a `PRODUCTION_DATA` marker and phases other
than `rehearsal`. Before importing real data, a separate reviewed migration must
mark **all three hosts** and remove their synthetic-only markers. Do not change
this phase guard to reuse bootstrap as production maintenance. Changing a
`bootstrap.dcs` value after initialization does not update the existing cluster:
use a separately reviewed Patroni configuration operation.

## Observed on 2026-11-28

All three authority members were healthy. Both data services started successfully;
Timeweb was PostgreSQL leader, Netcup a synchronous streaming replica with 0-byte
reported lag. Patroni logged activation of a watchdog with a 10-second timeout.
The deployed Patroni image ID was
`sha256:cf7c5f85f921248d4e7ba057a6b71120dc507029fb969d64b524ea6a991f0fd1`.
An acknowledged synthetic PostgreSQL row was also read from Netcup.

Stopping only the container's PID 1 did **not** stop its Patroni worker subprocess.
That invalid fault simulation produced no failover and was reversed with SIGCONT.
It must not be reported as a successful watchdog test. A subsequent attempt to
stop all Patroni processes and test watchdog reboot was rejected by automatic
approval review before execution. A narrower graceful test-container stop was
also rejected before execution; neither rejection returned a detailed reason.
Consequently no automatic failover time, watchdog reboot or production readiness
has been demonstrated for this new cluster. The earlier manual-rehearsal result
does not validate this different authority mechanism.

## Required before cutover

Complete isolated fault/fencing tests, Valkey leader coordination and application
activation/fencing, offsite backup/restore, SMTP/dashboard alerts, shared-test data
connectivity, approved-release transfer and deployment-scope controls, Caddy
ingress, application/client acceptance, then the final write freeze/import and
verified cutover/rollback procedure. Preserve current production until these checks
are complete. Future backend changes must use the owner's
[five-option deployment scope selection](../../docs/production-standby.md#owner-selection-before-future-backend-updates).
