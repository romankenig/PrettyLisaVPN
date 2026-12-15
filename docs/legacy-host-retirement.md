# Legacy production entry retirement — 2026-12-15

Production A/B and testing, version unchanged. No image, schema, client or
public API change. This supersedes instructions to use the original single
host for access, deployment or failover. Keep the machine powered on pending
owner action. Do not start its stale database writers or import old dumps.

- Public web/API DNS uses the HA pair. Remove the obsolete vps-dev A record.
  Production releases use the paired publishers. The legacy backend job must
  stay disabled. Historical mirror/rehearsal and shared-data bootstrap recipes
  are not deployment paths. Use the HA test-data tunnels on 15432 and 16379.
- The nine managed nodes and fleet_methods use B (62.83.149.83) for REALITY
  with api.prettylisavpn.com. The engine requires one IPv4 target, so DNS
  failover alone does not move it. Before retiring B, verify the replacement
  with TLS from each node, check for pending operations and active leases,
  and reconcile node state and database together. Preserve existing identity.
- Fleet SSH sources are limited to the testing host and A/B. Remove old
  forwarded-IP trust on both application hosts and C, revoke the standalone
  dashboard reader and use paired monitoring. The retired inventory row is
  historical. Do not reuse the address as a trusted identity.
- Rollback requires the saved root-only files on each host and matching
  database settings. Never restore trust in a released IP. Keep the old
  service disabled unless an owner-approved rollback requires it.

The task PR records the verified commit, checks and live observations. No
application build or backend release was requested. Validate REALITY from
a client separately from TLS reachability. Retain private backups securely.
