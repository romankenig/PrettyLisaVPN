# Chrome 0.10.1: quota, settings and unpacked identity

**Тестовый контур.** Owner approved Chrome **0.10.0 → 0.10.1** for fixes.
Backend **1.4.0 unchanged**, other clients unchanged; no migration or production
deployment. Base product build `2db4e04c5bfd2cbe5cd615bcab5ef6ce73076ff5`, base
develop `3181014267c01530e9da2472b7ef4f5253afd6cc`.

The remaining balance now interpolates the backend's `quota_observed_at`,
`free_seconds_usable` and `free_running_sessions` once per second. It accounts for
other active devices and catches up after popup suspension. Fresh server data
reconciles the display after connect, disconnect and heartbeat; no per-second
network requests. Paid accounts have no countdown. A failed quota refresh does
not turn a working proxy into a connection failure. Older API responses retain
a balance/lease-expiry fallback. The server still enforces all quota rules.

The initial 0.10.1 settings change kept the method selector and removed duplicate captions and
unconditional technical instructions. HTTPS has no native warning or refresh
button. A selected native method without a host exposes a collapsed setup section
with the existing instructions/ID/refresh. This is presentation simplification,
not Android's multi-method selection or randomization engine.
Selecting an unavailable native method previews its setup locally; the active
method changes only after the host is available and backend admission succeeds.
This initial dropdown behavior is superseded by the owner's same-version
[checkbox and automatic selection follow-up](chrome-method-selection.md).

## Device identity and transition

The owner confirmed duplicates follow unpacking updates into different folders.
Published builds now set a fixed public manifest key for each environment, per
[Chrome's documented development ID mechanism](https://developer.chrome.com/docs/extensions/reference/manifest/key).
The public key identifies the extension, not the account or device. Installation
UUIDs remain random, profile-local and durable across logout. Test and production
keys differ, preventing auth/identity sharing across environments. No fingerprint,
email-derived ID, browsing data or secret signing key is collected or committed.

An installed-browser test loads two paths successively into the same profile and
asserts identical extension ID and retained installation UUID, without a native
host. Native Messaging still covers different profiles using the existing
Windows-user identity. Compatible host versions 0.10.0 and 0.10.1 are accepted.

**Legacy transition:** 0.10.0 has no fixed key; Chrome cannot automatically share
its storage with the new ID. To preserve the old backend device, install/seed the
0.10.0 bridge while the original extension is still loaded, then register the
new ID with the bridge and sign in to the same account. Preserve
`%APPDATA%/PrettyLisaVPN/ChromeBridge/installation-id`. Without that transfer,
the first stable-ID install is a new device, but subsequent folder upgrades keep
it. Removing the extension/profile or switching Chrome profiles without the
bridge also creates a new installation. Do not claim cross-profile hardware
identity from a browser-only extension. Existing duplicates are not silently
merged or revoked; the owner must identify obsolete entries in Devices.

## Paid-account investigation and validation

Computer-use inspection of the owner's **existing 0.10.0** Premium session found
HTTPS AUTO connected to Germany `201.79.12.109`. The same Chrome window loaded an
independent IP endpoint with that exact IP and another HTTPS page. A previous
2ip.io page showed ERR_CONNECTION_RESET; this did not establish an account-wide
VPN outage. Explicit disconnect, confirmed cleanup and reconnect again reached
CONNECTED on the German exit. Kaspersky and other VPN extensions were unchanged;
no devices, OTPs, account access or paid entitlements were modified.

Opening the popup can interrupt its current egress probe to prioritize account
refresh. The worker now resumes verification immediately when foreground work
drains, rather than leaving VERIFYING until the next alarm. This has a regression
test; it does not assert a proven cause for every reported connection failure.

Local validation includes quota/interruption regressions, formatting, lint,
TypeScript, build, installed Chromium UI review (including a changing visible
countdown), and real same-profile/two-folder identity retention. Native build and
CI results, final product HEAD, artifact SHA/run/attempt and publication belong
in the task PR. Existing 0.10.0 live evidence is not acceptance of a new binary.
