# Android Firebase Analytics — 1.1.0

Продакшен; verification in Тестовый контур. Owner approved Firebase terms and
Android 1.0.4/code79 → 1.1.0/code80 on 2026-12-10. MINOR adds app analytics.
Backend, website and other clients: version unchanged. No schema/API changes.

Registered `com.prettylisavpn.android` as PrettyLisaVPN Android in the existing
GA4 property 569022551. Android stream: 16522189251. Firebase project:
`prettylisavpn-website` (678287763275), app:
`1:678287763275:android:569e6cd7f888c69e34aace`.

## Integration and scope

Firebase Analytics uses BoM 34.0.0 (Analytics 23.0.0, compatible with the existing
Kotlin 2.1 compiler) and releaseImplementation only. Public client
integration pins Fragment 1.8.8 to preserve existing Activity Result permission
flows; Play Services otherwise introduces the obsolete Fragment 1.0 dependency.
Public client
configuration from the downloaded google-services.json is represented by Android
resources in src/release/res/values/firebase.xml. This is the documented
[resource-based setup](https://firebase.google.com/docs/projects/multiprojects),
avoiding a fake Firebase registration/configuration for the .dev package.
The client API key is a Firebase public app identifier, not a service-account key.
Never add service-account credentials to the app.

FirebaseInitProvider initializes the default app. Collection defaults off until
the real MainActivity starts; release instrumentation does not enable collection.
Debug builds use a no-op adapter and contain neither SDK nor production resources.
The SDK records app lifecycle events (first_open, session_start, user_engagement,
app_update). No custom events, account IDs, emails, VPN destinations, DNS, packet
contents, selected services or support messages are passed to Firebase.
Advertising ID and ad-services permissions are removed; ad storage, ad user data
and personalization are denied. Automatic screen reporting is disabled.
SDK failure must not block opening the application. No Firebase Auth, database,
Crashlytics, Performance Monitoring or billing products are enabled.

## Verification and release

Run the Android workflow's unit/lint/build/package gates and optimized release
runtime harness. The harness asserts the installed Firebase identity, provider,
privacy metadata and absent advertising permissions; packaging checks assert
the SDK is absent from every debug APK. Existing emulator coverage remains.

Actual product SHA, CI run/attempt, artifact and observed collection evidence
belong in the PR after the last push. Registration alone does not prove receipt
of events. No Android device is currently attached locally. End-to-end receipt
requires starting the matching signed 1.1.0 release and checking GA4 Realtime or
Firebase DebugView; enable debug mode on a dedicated test device, then remove it.
The opt-in Android workflow_dispatch input `firebase_analytics` launches the
current optimized release on its disposable CI emulator, enables DebugView mode
before launch (excluded from normal reports), and requires Google's HTTP 2xx
upload acknowledgement. Only a fixed success receipt is retained, never raw logs.
Ordinary push/PR checks do not enable collection or contact Analytics.
Do not substitute a historical APK. Existing installed 1.0.4 cannot send Firebase
events and needs an approved 1.1.0 publication/update. No backend follow-up.
