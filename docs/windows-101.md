# Windows 1.0.1: connection retries and local timing samples

Scope approved by owner: **Тестовый контур и Продакшен**, in that order.
Windows 1.0.0 → 1.0.1; backend unchanged 1.5.1. Compatible internal fixes and
extension of existing diagnostics; no API/schema/provider change. No local VPN
or computer-use acceptance on the owner's running machine.

## Connection policy

`per-method-25s-v1` replaces the 10-second global cutoff. Each selected method is
tried once, with the last successful enabled method first. Fast failures proceed
immediately after cleanup. At 25 seconds cancellation is requested for that method;
existing provisioning (15s) and verification (8s) bounds still apply. The limit
is not a guarantee of total elapsed time: uninterruptible native startup must settle,
then confirmed local/remote cleanup can take additional time. No fallback overlaps
late installation; unknown cleanup fences further attempts. User cancellation,
revocation, expiration and quota failures still stop the pass. There is no endless
retry cycle. UI shows attempt number/total and cleanup progress; timeouts stay in
the diagnostic journal, without a red intermediate error. Native handoff precedes
the pass and retains its own native command bounds.

FAQ/support cards stretch to the same grid row. Checkbox changes keep their current
screen positions; only explicit shuffle reorders them. Existing saved method order
is used on opening the page; all/checkbox changes do not move cards while selecting.

## Persistent timing samples

Production uses a local WebView storage key `prettylisavpn:connection-statistics:v1`.
Latest 200 method attempts, at most 30 UTC days (pruned on load/update/export),
at most 16 completed stage observations per attempt. JSON is strictly projected
on record AND restore; corruption/storage denial is nonfatal. Samples contain UTC
day, testing/production/unknown environment, client version, policy identifier, method, result, elapsed setup duration,
budget and stage duration/outcome/budget/machine code. No user/device/session IDs,
IP addresses, browsing destinations, tokens, keys, configs or raw exceptions.
The in-memory diagnostic attempt UUID only correlates events and is never persisted.

Success/failure/timeout/user cancellation/interruption are separate. A pending sample
is retained at start and stages update it; after restart it becomes INTERRUPTED.
Owner change interrupts pending traces; anonymous device samples survive sign-out.
Health/heartbeat events after setup do not contaminate the setup distribution.
No automatic tuning or upload. Support → connection statistics → download opens
native Save As for a separate, versioned statistics JSON; clear removes retained
samples and fences unfinished traces. The existing support v4 POST/export remains
unchanged, avoiding rejection by backend 1.5.1. Statistics are not an automatic
fleet-wide analytics dataset; users must provide exports for combined analysis.

Analysis: group by environment, client version, policy and method; compare stage distributions
and all outcome counts. Successful-duration percentiles are conditional on success,
not unconditional connection latency. Do not treat timeout/cancellation/interruption
as completed latency samples or infer network bandwidth from setup timings. A new
adaptive policy needs a separate review with enough samples and explicit treatment
of censored attempts. No claim that 25 seconds is statistically optimal yet.

## Verification and release identities

Regression coverage: fresh per-method budgets, success after 10s, complete finite
pass, explicit cancellation, late native result fencing, failed cleanup, terminal
access failures, stable card order, statistics retention/restoration/privacy/clear,
and support API isolation. Native CI reviews actual equal card dimensions and
fixed checkbox ordering; isolated real VPN acceptance is distinct from fixtures.

Base: develop `143d24e4e0a8593c15c6426ecc9cc0b5b39324a3`.
Final tested product SHA, PR merge SHA, workflow run/attempt, artifacts and actual
publication identities will be recorded in the PR after checks, rather than asserting
new-code acceptance using a previous installer. Backend deploy is not needed.
