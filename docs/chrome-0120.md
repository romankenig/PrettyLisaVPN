# Chrome 0.12.0: paired transports and service selection

Тестовый контур. Owner-approved Chrome 0.11.1 → 0.12.0; backend 1.4.0,
Android, Windows and managed engine versions unchanged. No schema changes,
production deployment, system tunnel or Kaspersky configuration changes.
Baseline: b688a3ef52f8559fddcf75799d0cd1b653b543ec. Final product HEAD,
build SHA/run/attempt, complete Actions audit and publication evidence belong
in the task PR; local validation does not prove a deployed/live VPN connection.

## Connection selection

The last verified, still checked and usable method is first. Otherwise/default
order is WireGuard/+, AmneziaWG/+, VLESS Reality/+, VLESS TLS/+, VMess TLS/+,
Shadowsocks 2022/+, Hysteria/+, Hysteria 2/+, Hysteria 2 Salamander/+, SSTP/+,
SoftEther/+, HTTPS proxy. A relay remains adjacent to its direct method unless
remembered success moves that one method first. Manual selection still applies.
Successful-method persistence already existed; this task fixes loading a lone
remembered success and adds restart/failed-attempt coverage. Attempts, allocation
and a listening native port never count as verified success. Existing successful
preferences remain valid; the default native method becomes WireGuard.

## Service selection

Home → traffic mode → expandable multi-select, search, grouped scrollable list,
custom domain masks → save/cancel. Escape dismisses the draft and returns focus.
Groups follow Android ServiceGroups: selected alphabetically; top ten by popularity
rank (Russian exclusions use whitelist category); remaining names alphabetically
with locale-aware collation. Selected/catalog duplicates appear once. Local CC0
Simple Icons and the existing branded badges match the shared client assets;
unknown catalog icons use the shared globe fallback. No external logo request.
Service spelling is preserved instead of global lowercase typography.

Fresh local preferences carry a pending-default marker. Once a complete catalog
is available, include starts with YouTube/Telegram; exclude starts with VK,
Gosuslugi, Dzen, OK, Mail, Yandex, MAX, Ozon, Rutube and Wildberries, matching Android.
Existing preferences and explicitly saved empty lists are preserved. An incomplete
catalog keeps the marker for a later retry; explicit editing ends automatic seeding.
This is client-local preference initialization, as in Android, not a new backend
account setting. DEMO remains full traffic only. Routing policy and API unchanged.

## Protocol size experiment

Same Go 1.27.3 windows/amd64, CGO disabled, trimpath, stripped Windows GUI executable,
version 0.12.0, identical tar entry and LZMA preset 9, then ZIP deflate 9:

| Variant | EXE bytes | bridge.tar.xz bytes | ZIP member bytes (including headers) |
| --- | ---: | ---: | ---: |
| Full | 32,118,272 | 8,860,296 | 8,863,139 |
| Without Shadowsocks, SoftEther and SSTP implementations | 31,453,184 | 8,693,376 | 8,696,169 |

Savings: 166,970 bytes (0.167 MB / 0.159 MiB). Unchanged archive members cancel out.
The isolated Go overlay removed managed SSTP/SoftEther imports/configuration,
Shadowsocks registration and Xray Shadowsocks config builders (including legacy
Shadowsocks, so this is a conservative upper bound for just the requested methods).
No experimental overlay or removal is shipped; all requested methods stay because
savings are below 1 MB. Browser assets are not responsible for the native payload.

## Validation

Unit coverage: paired ordering, checked/native filtering, proven-success priority
and restoration, failed attempt retention, one-time defaults, incomplete catalog,
locale grouping and casing. Installed Chromium review checks real MV3 UI with a
mock API: default selections, search, icons, casing, custom masks, save/reload,
Russian exclusions and Escape. It does not claim live VPN acceptance. Relevant
lint, formatting, TypeScript, Vitest and Go checks plus all remote workflows are
required before merge; final status and publication hashes are recorded in the PR.
