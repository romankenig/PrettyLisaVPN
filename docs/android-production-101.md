# Android 1.0.1 and production parity

Тестовый контур и Продакшен, owner authorized 2026-11-26. Android 1.0.0/code75
→ 1.0.1/code76 (release defect fixes), website tested 0.9.0 → 1.0.0 and backend
tested 0.56.0 → previously approved 1.0.0. Production before rollout: backend
0.54.3, website 0.7.2. Engine 0.9.2 and other clients are unchanged.

## Evidence and fix

Published Android source `1660bfe3068e792feb7cf72382dccb2bbcd95b1e`, push build
45803910676/1. Its R8 mapping renames RoutingPolicy.mode/domains/ipv4_cidrs/
automatic_route to a/b/c/d. Both managed and routed WireGuard serialize this
object with Gson; native ParseProfile rejects the resulting routing object.
The old smoke harness only exercised persisted TrafficSelection and JNI loading.
Keep the engine protocol model and test its real constructor/serialized field
names in the optimized release for all three modes and both automatic settings.
No engine modification and no return to minute-long per-method waits.

## Registered device replacement

Android scoped ID and package/signature changes cannot prove a shared physical
phone. The devices page therefore offers an explicit same-phone confirmation.
Authenticated POST /devices/{device_id}/replace requires confirm_same_device=true,
same account, two Android entries and a live current session; DEMO is excluded.
No automatic matching by name/model. The current session/device remains intact.
The old entry and its sessions are revoked through existing lifecycle rules;
VPN cleanup retains outstanding quota reservations until actual peer removal.

Migration 0056 records source → current device. A future OTP login with the old
installation UUID reuses the canonical entry instead of consuming another slot.
User locking serializes replacements/registration; retries are idempotent, chains
are flattened, cross-account targets and conflicting existing links are rejected.
Historical rows remain. Downgrade refuses to delete used replacements. Apply to
both shared-data APIs before enabling the new UI operation; rollback must preserve
installation resolution. Existing DEMO identity rules from 0055 remain separate.

## HTTP chronology

Only PrettyLisaVPN-owned HTTP clients are observed. The local bounded journal
records method, a fixed operation enum, status, elapsed completion and duration
to response headers. No URL, query, request/response body, token, OTP, device ID,
or traffic destination is stored. It does not capture other apps, packet contents
or a retrospective complete history from Android 1.0.0. USB QA may explicitly run
DeviceDiagnosticExport, signed with the same private key, to read this journal;
the harness is not part of the shipped APK and does not upload anything.

## Rollout and acceptance

Keep existing databases, account/DEMO secrets, paid periods, pending payments and
provider adapters. Deploy tested backend 1.0.0 to both API hosts with new DEMO
migration admission initially disabled; confirm migration head 0056 and real
/version + /ready before enabling admission. Publish matching website 1.0.0,
confirm production portal renewal/cancellation capabilities without charging or
cancelling a real subscription. Then install the final signed Android 1.0.1 over
1.0.0, preserve the current account and traffic selections, test Wi-Fi VPN and
record HTTP chronology. Publish exact verified APK/source and verify standby.

This source document is a plan, not deployment evidence. Exact final HEAD, all
CI runs/jobs/checks, APK signature/hash, physical acceptance and runtime/standby
identities are recorded in PR #139 and the local delivery receipt after execution.
