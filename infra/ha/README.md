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
stop all Patroni processes and test watchdog reboot was rejected by the execution
tool before execution. A narrower graceful test-container stop was also rejected.
The only reported reason was `blocked by policy`; the output does not identify
the responsible policy or prove that the automatic reviewer made the decision.
After the owner reported selecting Ask for approval in the desktop UI, one retry
of the same narrower request was again rejected before execution. No additional
database row or container stop from that rejected request was performed.
Consequently no automatic failover time, watchdog reboot or production readiness
has been demonstrated for this new cluster. The earlier manual-rehearsal result
does not validate this different authority mechanism.

## Required before cutover

The dashboard 0.19.0 HTTP history page, private read-only route, origin probes and
hourly aggregation code are prepared separately; see the
[monitoring contract and deployment boundary](http-monitoring.md). They have not
been installed as a running monitoring pipeline and do not complete the following
cutover requirements.

Complete isolated fault/fencing tests, Valkey leader coordination and application
activation/fencing, offsite backup/restore, SMTP/dashboard alerts, shared-test data
connectivity, approved-release transfer and deployment-scope controls, Caddy
ingress, application/client acceptance, then the final write freeze/import and
verified cutover/rollback procedure. Preserve current production until these checks
are complete. Future backend changes must use the owner's
[five-option deployment scope selection](../../docs/production-standby.md#owner-selection-before-future-backend-updates).

## Owner-requested final application acceptance

On 2026-11-28 the owner explicitly requested a final production acceptance test
after implementation, isolated fault tests and verified cutover: temporarily stop
the entire active primary server and verify that the ordinary application keeps
working through Netcup. This expands the earlier synthetic-only fault-test scope
for this final acceptance step; it does not authorize stopping today's production
before its replacement is ready. Versions remain unchanged for this test plan.

1. Identify the **current** production PostgreSQL leader and API host from observed
   runtime state, not a historical IP label. Verify replica freshness, quorum,
   usable backups/restore evidence, ingress independence, accepted release
   identity, alerts and a concrete recovery procedure before scheduling the stop.
2. Use the existing published production application with a designated account.
   Record its original version/build and establish a signed-in session and VPN
   connection. Record a normal API operation before the outage. No new client build,
   fixture replay or direct `/ready` probe substitutes for this client acceptance.
3. Temporarily stop the whole active primary host, covering its API, workers,
   PostgreSQL and Valkey. Confirm that it is unavailable and stays stopped during
   acceptance, so no requests can succeed by silently returning to that host.
4. Measure the observable interruption from the stop through successful application
   operations. Check preservation of the signed-in session, existing VPN connection,
   a fresh VPN connection and a new email-OTP login using the unchanged API domain.
   Check relevant FREE/DEMO allowance continuity without resetting real accounts;
   do not create real charges as an infrastructure smoke test.
5. Confirm Netcup's actual writer/API role, new operations in its authoritative
   database and absence of a second writer or competing owner workers. Verify
   incident/failover notices on the private dashboard and SMTP acceptance to
   `help@prettylisavpn.com`; distinguish SMTP acceptance from inbox delivery.
   Record only operational metadata, never OTPs, secrets or browsing destinations.
6. Restart the former primary into the replica/inactive-application role, verify
   catch-up, and keep Netcup authoritative. No automatic preference-based failback.
   Once the reserve has accepted writes, switching to the former primary's stale
   data is not a valid rollback; reconcile state before any later switchover.

Report measured application recovery time, actual active host, data continuity,
alert results and any failed acceptance criteria. Do not claim uninterrupted
service or a <=30-second recovery until the corresponding observation exists.
This whole-host outage test and the earlier isolated fencing tests remain pending.
