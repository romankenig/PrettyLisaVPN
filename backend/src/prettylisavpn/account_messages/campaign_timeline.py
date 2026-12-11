"""Bounded, cumulative account receipt history; no inferred screen impressions."""

from datetime import datetime, timedelta
from math import ceil
from typing import Any
from uuid import UUID

from sqlalchemy import func, literal, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from prettylisavpn.account_messages.model import MessageReceiptRecord


def timeline_points(start: datetime, observed: datetime) -> list[datetime]:
    if observed < start:
        return []
    if observed == start:
        return [start]
    step = timedelta(microseconds=max(1, ceil((observed - start).total_seconds() * 10000)))
    return [start + step * i for i in range(100) if start + step * i < observed] + [observed]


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
        step = (points[1] - start).total_seconds() if len(points) > 1 else 0.000001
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
