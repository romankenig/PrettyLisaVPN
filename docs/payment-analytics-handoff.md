# Payment analytics

Owner-approved scope: Тестовый контур and Продакшен, both A/B production servers. PATCH versions explicitly approved: backend 1.6.4 → 1.6.5; dashboard 0.22.3 → 0.22.4. Clients/site unchanged.

## Sources and definitions

The existing authenticated product-analytics endpoint adds `payment_history` (schema 1, plan, GMT+3 calendar dates, actual update timestamp, current partial day and daily count/amount series). It is computed in the existing repeatable-read, read-only transaction on each refresh. No schema migration, provider call, payment mutation or daily snapshot rewrite is required. Existing clients ignore the field; the dashboard distinguishes an old API without the field from a valid zero series.

Successful SUBSCRIBE/RENEW operations from the supported live adapters (Cardlink, Platega, Platega one-time) with positive immutable quoted amount and completion timestamp count as payments. Worker settlement already verifies receipt amount/currency against that quote. Sandbox, reserved test emails, DEMO, unsuccessful operations and no-charge actions are excluded. Applied recurring Platega charge rows are also counted, excluding the agreement's first charge because its operation already represents it. Applied evidence survives a duplicate callback temporarily clearing verification time. Adding another live provider requires explicitly extending this source mapping.

Classification sorts all persisted qualifying payment history per account by server completion/application time and deterministic identity before applying date or tariff filters. The first payment across all currencies is first; every later payment is repeat, even after a subscription lapse or a new SUBSCRIBE action. Multiple payments in a day count individually. Tariff filtering uses the purchased tariff from immutable offer data; absent historical tariff is UNKNOWN. Recurring paid Premium is PREMIUM, independent of the account's current plan.

Charts cover the same two-calendar-month horizon plus today's incomplete day, in GMT+3, refreshed each minute. Payment dates are server settlement/application dates, not bank value dates. Amounts are integer minor units until display, with separate RUB/USD series and a currency switch, preserving two decimal places. These are gross successful payment amounts before provider fees; refunds/chargebacks are not subtracted and no FX conversion or net-income claim is made. First means first in the retained payment history, not proof of external payments absent from this database.

## Verification and rollout

Unit and PostgreSQL tests cover lifetime classification before filtering, cross-currency payments, midnight boundaries, future exclusion, duplicates, sandbox/test/no-charge exclusions, recurring initial-charge deduplication, and the existing analytics service contract. Dashboard tests validate contiguous dates, counts, minor units and currency series; render checks verify placement, switching and precision.

Actual product commits, CI build SHA/run/attempt, artifact digests, rollout and read-only HTTP/HA checks are recorded in the PR after the last push. This source document does not claim deployment. Test and production use the shared business database; synthetic payment tests run only on disposable local/CI PostgreSQL. No real purchase or provider callback is used as a deployment test.
