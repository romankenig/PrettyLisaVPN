"""Daily registration and verified connection counts by source country."""

from collections import Counter
from datetime import datetime, timedelta
from typing import Any

from prettylisavpn.product_analytics.domain import (
    Activity,
    Attempt,
    PlanFilter,
    Registration,
    day,
    latest_activity,
    matches_plan,
    plan_key,
    two_months_before,
)


def country_history(
    now: datetime,
    activity: list[Activity],
    registrations: list[Registration],
    attempts: list[Attempt],
    plan: PlanFilter,
) -> dict[str, Any]:
    today = day(now)
    start = two_months_before(today)
    plans = {
        (a.user_id, day(a.at)): a.plan
        for a in latest_activity([a for a in activity if a.at <= now and day(a.at) >= start])
    }
    dates = [start + timedelta(days=i) for i in range((today - start).days + 1)]
    registered = {date: Counter[str]() for date in dates}
    connected = {date: Counter[str]() for date in dates}
    for reg in registrations:
        date = day(reg.at)
        if (
            date in registered
            and reg.at <= now
            and matches_plan(plans.get((reg.user_id, date), "UNKNOWN"), plan)
        ):
            registered[date][reg.country or "LEGACY"] += 1
    for attempt in attempts:
        at = attempt.verified_at
        if (
            at is not None
            and at <= now
            and day(at) in connected
            and matches_plan(attempt.plan, plan)
        ):
            connected[day(at)][attempt.source_country or "LEGACY"] += 1
    return {
        "plan": plan_key(plan),
        "points": [
            {
                "date": date.isoformat(),
                "registrations": dict(registered[date]),
                "connections": dict(connected[date]),
            }
            for date in dates
        ],
    }
