# PrettyLisaVPN Connect 1.3.2

Chrome Web Store users: the extension checks the component before sign-in.
It reuses Windows 1.1.0 or macOS 0.9.0's shared component, or offers a standalone
installer. Open the downloaded file, complete installation and return to Chrome;
the extension continues automatically. No Developer mode or separate login.
Windows uses a per-user EXE, Linux uses x64/ARM64 DEB/RPM, macOS a universal PKG.
Mac builds remain unsigned tests until Developer ID signing/notarization.
See `docs/chrome-connect-120.md` in the source for current release evidence.

## Legacy unpacked developer installer

The bridge uses lossless `bridge.tar.xz` compression. Windows 10/11's bundled
`tar.exe` extracts it; the installer verifies SHA-256 and size before activation.
All protocols remain. The bridge is installed outside Chrome's extension folder.

Windows x64: run the unified PrettyLisaVPN Chrome EXE. The legacy ZIP remains
available for development; its root install.cmd performs the same internal setup.
It installs the bridge, derives the allowed extension ID from the manifest key,
and copies browser files to a stable environment-specific LocalAppData folder.
No extension ID needs to be copied. The final installer step opens Chrome's
extensions screen: enable Developer mode and load the copied folder path.
Chrome requires this explicit action for an unpacked extension; the installer
does not bypass browser security or modify Chrome profile files. All native
components are ready before loading the extension.
Administrator rights are not required. Close Chrome before upgrading an already
installed bridge executable. On subsequent updates, run the same installer and
reload the existing extension instead of removing it. Enable WireGuard, WireGuard+, AmneziaWG or other methods in Advanced settings.
`+` uses a relay; availability depends on the selected country and plan.

Starting with 0.10.1, each build environment has a fixed extension ID. Updates
within that environment retain Chrome profile storage even when the unpacked
folder changes. Do not remove the extension or delete its profile storage.

**One-time transition from 0.10.0:** its old folder-based ID differs from the new
fixed ID, even if you overwrite files in the same folder. To keep the existing
backend device, first install the **0.10.0 bridge from your previous archive**
while that old extension is still loaded. Refresh its connection methods so the
bridge seeds the current installation identity. Then close Chrome, install this
0.10.1 bridge for the new extension ID, and sign in to the same account. Preserve
`%APPDATA%\PrettyLisaVPN\ChromeBridge\installation-id` throughout. The old
extension expects its matching 0.10.0 host; do not replace that host before seeding.

Without this transfer, the first fixed-ID installation is a new device; subsequent
folder upgrades keep it without requiring a bridge. Existing duplicate devices
are not merged automatically; revoke only entries you recognize as obsolete in
Devices. Separate Chrome profiles are independent without a bridge; with the
bridge, profiles on the same Windows account share its installation identity.

This is an authenticated loopback HTTP proxy backed by the same encrypted managed
engine as the other clients. It never creates TUN adapters, changes system routes,
system DNS, system proxy or Kaspersky settings. Chrome traffic uses the proxy;
other applications keep their existing route. HTTPS proxy remains available
without this component, including on other desktop operating systems.

The native host runs only while the extension holds its Native Messaging port.
It closes the listener on EOF or after at most 90 seconds without a successful
backend heartbeat (hard host limit: 180 seconds). Private keys and connection
credentials are memory-only. The persistent `installation-id` under
`%APPDATA%\PrettyLisaVPN\ChromeBridge` contains a random UUID, never credentials.
No browsing URLs, destinations, DNS queries or packet contents are logged.

Installation registers `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.prettylisavpn.chrome`
and copies the binary/allowlist to `%LOCALAPPDATA%\PrettyLisaVPN\ChromeBridge`.
To uninstall: disconnect and remove that registry key and binary folder. Preserve
the separate installation identity to avoid creating another account device.

The unsigned executable is built from this repository's exact CI SHA. The private
download catalog includes matching `chrome-sources.tar.gz` with complete corresponding
source and third-party licenses (including MPL-2.0 dependencies). Build with Go
1.27.3: prepare `engines/managed/prepare_core.py`, then from this directory run
`go build -trimpath -ldflags="-s -w -checklinkname=0" .`.

[Download the exact corresponding sources and licenses](SOURCE_DOWNLOAD)
(private dashboard sign-in required; same build as this ZIP).
