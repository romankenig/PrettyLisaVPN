# Chrome 1.1.0 unified Windows installer

Тестовый контур и Продакшен. Owner-approved Chrome 1.0.1 → 1.1.0 (MINOR:
new installer flow), dashboard 0.19.0 → 0.19.1 (PATCH: download presentation).
Backend stays 1.4.1; no application API, schema, VPN method or routing changes.
Kaspersky and Windows VPN/network settings are untouched.

One per-user NSIS EXE contains the extension and native connection component.
It invokes the existing integrity-checked setup internally; users never run CMD
or PowerShell scripts separately. All native methods remain bundled. Test and
production install into separate stable LocalAppData directories, retaining fixed
extension IDs and device identity. Both official origins are registered with the
shared bridge. Close Chrome before upgrading a running host; failure returns a
nonzero exit code and never displays a successful completion page.

The final wizard explains Developer mode → Load unpacked and can open Chrome
while copying the prepared directory path. Updating users reload their existing
extension. This is not Web Store publication or silent Chrome-profile modification.
The installer requires no elevation. The EXE is unsigned; no publisher signature
is claimed. The existing ZIP and corresponding-source archive remain available.

The verified publisher adds the fixed chrome-setup.exe companion with independent
size/hash but the same source/run/attempt/API identity. Chrome >=1.1.0 publications
require it. Other client catalog entries, older ZIP links and atomic snapshot/
rollback behavior remain supported. Dashboard offers EXE only when valid companion
metadata is present; old catalogs retain their ZIP action.

CI builds the EXE once on Linux. The Windows job downloads that exact run artifact,
captures its real welcome wizard, executes it silently, and checks the installed
extension, both allowed Chrome origins, browser-only Native Messaging and stable
identity across repeated installs. Linux native/race/license tests and browser
UI/PAC tests remain required. Publication waits for Windows acceptance.

No live VPN egress or performance acceptance is implied by the fixture tests.
Final product/build SHA, run/attempt, artifacts, checks and actual test/production
publication evidence are recorded in the release PR after CI completes.
