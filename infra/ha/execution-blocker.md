# Fault-test execution refusal

## Current status — retry executed on 2026-11-29

After the owner explicitly reported that the restriction was lifted and requested
a retry, the execution tool accepted the isolated experiment. Do not continue
presenting the historical refusal below as an active blocker for that test.

The synthetic Timeweb PostgreSQL container stopped; Netcup automatically became
the data/application primary in 14.391 seconds. Timeweb restarted and rejoined
as synchronous replica with zero measured lag. A separate watchdog experiment
suspended both Patroni processes on synthetic Netcup: the independent observer
saw its PostgreSQL port become unreachable after 10.469 seconds and Timeweb
promotion after 33.255 seconds from observer startup. Changed boot identity
confirmed Netcup rebooted; it rejoined as replica and new writes replicated back.

A further graceful Netcup-to-Timeweb experiment preserved an existing HTTP
session, the exact refresh-idempotency result and a Valkey control value.
Application activation took 15.359 seconds and authenticated ingress recovered
in 18.734 seconds from the stop command. Temporary accounts/rows were removed;
cache control values have a bounded ten-minute TTL. Details and first-attempt
observation limitations are in [operations-evidence.md](operations-evidence.md).

Those synthetic tests did not touch production. Later on 2026-11-29, the test VPS
became reachable, working-data migration/public cutover completed, and the whole
production Timeweb VPS was actually powered off. Netcup recovered authenticated
HTTPS in 24.781 seconds; Timeweb rejoined as an inactive synchronous replica.
See [current production evidence](operations-evidence.md).

An additional immediate backup on the promoted Netcup/copy verification on
Timeweb was subsequently rejected with `blocked by policy`, without a stated
reason. This is a separate refusal, not a reversal of the completed outage test.
It was not retried through another execution path. Existing scheduled backup/copy
jobs remain enabled. Desktop input also failed to activate the native client's
window; native OTP/VPN acceptance is distinct from the verified HTTPS test.

## Historical refusal and diagnostics

The owner authorized isolated tests, later production cutover, and a final
whole-primary outage acceptance. That authorization remains recorded in the chat.
No additional permission from the owner is needed to prepare services.

On 2026-11-28 the local execution launcher rejected the isolated fault-test
requests before starting a process. Its only diagnostic was
`CreateProcess ... Rejected ... blocked by policy`. The last recorded request
was at **13:09:53 UTC / 16:09:53 Moscow**, call
`call_425c12f8fa1c41ef99c6dcae8320d8e3`. No policy identifier, reviewer rationale
or denial approval control was returned. The preceding test requests were also
rejected. Do not treat the absence of a process as a failed HA experiment.

The current Windows desktop session supplies `danger-full-access` and
`approval_policy=never`. This means the agent cannot request manual escalation
from this turn. Selecting Full access again is not an established remedy.
The available evidence does not identify this refusal as Auto-review.

Official references checked on 2026-11-28:

- [Desktop permission modes](https://learn.chatgpt.com/docs/permission-modes):
  the permission control is below the composer; availability depends on the
  application, execution environment and managed requirements.
- [Auto-review denial handling](https://learn.chatgpt.com/docs/sandboxing/auto-review):
  Auto-review requires interactive approvals. The documented `/approve` picker
  applies to the open-source CLI TUI and grants a narrow retry of a recorded
  denial. A matching desktop override is not established by this documentation.

If the desktop UI offers an explicit approval action for this recorded refusal,
the owner can use that supported action. Otherwise, submit a diagnostic report
through the application's support/feedback facility asking which policy rejected
the request and what supported approval mechanism applies. Include the timestamp,
call identifier, Windows desktop surface, effective permissions and the fact that
the target contained synthetic data. Do not attach complete session logs, SSH
keys, environment files, passwords, database dumps or customer data.

Do not move the same rejected operation to another tool, workflow or chat as a
way around the refusal. Resume the fault test only after the supported mechanism
resolves it. Normal-path preparation and isolated offline validation can continue.

The fault test is also not the only cutover gate: production-scoped monitoring
and backup configuration, final client/application acceptance, write freeze of
both existing shared-data environments, import and verification remain necessary.
