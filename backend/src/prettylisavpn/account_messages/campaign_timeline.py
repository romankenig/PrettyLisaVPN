"""Hourly cumulative account receipt history; no inferred screen impressions."""

from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import func, literal, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from prettylisavpn.account_messages.model import MessageReceiptRecord


def reporting_window(
    published: datetime,
    scheduled: datetime | None,
    expiry: datetime | None,
    withdrawn: datetime | None,
    now: datetime,
) -> tuple[datetime | None, datetime | None]:
    start = max(published, scheduled or published)
    end = min((at for at in (expiry, withdrawn) if at is not None and at <= now), default=None)
    if start > now or (end is not None and end < start):
        return None, end
    return start, end


def timeline_points(start: datetime, observed: datetime) -> list[datetime]:
    if observed < start:
        return []
    if observed == start:
        return [start]
    hours = (observed - start) // timedelta(hours=1)
    points = [start + timedelta(hours=i) for i in range(hours + 1)]
    if points[-1] != observed:
        points.append(observed)
    return points


async def campaign_timeline(
    session: AsyncSession,
    identity: UUID,
    start: datetime,
    end: datetime | None,
    now: datetime,
    once: bool,
) -> dict[str, Any]:
    observed = min(now, end) if end else now
    points = timeline_points(start, observed)
    delivered: dict[int, int] = {}
    acknowledged: dict[int, int] = {}
    acted: dict[int, int] = {}
    if points:
        step = 3600
        queries = []
        for column, target, label in [
            (MessageReceiptRecord.delivered_at, delivered, "delivered"),
            (MessageReceiptRecord.acknowledged_at, acknowledged, "acknowledged"),
            (MessageReceiptRecord.acted_at, acted, "acted"),
        ]:
            if target is acknowledged and not once:
                continue
            bucket = func.ceil(func.extract("epoch", column - start) / step)
            queries.append(
                select(bucket, func.count(), literal(label))
                .where(
                    MessageReceiptRecord.message_id == identity,
                    MessageReceiptRecord.revision == 1,
                    column >= start,
                    column <= observed,
                )
                .group_by(bucket)
            )
        rows = await session.execute(union_all(*queries))
        for index, count, label in rows:
            target = {"delivered": delivered, "acknowledged": acknowledged, "acted": acted}[label]
            key = min(int(index), len(points) - 1)
            target[key] = target.get(key, 0) + int(count)
    total_delivered = total_acknowledged = total_acted = 0
    values = []
    for i, at in enumerate(points):
        total_delivered += delivered.get(i, 0)
        total_acknowledged += acknowledged.get(i, 0)
        total_acted += acted.get(i, 0)
        values.append(
            {
                "at": at,
                "delivered": total_delivered,
                "acknowledged": total_acknowledged if once else None,
                "acted": total_acted,
            }
        )
    return {
        "starts_at": start,
        "ends_at": end,
        "observed_until": observed,
        "generated_at": now,
        "points": values,
    }
