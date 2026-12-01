# PrettyLisaVPN Chrome Bridge 0.10.1

Windows x64: extract the complete Chrome ZIP, then run `native/install.cmd`.
Select a native method in **Settings → Connection methods**, expand its setup
instructions, and paste the extension ID shown there.
Administrator rights are not required. Close Chrome before upgrading an already
installed bridge executable. Reload the extension, refresh connection
methods, then select WireGuard, WireGuard+, AmneziaWG or another method.
`+` uses a relay; availability depends on the selected country and plan.

Upgrade an unpacked extension by replacing files **in its existing folder** and
clicking Reload in `chrome://extensions`. Install this bridge before moving to a
different folder: its first login seeds the persistent Windows-user identity from
the existing extension installation. Subsequent folders reuse that identity.
Existing duplicate devices are not merged; revoke obsolete entries in Devices.
Separate Chrome profiles on the same Windows account share this device identity.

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
