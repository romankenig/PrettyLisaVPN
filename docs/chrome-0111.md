# Chrome 0.11.1: responsiveness and uncertain support responses

Тестовый контур. Chrome 0.11.0 → 0.11.1, owner approved; backend 1.4.0,
other clients unchanged. No schema or production changes. Baseline source:
`517f72c448af23b33adb12b70e0669068a74c2b7`. Final product SHA, build SHA/run/attempt,
all Actions results and publication evidence are recorded in the task PR.

The worker serialized account refresh and user actions. A refresh could perform
three sequential 15-second API requests before allowing another action. User
commands now interrupt only that refresh; lease mutation remains serialized and
does not race logout or cleanup. Queued refreshes yield to foreground commands.
Startup account errors no longer become connection failures. Opening a popup
during CONNECTING/VERIFYING reads the snapshot without aborting the live proof.
Method checkboxes persist without redundant host identity discovery or waiting
for account refresh. Switching automatic selection off prefers an already checked
usable method, retaining the original automatic selection for restoration.
A later heartbeat does not replace an admission failure with SESSION_NOT_FOUND
when no lease was ever allocated.

Android's ManagedAdapter waits at most 15 seconds for provisioning, and
ConnectionVerification uses an eight-second overall proof budget. Chrome adopts
these boundaries: provisioning deadline includes stalled status HTTP calls; proof
requests each allow four seconds with one retry inside an eight-second budget,
including waiting for token refresh. Unlike the previous 55 polling iterations
and two 12-second proofs, request delays cannot extend those phases indefinitely.
These are phase budgets, not a promise of total connection in eight seconds:
admission, recovery, native startup and confirmed cleanup have their own timing.
The expected egress IP remains mandatory; unavailable methods are never accepted
merely because a local listener starts. No browsing data is logged.

Support persists the original UUID, report and attachment bytes before POST.
If its response is lost or malformed, one GET reconciles that same UUID before
displaying an error. There is no automatic second POST. A confirmed receipt clears
the journal; an uncertain result retains it for the existing idempotent retry.
NETWORK_ERROR translations describe missing server responses, not an assumed VPN
failure. Tests simulate a committed POST with a lost response; no real support
email is sent as part of automated acceptance.

Validation: unit tests cover stalled refresh preemption without disconnect,
15-second provisioning, successful cold retry and failed proof within eight
seconds, immediate preference saving and support reconciliation without duplicate
POST. Installed Chromium review uses mocked API responses and does not claim live
VPN or SMTP acceptance. Kaspersky remains enabled and unchanged. Prior unresolved
WireGuard/WireGuard+ live acceptance is not claimed fixed by these timing changes.
