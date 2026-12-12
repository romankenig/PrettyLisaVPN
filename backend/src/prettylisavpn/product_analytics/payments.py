"""Gross confirmed payments; classify across lifetime before filtering the chart."""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from prettylisavpn.billing.model import BillingOperationRecord
from prettylisavpn.billing.platega_model import PlategaAgreementRecord, PlategaChargeRecord
from prettylisavpn.demo.domain import is_demo_email
from prettylisavpn.fleet.domain import FleetError
from prettylisavpn.product_analytics.activity import is_test_account
from prettylisavpn.product_analytics.domain import (
    PLANS,
    PlanFilter,
    day,
    matches_plan,
    plan_key,
    two_months_before,
)
from prettylisavpn.users.model import UserRecord

LIVE_PROVIDERS = ("cardlink", "platega", "platega_one_time")


@dataclass(frozen=True)
class Payment:
    identity: str
    user_id: UUID
    at: datetime
    amount_minor: int
    currency: str
    plan: str


def payment_history(
    payments: list[Payment], now: datetime, plan: PlanFilter = None
) -> dict[str, Any]:
    first_day, today = two_months_before(day(now)), day(now)
    points: dict[date, dict[str, Any]] = {}
    for offset in range((today - first_day).days + 1):
        point_date = first_day + timedelta(days=offset)
        points[point_date] = {
            "date": point_date.isoformat(),
            "first_count": 0,
            "repeat_count": 0,
            "amount_minor": {currency: {"first": 0, "repeat": 0} for currency in ("RUB", "USD")},
        }
    accounts: set[UUID] = set()
    seen: set[str] = set()
    for payment in sorted(payments, key=lambda item: (item.at, item.identity)):
        if payment.at > now or payment.identity in seen:
            continue
        seen.add(payment.identity)
        kind = "repeat" if payment.user_id in accounts else "first"
        accounts.add(payment.user_id)
        point = points.get(day(payment.at))
        if point is None or not matches_plan(payment.plan, plan):
            continue
        point[kind + "_count"] += 1
        point["amount_minor"][payment.currency][kind] += payment.amount_minor
    return {
        "schema": 1,
        "plan": plan_key(plan),
        "timezone": "GMT+3",
        "updated_at": now.isoformat(),
        "from_date": first_day.isoformat(),
        "through_date": today.isoformat(),
        "partial_date": today.isoformat(),
        "points": list(points.values()),
    }


async def read_payment_history(
    session: AsyncSession, now: datetime, plan: PlanFilter
) -> dict[str, Any]:
    operations = BillingOperationRecord
    rows = await session.execute(
        select(operations, UserRecord.email)
        .join(UserRecord, UserRecord.id == operations.user_id)
        .where(
            operations.status == "SUCCEEDED",
            operations.provider_name.in_(LIVE_PROVIDERS),
            operations.command["action"].astext.in_(("SUBSCRIBE", "RENEW")),
        )
    )
    payments = []
    for operation, email in rows:
        if is_test_account(email) or is_demo_email(email):
            continue
        amount, currency = operation.quote.get("amount_minor"), operation.command.get("currency")
        if amount is None or amount == 0:
            continue  # No successful charge, even if an operation succeeded.
        if (
            type(amount) is not int
            or amount < 0
            or currency not in ("RUB", "USD")
            or operation.completed_at is None
        ):
            raise FleetError("payment_analytics_unavailable", 503)
        offer = operation.quote.get("offer") or {}
        purchased_plan = offer.get("plan", "UNKNOWN")
        payments.append(
            Payment(
                "operation:" + str(operation.id),
                operation.user_id,
                operation.completed_at,
                amount,
                currency,
                purchased_plan if purchased_plan in PLANS else "UNKNOWN",
            )
        )
    # Initial subscription charge is already represented by its successful operation.
    # applied_at is durable proof; duplicate callbacks may temporarily clear verified_at.
    charges = await session.execute(
        select(PlategaChargeRecord, PlategaAgreementRecord.user_id, UserRecord.email)
        .join(
            PlategaAgreementRecord,
            PlategaAgreementRecord.operation_id == PlategaChargeRecord.agreement_id,
        )
        .join(operations, operations.id == PlategaAgreementRecord.operation_id)
        .join(UserRecord, UserRecord.id == PlategaAgreementRecord.user_id)
        .where(
            operations.provider_name == "platega",
            PlategaChargeRecord.applied_at.is_not(None),
            PlategaChargeRecord.id != PlategaAgreementRecord.first_payment_id,
        )
    )
    for charge, user_id, email in charges:
        if not is_test_account(email) and not is_demo_email(email):
            payments.append(
                Payment(
                    "charge:" + str(charge.id),
                    user_id,
                    charge.applied_at,
                    charge.amount_minor,
                    charge.currency,
                    "PREMIUM",
                )
            )
    return payment_history(payments, now, plan)
