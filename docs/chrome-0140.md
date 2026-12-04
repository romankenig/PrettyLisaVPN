# Chrome 0.14.0 — locations and selective routing

Тестовый контур only. Approved Chrome 0.13.2 → 0.14.0 (MINOR: route-specific
location UI); backend 1.4.1, website 1.0.10 and all other clients unchanged.
No schema, endpoint, native protocol or system routing change. Kaspersky is not
controlled or modified. Owner performs live connection acceptance manually.

## Implemented

- Home adds a muted first-connection timing hint. A terminal FAILED state offers
  Connect again; an ongoing method retry still offers Disconnect to cancel it.
  Existing fail-closed protection and pending server cleanup are preserved; a
  new connection cleans the previous lease before allocating another.
- Include mode: main location is direct, service block is VPN. Exclude mode:
  main location is VPN, service block is direct. All mode has only the main VPN
  location while connected. No city is inferred from the chosen server country.
- Public location lookups are independent of connection proof and bounded to
  three seconds/provider and 16 KiB. As in Android, direct lookup falls back
  from ipwho.is to ipinfo.io. VPN metadata is keyed to the IP already verified
  by the authenticated backend probe; disagreement is discarded. Metadata
  outages keep the proven VPN IP, with unknown region; they never disconnect VPN.
  Popup lifetime/route changes abort stale lookups. No account headers or
  browsing destinations are sent to metadata providers or written to logs.
- PAC explicitly routes metadata providers directly in all modes. Thus those
  two hosts are metadata exceptions; querying a proven VPN IP does not require
  changing proxy settings or exposing other sites. The normal network route
  may itself include another VPN; "direct" does not mean bypassing Kaspersky.
- Fixed a controller override that discarded the saved automatic-route setting.
  User-enabled opposite-route fallback now activates only after strict VPN proof.
  Disabled fallback stays disabled. The proof host always uses VPN without DIRECT
  fallback. Connection retries before proof remain strict. Healthy heartbeat
  checks do not reinstall PAC. Host comparison normalizes terminal DNS dots.

## Validation and limits

Unit tests cover metadata fallback, cancellation, invalid responses, mismatched
IP and preserving a known IP when geo lookup fails. Controller tests cover saved
automatic routing on/off, strict initial proof and no redundant PAC installation.
Isolated Chromium tests exercise include/exclude route switching with loopback
proxy/direct servers, opt-out and strict probe behavior. UI fixtures check both
location blocks, translations, the timing hint and FAILED Connect action.
These tests do not prove live VPN reachability. In particular the previous
Windows WireGuard+/Kaspersky issue is not claimed fixed, and the owner's reported
exclude-mode outage needs manual confirmation on the published candidate.

The PR records final product HEAD, CI build SHA/run/attempt, all workflow results
and publication status. Local fixture screenshots use synthetic IPs/cities.

## Manual acceptance

1. Confirm Chrome 0.14.0 and test backend. First connect shows the muted hint;
   ongoing retries can be cancelled. After all methods fail, button is Connect;
   retry must start a new attempt, without endless spinner or duplicate device.
2. Include YouTube/Telegram: ordinary sites use the normal IP (main block);
   selected services use VPN (service block). Compare actual site access/IP,
   not just the location labels. Disconnect restores the previous browser route.
3. Exclude a reachable local service: it stays direct, other sites use VPN;
   main location is VPN and service-block location is direct. Repeat after
   changing include → exclude and reopening the popup.
4. Repeat exclude with automatic routing off, then on. Off must keep the strict
   chosen route. On allows the browser's opposite-route connection fallback;
   that fallback can reveal the normal IP, as explained in Advanced settings.
   It cannot make a failed VPN proof count as a successful connection.
5. If the first geo provider is unavailable, direct location should use its
   secondary provider. If metadata is wholly unavailable, loading must end,
   unknown fields show unavailable, the proven VPN IP remains and VPN stays up.
6. If an outage persists, report method, mode, automatic-route setting, one
   non-sensitive example service, elapsed time and whether Kaspersky was active.
   Do not send OTPs, keys, tokens or browsing-history exports.
