# Android testing parity — 1.1.0

**Тестовый контур**; production is the read-only reference. Owner requested on
2026-12-11 that testing no longer lag production feature changes and supplied
Android target **1.1.0**. Testing **1.0.4/code79 → 1.1.0/code80**; production remains
1.1.0/code80. Backend, engines and all other application versions are unchanged.

Production reference: `159539d3ea221430e0810c6a0cde569f82933081`, Android push
`48609409873/1`. Comparison against develop `d23e22626d5182c3c2a8eec6e5a14b691db7a93a`
found only the Firebase 1.1.0 Android changes missing; `engines/managed` is identical.
This task copies the exact Android tree and corresponding workflow changes from
main; it does not merge unrelated backend/website work. The existing Firebase
runtime smoke and source-isolation assertions are included unchanged.

There was no successful **develop push** 1.1.0 publication to reuse. The 1.1.0 Debug
artifact from main has production API origin and is unsuitable for testing. The
new develop build must carry its own source SHA/run/attempt, with
`https://api.test.prettylisavpn.com`, `com.prettylisavpn.android.dev` and the existing
Debug certificate. It upgrades the test installation without replacing production.

Functional source parity does not erase deliberate build-type differences:
Firebase is Release-only. Debug uses the no-op analytics adapter, no production
Firebase SDK/resources and no real analytics uploads. The API/website origin is
chosen explicitly by the existing branch-aware Gradle property. Real VPN/account
logic and the engine source are shared. No OTP/support/payment action is part of
this synchronization.

The paired-publication infrastructure fix is included for develop so the test
publisher's final step downloads/verifies catalog, APK and corresponding sources
through both public A/B entries. It preserves the separate test store and does not
promote a PR/Simulator/failed build or overwrite production downloads.

Validation: exact Android source-tree comparison with production, Android CI unit
and lint/build/package checks, optimized Release runtime smoke, Debug source
isolation, emulator API26/35/36 acceptance and all final HEAD workflows/jobs.
PR builds are preparation only. An approved develop merge and its successful push
build are required before claiming live test publication. Record that actual merge
SHA/build run/attempt and final HTTPS identities in the PR after release, without
relabeling the production build as testing evidence. Physical-phone VPN acceptance
is separate; no phone run is claimed by CI.

Rollback uses the retained test publication snapshot and its original identity;
production and databases are untouched. Keeping future product changes in both
main/develop remains a source promotion responsibility: the publisher checks bytes
and environment, it cannot automatically invent missing product changes.
