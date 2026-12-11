# Target-button confirmations

Scope: Тестовый контур and Продакшен, including both production application hosts.
The owner explicitly selected PATCH increments for this correction:
backend 1.6.1 → 1.6.2, dashboard 0.22.0 → 0.22.1, Windows/Android 1.1.0 → 1.1.1,
iOS/macOS 0.9.0 → 0.9.1, Chrome 1.3.1 → 1.3.2. Android versionCode 80 → 81.

## Meaning

«Подтверждено» counts distinct accounts for which the server accepted an explicit
target-button event. External link buttons count after successful browser handoff;
internal primary actions count when activated. Dismiss-label buttons (including
«Понятно»), the close icon, Escape/Back, passive display and API delivery do not
count. The control's role matters, not its translated label. This does not prove
reading, loading the destination, installation, payment or another downstream result.

The first action for an account/message/revision supplies its timestamp. Repeated
clicks, retries and different devices do not increase the campaign count. Actions
apply to ONCE, NEXT_VISIT and REQUIRE_LINK. Closing/suppression semantics remain
unchanged; an action alone does not remove a message or acknowledge dismissal.

Only updated clients report actions. Reporting failures are best effort and never
turn a successful browser handoff into a failed navigation. No browsing URL or
destination is included in the event body. Older clients continue their normal
GET/ACK behavior, but their closure receipts do not contribute to confirmations.
Historical closures are never backfilled as actions. Thus historical/old-client
confirmation data is incomplete, not reconstructed.

## Additive contract and storage

Authenticated `POST /messages/{id}/actions` accepts only
`{"revision": 1, "kind": "LINK"}` or kind `PRIMARY`.
The response is `{"id": "...", "revision": 1, "acted": true}`.
Registration, prior account-scoped delivery, current revision, audience, active
publication and time window are checked. The target kind must exist in published
content. Invalid kinds/extra fields yield 422; an absent target yields
`MESSAGE_TARGET_ACTION_NOT_ALLOWED` (409). Existing accepted events are idempotent
after withdrawal/expiry. Private response/error caching remains disabled.

Migration `0062_message_target_actions` adds nullable `acted_at` to the existing
receipt row. It has no backfill and leaves `acknowledged_at` unchanged. Per-message
locking serializes concurrent events. Existing list/detail `acknowledged` and
timeline ACK data retain their old meanings for backward compatibility; additive
`acted` supplies the new dashboard metric. Missing `acted` is unavailable, never
substituted with closure counts.

The chart still runs from launch through expiry (or now), uses at most 101 points,
excludes test publications and does not extrapolate future values. Target events
after expiry are excluded from the chart. The ratio is `acted / delivered * 100`.

## Validation and rollout

Backend integration covers dismissal separation, target validation, authentication,
cross-account rejection, concurrent devices, idempotency and repeated-mode actions.
Client tests cover distinct action receipts and button roles; installed Chrome
review verifies actual link/primary event requests and excludes close events.
Dashboard tests ensure legacy ACKs never become target confirmations.

Rollout order: additive migration/backend, dashboard, then verified client artifacts.
Development and production share PostgreSQL; apply the migration once and preserve
HA active/standby roles. Rollback can run older code against the additive column;
do not downgrade shared data during app rollback. The earlier chart release was
merged and deployed only to testing before the owner corrected this metric.

This document describes source implementation, not completed deployment. Product
SHA, actual build SHA/run/attempt, full CI results, native captures and verified
artifact/publication identities must be recorded in the task PR after verification.
