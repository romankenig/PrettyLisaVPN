# Windows 1.0.2 / backend 1.5.2

Scope approved: Тестовый контур, then Продакшен (primary and standby). Windows
1.0.1 → 1.0.2; backend 1.5.1 → 1.5.2. Other clients/site unchanged. No DB migration.

## Incident evidence (2026-12-09)

Owner's v4 diagnostic: relay setup succeeded in 9214 ms at 10:11:48 UTC;
subsequent tunnel-bound HTTPS checks succeeded. At 10:13:57 the heartbeat failed;
at 10:14:32 the native tunnel was UP but probe returned HTTP class 5. Windows
classified this as VPN_HTTP_REJECTED and combined it with the heartbeat failure,
then cleaned up. Later admission/provisioning calls failed as well.

Primary container had zero restarts, no OOM, about 139 MiB / 512 MiB memory.
During 10:13–10:16, API recorded 67 dependency_check_failed events. A read-only
PostgreSQL inspection shortly afterwards found concurrent report scans holding
transactions for 77–261 seconds; API CPU was about one core. This confirms a
control-plane outage, not a proven failure of the user's tunnel transport.
The old logs omit the failed dependency/driver category, so exact individual
readiness failure reasons cannot be reconstructed retroactively.

## Fixes and constraints

Traffic history calculations share one process-owned task; identical filters
join it, another filter receives traffic_report_busy without holding a DB slot.
One successful result is cached for 30 seconds; each calculation has a 90-second
budget and transaction rollback on cancellation. CPU batches yield to other API
work. No user browsing destinations or packet contents are read/logged.

Native HTTP 5xx becomes VPN_SERVER_UNAVAILABLE. A verified Windows connection
can tolerate API unavailability for at most 120 seconds since the last complete
successful health cycle, while native UP and original lease expiry remain enforced.
A separate timer prevents polling drift from extending this bound. It never grants
initial Connected on 5xx. Explicit revoked/expired access stays terminal.

Support displays/copies/sends the same JSON snapshot. Optional timing samples
are strictly bounded and forbid unknown fields, identifiers, addresses and free text.
Only explicit support submission uploads them; clearing local history is available.
The multipart limit is bounded at 2 MiB for diagnostics, with prior screenshot
limits unchanged. Old v1/v4 and other-platform contracts remain supported.

## Verification and release identities

Local and CI checks, native screenshots and isolated live acceptance are required.
No app launch, VPN changes or computer use on the owner's machine. The task PR
will record the verified product SHA, actual build SHA/run/attempt, artifacts and
all final CI statuses. Implementation alone does not establish deployment.
Backend must reach the approved test/primary/standby targets before Windows
1.0.2 is made available in those channels. Retain role-aware rollback and preserve
all unrelated client catalog entries. Production HA roles must be rechecked.


## Test-environment follow-up

Initial eight-reader API smoke received HTTP 500. A separate read-only diagnostic
identified SQL connection loss (SQLSTATE 08003); test HAProxy logs confirmed that
old production API readiness timeouts mark the shared DB/cache target DOWN and
close active sessions. The authority/HA guards remain unchanged.

The follow-up separates the report DB pool entirely (one connection, no overflow,
30-second driver deadline, existing 25-second SQL deadline and 90-second calculation
budget). Remote reads fetch at most 10,000 rows per network batch, yielding CPU
every 500 rows. DB interruptions return a stable 503 report code, never a raw
exception. The repeated test and deployment evidence remains in the task PRs.

Read-only real-volume preflight (candidate 06500217 over the initial test image)
processed 1,192,687 intervals in 65.802 seconds with eight readers sharing one
calculation, 87.82 MiB peak process RSS and 1.517-second maximum control DB ping.
The report budget is therefore 90 seconds; this does not change VPN deadlines.
The preflight used the existing direct read-only DB forward to isolate old primary
API health flaps; it does not replace the subsequent deployed HTTP/load check.
