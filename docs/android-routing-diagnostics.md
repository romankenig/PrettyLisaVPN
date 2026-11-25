# Android routing diagnosis — 2026-11-25

Scope: **Тестовый контур**. Read-only Ozon checks also use the existing shared
**Продакшен** VPN exits; their configuration, peers and application services are
not changed. The owner postponed phone retests and canceled mobile-network tests.

Owner-approved compatible PATCH versions: Android **0.32.0/code70 → 0.32.1/code71**,
managed engine **0.9.0 → 0.9.1**. Backend, database schema, other clients and all
API contracts are **version unchanged**. No backend follow-up is required for
these two engine fixes. Baseline source is develop
`74662512a985be8e04ab5898dde9dd68e53da2b0`; the tested phone had Android 0.32.0/code70
and reported backend 0.55.0. Those observations do not validate the new build.

## Evidence and fixes

1. Automatic direct routing incorrectly re-resolved `RouteTarget`, the sniffed
   routing-only name, and overwrote an application's real IP. Such a name can be
   an ECH cover name or CDN alias rather than the address the application chose.
   A real local TLS handshake with a valid IP and an unresolvable routing-only
   SNI failed with EOF before the fix and passes after it. The engine now resolves
   only domain-valued `Target`; FakeDNS already places its authoritative domain
   there. Real IP destinations remain intact on both route attempts.
2. The pinned WireGuard outbound returned a UDP reply's resolved server IP rather
   than the application's original FakeDNS endpoint. A real encrypted loopback
   WireGuard peer, tunneled DNS resolver and UDP echo socket reproduced this in
   strict and automatic selected routing. Payload arrived with the wrong source
   address, which a connected application socket can reject. The reproducible,
   checksum-guarded MPL patch restores the original endpoint only for a reply
   from that flow's resolved peer. The existing Amnezia copy gets the same fix.
   Another UDP source must retain its actual address, covered by socket tests.

These are confirmed engine defects, not proof that every observed phone failure
had the same cause. Browser DNS caches, site behavior and the varying AUTO exits
remain factors for the controlled retest. No observed browsing history, DNS names,
URLs, packet contents or credentials are added to product logs or analytics.

## DNS, rules and address families

- Include/exclude remain independent saved lists. A plain domain is exact;
  `*.example.com` covers subdomains. No saved service or mask is edited.
- The catalog's YouTube preset contains `googlevideo.com` and subdomains as well
  as the page/image/API domains; adding broad Google/Yandex exclusions is not
  justified by the evidence. Saved device snapshots were not extracted during
  this diagnostic task; the phone was disconnected.
- FakeDNS answers have a one-second TTL in the pinned core, and mappings belong
  to the running tunnel. A browser can retain stale addresses across a mode
  change; restart the browser during controlled acceptance.
- IPv4 routing and Android physical-network DNS remain in place. IPv6 and
  unknown FakeDNS addresses remain blocked. This task does not enable server IPv6.
- TCP and UDP remain supported. No global QUIC block or TLS interception is added.
  Automated tests cover routing, DNS fallbacks, strict probes and unsafe-replay
  protection; they do not replace playback acceptance on the physical phone.

## Ozon exit comparison

Anonymous HTTPS GETs used the same mobile User-Agent, language and an in-memory
cookie jar, directly from each exit. No account, browser cookies or purchase flow
was used. Only status, elapsed time and block/challenge classification were read;
no production setting was changed.

| Exit | HTTP result | Observation |
| --- | --- | --- |
| Netherlands, timeweb-nl-001 | 403 | “Похоже, нет соединения”; asks to disable VPN |
| Germany, de1 | 403 | Same VPN warning |
| Austria, netcup-aut-001 | 403 | Same VPN warning |
| Russia, timeweb-rus-001 | 403 | Antibot challenge; no VPN warning |

DNS, TCP and TLS succeeded on all four exits. The same three foreign exits reject
these requests at HTTP level, so the observed problem is not unique to the Dutch
exit and is not a total loss of connectivity. The result does not isolate IP
reputation from geography or bot detection, and the Russian challenge is not a
successful catalog load. No claim is made that swapping countries fixes Ozon.

Automatic routing stops after the first server response and does not reinterpret
encrypted HTTP 403 as a transport failure. Retrying arbitrary authenticated
requests through another route is outside this repair. The owner's existing
exclude list already contains Ozon; that route passed the earlier Wi-Fi test.
Full VPN remains subject to the site's policy. No hidden Ozon bypass is added.

## Verification and next acceptance

Local validation: `python -m unittest prepare_core_test`, checksum-verified core
preparation, `go vet ./...`, `go test ./... -count=1`, `gofmt`, Ruff on the changed
Python files, and a native helper build reporting engine 0.9.1 all passed.
The TLS and encrypted WireGuard/FakeDNS regressions were observed failing before
the repair and passing after it. CI adds race coverage for the new UDP scenarios.

Branch: `codex/android-routing-diagnostics`. Record the verified source HEAD,
actual build SHA/run/attempt, artifacts and all final CI jobs in the PR after the
last push. A PR merge-build SHA is distinct from the source HEAD. Merge,
publication and deployment have not been requested. Download links are not
replaced by preview artifacts; the shared publisher runs after an approved merge.

On the owner-authorized next phone test, install the matching 0.32.1 build as an
update, keep the current account and saved lists, and use Wi-Fi only. Fix the same
exit/protocol for each comparison and restart Samsung Internet after each mode
change. Recheck YouTube page and two videos in selected/exclude modes; Google and
Yandex results in selected mode; ChatGPT as a control; and Ozon with full VPN vs
the existing exclude rule. Capture whether automatic routing is enabled without
changing it silently. Gosuslugi after login remains a separate manual check with
USB debugging disabled, as the native app refused debugging during the first run.
