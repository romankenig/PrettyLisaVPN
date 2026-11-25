# PrettyLisaVPN managed engine (in development)

Isolated engine, version 0.9.2. Xray-core 26.10.21 is pinned to source commit
`1b1647cd9ddf0abc34b981d4611fc03bcac1ca74` in go.mod/go.sum. The adapter is MIT;
Xray is MPL-2.0. The unpublished sing-box implementation was removed following
the owner's decision. No sing-box, sing-openvpn or sing-openconnect is linked.
REALITY's transitive LGPL rate limiter is replaced by the small, independently
implemented MIT adapter in `compat/ratelimit` (only the two required methods).
NAT-PMP is pinned to Apache-2.0 commit `2c56765bf4dfd2c849263d5f1b4eeef8fea74214`
with its complete license text.

Android and Windows wiring and opt-in authorization for ten managed families are
implemented. Transport acceptance and rollout evidence are recorded in
[the transport handoff](../../docs/managed-transports.md) and its linked PR.
Version 0.4.0 adds optional device-owned domain routing for WireGuard and every
managed family; full tunnel remains the default. See the separate
[split-routing handoff](../../docs/split-routing.md) for behavior, limitations and
the current task's acceptance evidence.
Version 0.9.2 rejects unsupported IPv6 TCP at the TUN SYN instead of accepting a
connection that the IPv6 routing block will immediately close. The shared packet
stack keeps IPv6 support for other handlers. Android also blocks the unsupported
family at VpnService configuration time. See the
[selected-mode DNS diagnosis](../../docs/android-selected-direct.md), including
the verified PR source/build identities and physical-device acceptance limits.
Version 0.9.1 preserves real IP destinations when TLS names are used only for
routing and restores the original UDP reply endpoint after WireGuard/FakeDNS
resolution. The matching Amnezia adapter retains the same behavior. See the
[Android routing diagnosis](../../docs/android-routing-diagnostics.md).
Version 0.5.0 adds catalog-owned IPv4 network rules for native Telegram traffic
and reserves ifconfig.me for VPN egress in both split modes. See
[Telegram routing and locations](../../docs/telegram-service-routing.md).
Linux builds include the isolated server binary; automatic desktop client routing
targets Windows, not a Linux product release.

Version 0.6.0 adds `cmd/pl-apple`, a Darwin/iOS C archive used by the Apple
Network Extension. Its bounded socketpair receives packets through the public
`NEPacketTunnelFlow` API; no private utun descriptor lookup is used. The existing
typed profile and transports are reused, with no system route/DNS mutation by
the core. See [Apple acceptance](../../docs/apple-vpn-handoff.md). Physical
iPhone and signed macOS VPN acceptance are separate from compilation.

The private protocol is newline-delimited JSON on inherited stdin/stdout:
`version`, `start` with a typed `profile`, `status`, `stop`. No listening API,
arbitrary paths, scripts or raw Xray JSON. Profiles must come from authenticated
server session authorization. A country field is not proof of endpoint ownership.
Credentials stay in memory and never enter command lines or logs. EOF exits and
closes the tunnel. The Windows host must use a kill-on-close Job Object and kill
the helper if bounded cleanup fails. RUNNING is not proof of connectivity.

The generated profile supports WireGuard, AmneziaWG, SSTP, native SoftEther, VLESS/TLS, VLESS/REALITY/Vision,
VMess/TLS, Trojan/TLS, Shadowsocks AEAD/2022, Hysteria 1/2 and Salamander. The TLS
proxies additionally support WebSocket, gRPC, HTTPUpgrade and XHTTP. Old HTTP/2
and QUIC transport names are rejected, not silently mapped to a different wire
format. Hysteria 1 uses its distinct protocol-v3 adapter; SSH, UoT and other
article families need separate adapters.
OpenVPN/OpenConnect GPL libraries are not part of this component.

All application packets, including DNS to 1.1.1.1, use the selected encrypted
outbound. Uplinks are IP addresses; SNI does not require direct DNS. Android
blocks unsupported IPv6 before TUN; clients with IPv6 capture routes reject its
TCP handshake inside TUN until the nodes provision that family. No sniffing,
access/DNS/error logging, direct fallback or insecure TLS setting is exposed.
Windows uses Xray's TUN routing and DNS/WFP protections. The parent must provide
the vetted Wintun distribution and required privileges before enabling it.

```text
python prepare_core.py
go test ./...
go vet ./...
go build -trimpath ./cmd/pl-engine
```

Go 1.27.3. CI checks dependency licenses against MIT/MPL-2.0 and permissive
BSD/Apache/ISC licenses, failing on GPL/AGPL or unknown licenses. It does not
replace redistribution obligations: ship the exact dependency notices and
corresponding MPL source with a binary release, including any modified files.
The current workflow builds and tests; it does not publish a release.
`prepare_core.py` verifies the pinned upstream checksum and makes a private
generated copy, fixing two unsynchronized Hysteria 2 shutdown flags with atomics,
bounded gRPC shutdown, Android physical DNS, WireGuard UDP reply addresses and
unsupported TUN TCP family admission.
It leaves the shared module cache untouched. Builds fail if this copy is absent;
race tests remain required. Exact modified MPL sources and the reproducible patch
are included in every corresponding-source archive.
Android linker options follow [libXray's Android builder](https://github.com/XTLS/libXray/blob/main/build/app/android.py):
the pinned anet dependency references Go's internal IPv6 zone cache, requiring
`-checklinkname=0`, and native libraries use 16 KiB page alignment. Changes to the
Go version must repeat native ABI/device checks; package-only compilation is
not sufficient to verify linkage.

The Android service source is in `apps/android/app/src/main/java/com/prettylisavpn/engine`
inside the single `:app` APK. Its private
`:engine` process owns one VpnService, protects uplink sockets and duplicates the
application-owned TUN descriptor. The UI process never loads a native Go library.
Historical plan configuration remains covered by encrypted TCP/UDP tests, but
current authorization exposes one selected listener per lease. The main server
renews a bounded deadline; revocation closes the process and accepted sockets.
