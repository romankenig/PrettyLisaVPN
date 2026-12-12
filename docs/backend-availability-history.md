# Backend availability history

Owner-approved: Тестовый контур and Продакшен, both A/B servers. Dashboard 0.22.4 → 0.23.0; backend unchanged 1.6.5, clients/site unchanged. This replaces the old Backend and reserve screen at the same authenticated URL. Operational telemetry stays outside business PostgreSQL; no Alembic migration.

## Evidence and accounting

The independent observer at 130.0.234.51 checks the normal public API DNS/HTTPS route and validates /ready, including PostgreSQL/Valkey. The existing private-origin observations supply node roles and reserve readiness. A/B consumers retain their own infrastructure/hourly snapshots but attach the independent observer's canonical `reliability` field. Read-only SSH keys must be source-restricted and forced to cat only the monitoring snapshot, with pinned host keys. On fetch failure the consumer preserves the original history timestamp; it never replaces canonical history with local measurements.

Collector target cadence is 15 seconds. Observed states are held to the next sample, capped at 30 seconds; longer gaps become UNKNOWN. UI stops at the last publication, never extrapolates success into a delivery outage. Availability is healthy seconds / observed seconds; coverage and unknown duration are always separate. Standby with fresh healthy replication counts as a healthy node, not an API failure. Public service availability is measured independently, never averaged from the servers. Network failure describes the observer's perspective, not proof the VM is powered off. Zero observed downtime does not imply full coverage.

Intervals are clipped to the selected period and kept for 90 days. Independent Moscow-day counters retain a year; today's day is explicitly partial. Existing seven-day hourly request/probe history remains an expandable archive and is not fabricated into precise incident times. State changes across gaps do not prove exact onset. Outage counts mean observed contiguous intervals, not a root-cause deduplication claim. Planned work is included.

A ROLE_CHANGE records the first observation of a new single active node, including after an unknown period. It does not assert manual/automatic cause or zero user interruption. Incident drill-down aligns role changes with public failure/recovery and node states. Version changes are annotations, not invented process restart events. Causes and exact controller detection/promotion timestamps remain unconfirmed unless independently evidenced.

Diagnostics show hourly public-probe failures (5xx, 4xx, transport/timeouts) and p50/p95 successful probe latency as histogram upper bounds (25–15000 ms), not all customer-request latency. Replication lag is the observed hourly maximum on a replica; absent measurements remain null. Border hours in a custom interval are labelled as whole-hour diagnostics. No account IDs, traffic destinations, credentials or response bodies are stored.

## Rollout and validation

Update collector module/import on the independent observer, preserve its private operational databases and original rollback files. A/B `pull_snapshot.py --local-snapshot ... --independent-history` overlays canonical history on existing local snapshots. Provision restricted reader keys before enabling that argument. Testing can consume the same explicitly production-labelled observation snapshot through its authenticated static route; this tests the new UI/collector, not a separate synthetic production claim.

Run Ruff, strict mypy, Linux infrastructure tests, dashboard tests/build and built-UI fixture checks. Current source SHA, CI run/attempt, artifacts, deployment receipts and HTTP/collector checks are recorded in the PR after the last push. No historic build is used as new-source evidence. No failover is executed by installing this report.

## Proposed owner-operated Timeweb outage test (not executed)

1. Schedule a short window. Verify A is the only writer, B is healthy synchronous standby with zero lag, the third quorum member is healthy, and recent backup/offsite copy succeeded. Keep provider consoles for A/B open. Confirm current report updates and baseline external API checks from outside the HA network.
2. Record GMT+3 start time. On a real client keep one VPN session active; on another prepare a new login and connection. Preserve test results locally without OTPs or browsing URLs. Confirm which VPN data-plane node is used: a backend outage does not necessarily interrupt an established tunnel.
3. Owner stops Timeweb through the provider console for up to 10 minutes. Prefer a supported stop/start operation over suspending a live VM: resuming stale in-memory writer state is a different failure case. Do not pause PostgreSQL or alter cluster consensus manually.
4. Observe every 15 seconds: public DNS/HTTPS readiness, single active backend, PostgreSQL/Valkey authority and B application readiness. Check the existing VPN session and a NEW VPN connection independently; also check fresh authentication. Record failures and recovery times. Avoid real payment operations.
5. If B fails to serve the API after 2 minutes, or if both nodes claim writer, stop the experiment, restore A through the console and investigate. The two-minute limit is an abort threshold, not a promised SLA. Never force a second writer or force failback.
6. After 10 minutes (or earlier abort), start A. Confirm it rejoins safely, replication catches up and reserve protection returns. Do not assume automatic return to A is desirable; B may remain leader.
7. In the report select the test window. Expect A unavailable, a role transition A→B, independently measured public API interruption (possibly zero), a period without reserve protection and then recovery. Compare measured timestamps with the external/client log within sampling resolution. Independent history must remain continuous while A is off, and both dashboard entrances must show the same canonical history.

Success criteria: no simultaneous writers, service recovery within the agreed window, new client connections succeed on B, accurate observed outage/role intervals, and safe replica rejoin. Record established tunnel continuity separately. This proposal is not evidence that the outage drill has passed.
