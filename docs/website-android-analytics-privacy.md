# Website 1.0.16 — Android analytics disclosure

Тестовый контур, затем Продакшен. Public website only: 1.0.13 → 1.0.16 on
develop, 1.0.15 → 1.0.16 on main. PATCH for a localized policy clarification.
All clients and backend: version unchanged. No migration or analytics changes.

The six privacy pages explain analytics collected when the Android app opens,
the app-instance identifier, Google as the recipient, disabled advertising
features, and what the app does not send to Firebase. See the
[Android analytics handoff](android-firebase-analytics.md). The text does not
assert an unverified GA4 retention period, opt-out option or legal basis.
The privacy revision date is independent of the other legal documents.

## Release verification

Run the website syntax checks, test suite and static build. The targeted test
checks both new clauses and the scoped revision date on all six rendered routes.
Review the live signed-out test routes before promotion. Use the exact producing
source SHA, workflow run and attempt and verify the paired production static
origins and signed-out policy after publication. Capture actual results in the PR;
a build or legacy deployment job alone does not prove public publication.
No backend follow-up.
