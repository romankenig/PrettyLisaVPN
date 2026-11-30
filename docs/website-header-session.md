# Website header session — 1.0.9

Продакшен. Owner-approved PATCH 1.0.8 → 1.0.9. Backend/client versions unchanged.
The header uses server-confirmed session state. The portal shares its existing
logout request/error handling with the header; public pages check overview and
POST logout with the existing same-origin cookie/header contract. No tokens are
stored in browser storage. Failed logout keeps the signed-in control available
for retry; successful logout returns to sign-in. All six existing translations
are reused. Source/build SHA, full CI and publication evidence belong to the task PR.
