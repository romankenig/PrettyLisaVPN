# Shared production and test services

Owner decision, 2026-11-24: **Продакшен** and **Тестовый контур** use the same
PostgreSQL, Valkey, account data, OTP/DEMO/VPN identities, mailboxes, payment
provider, fleet credentials and business settings. Only the application host and
its API/website origins differ. Both use `ENVIRONMENT=production`, including the
same live-service safeguards. Source version/build/channel metadata still
identify the code actually running on each host. This supersedes the separate
database and disabled support/payment policy in [test environment](test-environment.md)
and the isolated consumer policy in [shared real fleet](shared-real-fleet.md).

Versions: backend **0.54.5 → 0.54.6**; dashboard **0.18.0 → 0.18.1** (owner-selected).
Android **0.30.9 / code 68 remains unchanged**: the client already submits requests
successfully. Other clients and website remain unchanged. Schema 0053 is unchanged;
no migrations, database replacement or production application publication is needed.

## Support failure

The test API had no `SUPPORT_SMTP_PASSWORD`. Its worker accepted requests durably
but could not deliver them. The deployment workflow also required this secret to
be empty, so a configuration repair alone would be lost at the next deployment.
Both hosts now require the same support credential; the fixed sender remains
`app-helper@prettylisavpn.com`, recipient `help@prettylisavpn.com`.

On inspection, two test requests created on November 21 had status ACCEPTED and
zero attempts. Neither existed in the production support table. Recovery submitted
both to SMTP and recorded SENT. One recovery attempt failed to persist its status
after SMTP, so the first message may have been repeated with the same Message-ID.
SENT proves SMTP acceptance, not arrival in the recipient's inbox.

## Shared storage and fleet

The production data services are private `192.168.0.4:5432` and `192.168.0.5:6379`.
The Moscow test host cannot join the Frankfurt network without moving the server.
[The network playbook](../infra/ansible/shared-data-tunnel.yml) instead provides
encrypted SSH forwards through the existing production host. Local private-address
listeners retain identical database URLs in both applications. Public database
ports are not opened. A dedicated key is source-restricted and permits only these
two destinations, with shell execution disabled and a pinned gateway identity.
The systemd unit reconnects after failure/reboot. Production-host failure also
interrupts this test data connection; this is not a high-availability design.

`SHARED_CONTROL_PLANE=true` declares the common business database on both hosts.
It permits an owner worker at the test website origin and rejects simultaneous
`FLEET_SHARED_NODES=true`, which belongs to the historical isolated test database.
Both workers use the same inventory and existing PostgreSQL row/advisory locks.
Never point the legacy snapshot consumer at the shared database.

Before switching, retain the old test database/configuration, settle pending
support, stop its API and workers, and drain its isolated VPN grants with the
existing restricted controller. Do not run production cleanup against copied
test rows. Verify managed PostgreSQL and Valkey from the application network
before activation. Preserve production data; do not restore the test snapshot
over the shared database. Test clients may need to sign in again after the switch.

GitHub `testing` and `production` keep their branch/host restrictions. Common
service secrets/variables must have equal values; SSH host identity and origin
settings describe the selected application server. Preserve the owner-managed
fleet, DEMO and provider configuration through subsequent deployments. Unit and
integration tests still run against disposable CI databases, never shared data.

## Dashboard downloads

The private dashboard shows **Продакшен** and **Тестовый контур** separately for
Android, Windows, Chrome Extension, iOS and macOS. Both retain their own current
verified publisher catalogs, binaries, source packages, SHA/run/attempt and hashes.
No binary is rebuilt or relabelled merely to display it in this UI.

- `/dashboard/downloads/production/*` proxies the current production catalog/files.
- `/dashboard/downloads/testing/*` proxies the current test catalog/files.
- Existing `/dashboard/downloads/*` and public download URLs remain unchanged.

Both routes require the same existing dashboard credentials and use fixed HTTPS
upstreams. A missing/unavailable channel never falls back to the other channel.
Each catalog refreshes independently; mismatched backend identities are rejected.
Historical production entries without a backend marker retain their original
verified provenance. Test entries must explicitly identify the test backend.
Unsigned Apple and Simulator labels remain explicit and separate.

## Validation and rollout evidence

Source checks cover shared-owner configuration, preservation of isolated-role
restrictions, Android support serialization/validation, independent download
failures and fixed binary/source links. TypeScript/build, backend Ruff/mypy,
unit/integration/Docker checks and real dashboard inspection are required.

The task PR records exact source HEAD, final Actions runs/jobs, actual deployed
images and dashboard artifact identity. A successful source check is not evidence
of deployment. Production application versions/installers must remain on their
existing published identities until a separate release instruction.
