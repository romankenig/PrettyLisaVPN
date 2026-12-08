# Windows 1.0.0 / backend 1.5.1 — production promotion

Продакшен: owner authorized Windows 1.0.0 and backend 1.5.1 on both HA hosts,
after test acceptance and investigation of the December 8 disconnects. This
record prepares promotion; it does not assert that deployment has happened.

The candidate copies only `apps/windows`, `backend`, their acceptance workflows
and handoffs from test PR #194, initially source
`3321ad5ca15e54248b1f6f9add64d70fe9f0b480`. Other client/site/dashboard sources stay
at main. Shared routing, managed engine and deployment helpers already match.
Windows versions and the backend lock/defaults are synchronized. No schema or
entitlement change is introduced; diagnostics v1/v2/v3 remain compatible with v4.

Acceptance requirements: all CI for the final candidate and test merge, native
subscription screenshots with no paid-card overflow, a real five-minute DEMO
tunnel on the isolated Windows runner, healthy test backend and bounded coverage
memory. Fixture VPN alone does not satisfy the real-connection requirement.
The owner's computer and Kaspersky are not operated.

Production backend uses the successful main push's verified image. Preserve
archive SHA, OCI index/platform/config and original run/attempt; save previous
Compose/images on both hosts. Re-read Patroni roles, backup and guard freshness.
Update stopped replica definitions first, then let the active HA-guard reconcile
the primary. Do not activate replica writers, restore a database or use the
retired legacy deployment host. Verify both definitions, public readiness and
version, replication and absence of new OOM kills.

Windows publishes through the shared verified main publisher after compatible
backend readiness. Verify the stable dashboard EXE, hash, version, build SHA and
original run/attempt; preserve all other catalog entries. No release tag is
needed. The final PR records all workflow outcomes and actual publication
identities without creating repeated documentation-only release builds.

See [Windows implementation](windows-100.md), [memory investigation](backend-151-memory.md)
and the [previous HA rollout](backend-141-production.md).
