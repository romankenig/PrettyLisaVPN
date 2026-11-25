# Android selected-mode DNS diagnosis — 2026-11-25

Scope: **Тестовый контур**. Owner-approved compatible PATCH versions:
Android **0.33.0/code72 → 0.33.1/code73**, managed engine **0.9.1 → 0.9.2**.
Backend/API/schema and other client product versions are unchanged. Shared engine
consumers retain their IPv4-only routing policy; no server IPv6 rollout is added.
The branch preserves PR #135's Android 0.33.0 changes, based on
`b36a84d6090097386409ed56d05df255770c7a89`. Do not discard those changes to publish.

## Observed evidence, not acceptance of the new build

On the owner's Samsung/Android 17, installed Android 0.32.1/code71, Wi-Fi,
selected mode and automatic routing enabled, Yandex Browser reproduced
`ERR_CONNECTION_CLOSED`. The selected services were YouTube, Telegram and ChatGPT;
there was no broad Google/Yandex selection. Accounts and both saved lists were
preserved. The actual connection reported WireGuard through the managed split
engine, although the earlier manual report called the method WireGuard+.

The VPN's DNS was 1.1.1.1 and Android reported validated Private DNS on it.
With Private DNS temporarily disabled, a fresh Yandex search loaded after a browser
force-stop. Restoring the original DNS setting reproduced the same connection
error on another fresh search, while mobile data remained off in both trials.
The original DNS setting was restored before the owner disconnected the phone.
The owner was informed that the temporarily disabled mobile data needed restoring.
Mobile-network testing remains canceled. Google had recovered in the owner's
manual check; no new-build phone success is claimed.

This establishes a repeatable DNS-path dependency. It does not capture the
browser's actual destination or prove which address it chose. No browsing history,
DNS query log, packet capture, credentials or account information is retained in
the repository or added to product logging.

## Confirmed code defect and repair

The Android Builder advertised an IPv6 address and default route while managed
routing deliberately blackholed IPv6. The TUN TCP stack acknowledged an IPv6 SYN
before dispatching to that block. A browser receiving real AAAA via Private DNS
or DoH could therefore select an apparently established IPv6 connection, only for
it to close afterwards. This mechanism matches the DNS comparison; confirmation
that it resolves the owner's browser requires the later physical-device retest.

- Android now configures only the supported IPv4 family. Android's
  [VpnService.Builder contract](https://developer.android.com/reference/android/net/VpnService.Builder#allowFamily(int))
  blocks an unconfigured family. No `allowFamily(AF_INET6)` or bypass is enabled;
  IPv6 does not fall through to the physical network. System/user DNS is unchanged.
- A checksum-guarded MPL core patch lets the TUN handler refuse unsupported TCP
  destinations before SYN-ACK. Its IPv6 refusal leaves IPv4 and other packet-stack
  handlers unchanged. Desktop IPv6 capture routes and the existing IPv6 routing
  block remain in place. This also protects clients that still deliver IPv6 packets
  to the managed stack.
- TCP/UDP support, automatic-route replay rules, selected-domain matching and
  existing FakeDNS/UDP endpoint repairs are retained. No site-specific bypass,
  blanket QUIC block, TLS interception or DNS security downgrade is introduced.

## Initial exclusions

Only new/uninitialized traffic preferences seed `vk`, `gosuslugi`, `dzen`, `ok`,
`mail`, `yandex`, `max`, `ozon`, `rutube`, `wildberries` from the real catalog.
Seeding waits for the complete catalog; saved customized or empty lists remain
unchanged, and users can edit all initial selections. Include defaults remain
YouTube and Telegram. No account migration or backend follow-up is required.

## Verification and handoff

The packet regression failed against engine 0.9.1: IPv6 SYN received SYN-ACK
(`0x12`) instead of RST/ACK (`0x14`). It passes with the patch, along with IPv4 and
an unrestricted IPv6 packet-handler control. Local direct TLS and UDP FakeDNS
tests exercise include/exclude automatic routing without public sites.

The emulator smoke suite now starts the real packaged engine with an RFC 5737
reserved endpoint and checks that the TUN exposes only IPv4 and an IPv6 socket
fails before handshake. This uses no real account/server and is separate from
live VPN/site acceptance. Default-list tests cover incomplete catalogs, persistence,
customization and deliberate clearing. Record final local/CI results, verified
product HEAD, actual build SHA/run/attempt and artifact identities in the PR after
the final push; a temporary PR merge SHA is not the product branch HEAD.

The phone was disconnected at the owner's request. Repeat on the matching new
APK as an in-place update: same Wi-Fi, account, saved selections, server and
protocol; original Private DNS, include mode, automatic on; force-stop Yandex
Browser and open new Google/Yandex searches. Then compare automatic off and
restore it. Check YouTube playback and ChatGPT as controls and exclude mode for
regression. Full-VPN Ozon's previously observed site-level block is separate and
is not claimed fixed here. See [earlier evidence](android-routing-diagnostics.md).

Publication uses the verified develop client publisher only after integration;
PR builds are not stable dashboard downloads. PR #135 is the dependency for the
0.33.0 baseline. No production/main merge, tag or backend deployment belongs to
this repair.

## Verified integration record

Product changes: `6b956856972c732803ca15d4361fc8a017034b42`; final PR #136
HEAD: `d08fbc92d25a3abdaacf178ae23ae59dc9b18d79`. Its actual Android PR build used
temporary merge SHA `f431b4204c8aa166179b811964767db79d7e4d24`, run
`45639467007`, attempt `1`, version `0.33.1`, code `73`. The PR tree and actual
build tree were compared and are identical.

All six latest-HEAD runs succeeded: Android PR `45639467007` and push
`45639452086` (API 26/35/36 each), managed engines `45639466863`, Windows client
`45639466534`, Windows UI review `45639466466`, and Apple `45639466594` attempt
`2`. Apple's first attempt could not acquire a hosted ARM runner; the successful
retry completed both native UI suites and exact Simulator-package acceptance.
The paginated Actions audit also checked all 23 jobs/check-runs and six check
suites. Only non-release publication and dispatch-only live Android jobs skipped.

GitHub wrote develop merge `6bda45617f3a64e6628304d61feef5bd61018f14` after an
interrupted API response. Its parents and tree confirm the integration, but the
PR state and push workflows did not update. A documentation-only follow-up push
records this evidence and restarts the ordinary develop publisher workflow;
component versions stay unchanged. This is not permission to publish a PR or
manual build. The PR records the final successful develop HEAD, run/attempt and
download digests after publication. Physical-device acceptance remains pending.
