# Independent reachable public ingress

Продакшен и Тестовый контур, 2026-11-30. Infrastructure only; all application
versions unchanged. Production remains backend 1.2.0+g9010a3886576c5d882bc0ae216a3bba35d853371,
build 46121056523/1, image config
`sha256:c20374050abaa707d5aee033c68123210c33483ee9227b26c1eca57be429cd50`.
Dashboard 0.19.0 and Android 1.0.4 are unchanged. No schema or payment changes.

The owner confirmed `api.test.prettylisavpn.com/version` on Android through both
Wi-Fi and mobile data. The reachable host 5.129.211.150 now owns production and
test HTTPS independently of the test application's deployment project.
Production API/apex A records changed from 95.140.152.42 to 5.129.211.150 at
07:33:52–53 UTC, TTL 600. Cached clients retain the old compatibility route until
expiry. Actual post-cutover phone acceptance and the old-host shutdown evidence
are recorded in the task PR; a DNS update alone is not that acceptance.

## Route and trust

Production request: client → HTTPS on 5.129.211.150 → one of two pinned SSH
tunnels through 72.56.83.148 or 62.83.149.83 → WireGuard-only edge listener
10.77.29.3:18095 → the authoritative active HA origin. Public plaintext transport
is never used: the first private leg is SSH, the second is WireGuard.
The two relay identities can forward only this fixed destination and only from
5.129.211.150; they have no shell, PTY, remote forwarding or database access.
The edge trusts exactly the two /32 WireGuard peers on this listener. The public
front trusts no incoming forwarding header. Uvicorn trusts the explicit local
origin/edge/relay addresses; the legacy public proxy is retained during DNS
transition. Tests cover real client identity and forged intermediate headers.

The front checks each upstream every two seconds; writes are not retried.
Stopping the selected Timeweb relay recovered a successful readiness response
in 5.218 s (two failed probes); stopping the secondary Netcup relay took 0.687 s
with no failed probes. These observations are not a guaranteed recovery bound.
Separate control WireGuard leases verified the expected VPN egress IP 89.58.16.22
through the staged and public front. Peers were revoked and control records removed.

The edge's production download alias now re-enters its local private listener,
preserving authentication and path rewrite. It must not resolve the public API
hostname for this hop: the edge cannot directly reach the new front. Dashboard
authentication and all 22 published production/testing artifact HEAD checks passed.

## Test application and certificate lifecycle

The test application's Caddy binds only 127.0.0.1:18080 and :18443. The front
validates its HTTPS hostname; HTTP ACME challenge requests are forwarded to its
private HTTP listener. The front renews its own public certificates. Production
private hops do not depend on the old edge's publicly issued certificate renewal.
`deployment_config.py` preserves explicit listener bindings and individual trusted
proxy IPs across releases; invalid ports, hostnames and broad trust ranges abort
before rewriting any environment file. Real Docker Compose tests verify this.
Existing host listener settings take precedence over generated release defaults;
an explicit operator environment override is required to replace them. The first
post-merge test deploy exposed hard-coded public bindings in the CI bundle and
failed to start inner Caddy on occupied port 80. Production front stayed running.
The test listener was repaired and its runtime configuration verified; the follow-up
removes those generated bindings and tests this exact regression. Final corrected
deployment/observation evidence is attached to the follow-up PR.
The continuous observer also found six short production routing failures while
the backend itself stayed ready. Cloned route trees provisioned many identical
active checks and produced timeouts at the origin readiness listener. Identical
proxy handlers now share one named route per server; authorization, health policy,
fencing and no-write-retry semantics are preserved. This uses the pinned Caddy
2.10.2 [named-route implementation](https://github.com/caddyserver/caddy/blob/v2.10.2/modules/caddyhttp/server.go)
and [invoke handler](https://github.com/caddyserver/caddy/blob/v2.10.2/modules/caddyhttp/invoke.go).
The obsolete staged edge container on port 18443 was stopped with restart disabled.
Repeat readiness observations and download/authentication checks after installing
the normalized edge configuration; do not infer success from local unit tests.
An ordinary test deploy can recreate its inner Caddy without taking production
ports or replacing the separate `prettylisavpn-ha-public-front` project.

## Reproduction and operations

`public-front.yml` prepares the two restricted SSH services and an inert Compose
definition. It deliberately stages Caddy on 18085/18445 without taking 80/443.
`public_front.private_ingress()` transforms the accepted edge JSON, retaining
authenticated routes and the existing HTTPS server while adding its private
listener. Validate the candidate with the pinned Caddy image and existing mounts
before installing it. This transform is idempotent and does not expose credentials.

After staged HTTPS, both relay failures and forwarded-IP acceptance pass:

1. Persist the test inner listener settings in its current release and shared
   deployment environment; retain a private rollback copy.
2. Validate/recreate only test Caddy on loopback, then activate the separate front
   on 80/443. Restore the old test listeners if the inner readiness check fails.
3. Verify all four domains with forced destination and valid TLS, then update DNS.
4. Wait for authoritative propagation and TTL expiry; verify Android on both
   networks. Run the owner-approved old-host power-off drill with independent
   bounded power recovery and test API, sessions, VPN, website and downloads.

Do not restart retired writers or return to stale managed databases. Netcup is
currently active; Timeweb is a synchronous standby. Existing offsite backups,
hourly observations, notifications and SMTP forwarding remain in place.
The new front (also the SMTP relay) and the edge remain individual dependencies;
this change removes the legacy host from live serving, not all possible failures.
Future client/website publication still requires the explicit HA artifact steps
described in README.md; legacy publication jobs do not establish HA publication.
Final infrastructure HEAD, all CI events/jobs, phone acceptance and outage proof
belong to the PR, distinct from the unchanged production application build.
