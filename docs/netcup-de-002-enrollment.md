# netcup-de-002 — PREMIUM enrollment, 2026-11-28

Scope: **Продакшен и Тестовый контур**, using the existing
[shared control plane](shared-control-plane.md). The owner requested this node,
approved reinstalling its Debian 13 system as Ubuntu 24.04, and selected a final
capacity of **10 concurrent connections**. Installation followed
[server enrollment](server-enrollment.md). No new VPS was purchased.

## Identity and access

| Setting | Verified value |
| --- | --- |
| Name / credential alias | `netcup-de-002` |
| Node UUID | `50754ae8-e24b-4cf0-89e0-7984c448886d` |
| Provider server | `v2202611417978568284`, Netcup SCP `997505` |
| Location | Nuremberg, Germany, `DE` |
| Public host / expected exit IPv4 | `62.83.148.70` |
| Group | `PREMIUM`, `is_available_for_free=false` |
| Capacity | 10; owner-selected admission limit, not a ten-user load-test result |
| OS / architecture | Ubuntu 24.04.5 LTS, x86_64 |
| Resources observed | 1 vCPU, 961 MiB RAM, 29 GiB root filesystem, no swap |
| WireGuard | `pl-wg0`, `10.88.9.1/24`, UDP 51820, MTU 1380 |
| Managed identity | `server_name=api.prettylisavpn.com`, `reality_target=95.140.152.42` |
| Browser proxy | `proxy_host=62.83.148.70`, trusted exact IP SAN |
| Verified ED25519 fingerprint | `SHA256:dFaiLD5pklXYh0YfGyBwDt1OZGuAgIk28uAfg0QpfEs` |

The owner supplied the new SSH fingerprint from the Netcup console after the
reinstallation. It matches the network key, which was pinned before SSH
authentication. The existing local administrative public key was restored by
the installation script; private keys and passwords were not placed in that script.

The shared worker public key was appended to root authorized_keys with source
restriction `95.140.152.42,5.129.211.150`. Both controllers' private inventories
and known_hosts were updated under the enrollment lock, preserving existing
entries and private backups. Both pinned worker logins succeeded. Graceful,
sequential worker-only restarts loaded the new alias before registration; no
fleet CONFIGURE/CHECK operation was running at the preflight inspection.
The backend, reverse proxy and application images were not replaced.

## Versions and artifact identity

**Version unchanged**: backend source 1.2.0 → 1.2.0; all clients, website,
dashboard, API contracts and database schema unchanged. This task changes
runtime fleet configuration and documentation only. No client rebuild or
download publication is needed. Documentation base:
`5d660fb5b22b30893b8ffe2b0748af8f813ca279`.

| Controller | Actual source and build |
| --- | --- |
| Production `95.140.152.42` | `9010a3886576c5d882bc0ae216a3bba35d853371`, [Backend run 46121056523](https://github.com/romankenig/PrettyLisaVPN/actions/runs/46121056523), attempt 1 |
| Testing `5.129.211.150` | `5d660fb5b22b30893b8ffe2b0748af8f813ca279`, [Backend run 46122274313](https://github.com/romankenig/PrettyLisaVPN/actions/runs/46122274313), attempt 1 |

Runtime versions remained `1.2.0+g9010a3886576c5d882bc0ae216a3bba35d853371`
and `1.2.0-dev.46122274313+g5d660fb5b22b30893b8ffe2b0748af8f813ca279`.
Both use `environment=production` as required by the shared-control-plane policy.
Their node helpers and bootstrap playbook have identical hashes. Installed node
helpers match those deployed sources; the engine matches the existing production
worker artifact. This task does not claim a new engine build.

| Installed artifact | SHA-256 |
| --- | --- |
| `node.py` | `2945d0c3e632881d0b12ed3d4dfdf378efc46303b7779737256dfe2ba7ea113c` |
| `managed.py` | `e22d506b1bc1fda2bebee4c9c032555b0a8914b3eeae01098b8782f65e4c4a85` |
| `browser_proxy.py` | `e224547860fd2cad5414acce3e2b18b97f42c8ceafd9c709752531a117bea865` |
| `pl-node-engine` | `1a418b17d0e9ac4dc1fa695ad1becc10d2b32706ffe7845d3db05e8fb9092434` |

Final documentation HEAD and the complete Actions/checks audit are recorded in
the task PR, separately from the deployed application build identities above.

## Verification in UTC

| Operation | Result |
| --- | --- |
| WireGuard configure `73182747-ed07-4f5c-b1f8-fe13f444d586` | SUCCEEDED, 12:16:48 |
| WireGuard check `4f7bf8fe-c071-4a1b-b558-2102c66f4759` | SUCCEEDED / HEALTHY, 12:17:09, RU → new DE |
| Managed configure `df4c57d2-3cf4-41c1-903d-6319687f1e64` | SUCCEEDED, 12:18:08 |
| Scheduled managed check `c4286b4e-b5e7-44a6-ae7b-fc24931b4799` | SUCCEEDED / HEALTHY, 12:21:00, existing Netcup DE → new DE |

Both methods reached `READY`, with recurring checks scheduled. Checks confirmed
handshake, DNS, HTTPS, expected egress and temporary-grant removal. Twelve
additional synthetic checks passed between 12:19:34 and 12:20:01: the new node
as a WireGuard origin, plus incoming AmneziaWG, SSTP, SoftEther, VLESS Reality,
VLESS TLS, VMess TLS, Shadowsocks 2022, Hysteria 1, Hysteria 2,
Hysteria 2 Salamander and HTTPS proxy. These checks acquired bounded node locks
and confirmed cleanup after each probe.

Both production and testing admin APIs independently returned this same node
UUID, `PREMIUM`, capacity 10, `is_available_for_free=false`, and available/HEALTHY
status. The shared scheduler continues running independently of this operator session.

A separate temporary HTTPS-proxy grant was tested directly from the Windows
workstation using normal proxy and destination TLS verification. The fixed
synthetic public-IP check returned `62.83.148.70`; the grant was then confirmed
removed. No SSH tunnel or system-wide workstation VPN switch was used.
This is transport acceptance, not a fresh OTP flow, client UI regression, relay
protocol matrix or ten-user load test. Existing Germany Free nodes remain
available to Free users; this new node's Premium-only flag does not hide Germany.

## Certificate and final operation

The IP-certificate Ansible playbook completed with 10 successful tasks, no failures
and no unreachable hosts. Let's Encrypt YE2 issued the exact `62.83.148.70` IP SAN,
valid from 2026-11-28 11:19:00 through 2026-12-05 03:18:59 UTC. System trust-chain
verification and renewal dry-run passed. The four-hour renewal timer is enabled
and active; TCP/80 remains available for HTTP-01.

WireGuard, the independent cleanup timer, measurement service and certificate
renewal timer are enabled/active. Final inspection found no outstanding customer
leases and zero authorized/active WireGuard or managed customer grants. Available
RAM was approximately 582 MiB; the checked kernel journal had no recent OOM entries.

No additional backend implementation or application deployment is needed.
Long-term availability history must accumulate naturally. A future retirement
must drain and confirm removal of customer grants before removing either
controller's inventory entry; restoring an old inventory alone is not rollback.
