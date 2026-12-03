# Chrome 0.13.0: connection deadlines and traffic controls

Тестовый контур. Owner-approved Chrome 0.12.0 → 0.13.0 (new UI and reset flow).
Backend 1.4.0, other clients and managed engine versions unchanged. No schema or
API contract change; no production deploy, system tunnel or Kaspersky changes.
Source baseline: a5af7563dfb0a3253dbb9ef59a108b338071bb9e.
Final product HEAD, merge/build SHA/run/attempt, all Actions results and test
publication hashes are recorded in the task PR after validation. Local tests or
fixture screenshots do not prove live VPN acceptance of the published artifact.

## Connection behavior

Previously admission, provisioning, native startup and proof had independent
clocks; a single checked automatic method could also allocate up to three times.
Now each checked candidate is tried once with a shared 20-second abort budget
covering HTTP requests/auth refresh and native discovery/keys/start/proof. Existing
15-second provisioning and 8-second proof ceilings still apply inside that budget.
Initial native discovery is capped at 3 seconds (previously 10). Local storage and
Chrome settings API completion are not hard real-time/cancellable operations.

Before trying the next candidate, cleanup has its own 8-second network/native
budget. An unconfirmed deletion stops the loop with VPN_CLEANUP_PENDING, retains
the lease/idempotency journal and protective route, and lets normal recovery
confirm removal. A timeout never means a peer was removed. Disconnect stays local
and immediate; later server cleanup is not presented as completed prematurely.
Native abort closes the messaging port, preventing late startup completion reuse.

The last *verified* checked success remains first. Reset clears its durable value
with a tombstone, preventing old session storage from resurrecting the preference.
After confirmed cleanup, retry uses the checked paired order (WireGuard/+ first
when checked). Manual single-method selection is preserved. User cancellation
between reset and reconnect prevents a new session. Expected-egress proof remains
mandatory; successful allocation/listening port alone is never “connected”.

## UI

Home's compact mode selector and underlined service-editor action have distinct
hierarchy. Selected logos use local assets, preserve branding and fit the row;
overflow/custom domains/unknown logos are represented by an ellipsis. No external
logo lookup or browsing telemetry. Editor grouping/defaults remain Android parity.
Custom domains are added in a focus-contained modal with exact/subdomain examples,
inline validation and a draft; Save applies changes. Wildcards cover subdomains,
not the apex (add the apex separately). Connected Home names the real method and
offers a reset confirmation; method checkboxes remain in advanced settings only.

## Validation and network observations

Vitest covers aggregate deadlines, native abort, one attempt per checked method,
bounded uncertain cleanup, reset preference persistence and cancellation. Installed
Chromium review uses a mock API to check the separate modal, invalid/valid masks,
saved icons, method display and reset confirmation. It is UI acceptance, not a
live tunnel test. Formatting, ESLint, TypeScript, Vitest, build, installed Chromium,
Go tests/vet and all remote workflows must pass before merge.

Synthetic live diagnostics on 2026-12-03 kept Kaspersky enabled and used the current
0.13.0 native binary through its own local proxy, without modifying Chrome settings
or an existing user lease. Baseline HTTPS download of 2,000,000 bytes took
10.586–11.238 seconds (about 1.4–1.5 Mbit/s). An HTTPS-proxy lease became READY in
11.874 seconds and expected-egress verification passed in 6.066 seconds, but two
large Cloudflare downloads timed out. WireGuard+ provisioning took 13.174 seconds;
its own local proxy started, but TLS/proof and download failed after about 4 seconds
per request. Both diagnostic leases were confirmed CLOSED. These observations do
not establish that Kaspersky is the cause, nor that all destinations/servers fail.
The already slow baseline and additional tunnel failures require separate data-plane
investigation; a shorter client timeout does not repair throughput. No new backend
code is needed by these client changes; infrastructure diagnosis remains separate.

A smaller 500,000-byte Cloudflare transfer also timed out twice through HTTPS proxy
(about 22 seconds each including CONNECT), whereas the same requests without the
additional tunnel completed in 2.731–3.747 seconds. A small first-party JS response
(468 bytes) worked once through that proxy (~0.67 seconds), then its repeat timed
out at 20 seconds. Therefore proof/small-page
success does not imply working bulk transfers; destination-specific filtering or
path behavior is not ruled out. The final per-attempt budget is 20 seconds rather
than the initial 18-second candidate: measured admission/provisioning plus successful
proof approached 18 seconds, so the two-second margin avoids rejecting that known
working small-transfer path simply to reduce the displayed wait.
