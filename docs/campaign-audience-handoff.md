# Campaign audience snapshot

Scope: Тестовый контур and Продакшен (both A/B servers), owner-approved backend 1.6.3 → 1.6.4 and dashboard 0.22.2 → 0.22.3. Other components unchanged.

## Contract and semantics

Campaign list and detail add nullable `audience_count` and `audience_captured_at`. Zero is a measured empty audience; null means no snapshot. Migration `0063_campaign_audience` adds nullable columns and an indexed pending launch timestamp, with no historical backfill. Older application binaries can keep running against the additive schema.

Count unique ACTIVE registered accounts selected by campaign user IDs and effective subscription plan, with at least one ACTIVE device on a selected platform whose last known SemVer matches the publication range. DEMO and devices without known app versions are excluded. Multiple devices count once. Existing subscription semantics preserve canceled paid access until its exclusive deadline.

Immediate publication computes the count in its transaction. Scheduled publication stores a due timestamp; the existing analytics worker checks every minute and captures due campaigns under row locks with SKIP LOCKED. Client delivery also captures a pending snapshot before recording its first offer. The stored timestamp is the actual calculation time, not a fabricated historical launch timestamp: worker downtime can delay capture. Expired or withdrawn campaigns are not captured. Repeated requests cannot overwrite a snapshot; legacy published campaigns have no due marker and remain unknown.

This is a launch audience reference, not an additional delivery receipt or a frozen recipient list. Delivery continues to evaluate current targeting, so later eligible users may make shows exceed the reference. The dashboard includes the audience in the Y scale and labels its dashed line; the existing confirmation/show ratio is unchanged. Old API responses remain readable and show no reference line.

## Verification and deployment evidence

Focused PostgreSQL lifecycle tests cover concurrent publication, scheduled capture, delivery fallback, withdrawal, legacy unknown vs zero, device deduplication and effective paid deadlines. Unit tests cover SemVer and eligibility filters. Dashboard tests cover scale/unknown/zero and actual deliveries above the reference. Type checking, build, migration and render checks are required before publication.

Product commit, actual build SHA/run/attempt, immutable artifacts, full CI results and live deployment receipts are recorded in the task PR after the final push. This source document is not evidence of deployment. Shared test/production PostgreSQL receives the additive migration once through development deployment before production binary activation. No client updates, macOS production publishing, DNS change or failover drill are included.
