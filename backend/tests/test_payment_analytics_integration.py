"""Read actual billing rows without charging or calling any provider."""

import os
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import delete
from test_auth_sessions_integration import create_user

from prettylisavpn.billing.model import BillingOperationRecord
from prettylisavpn.billing.platega_model import PlategaAgreementRecord, PlategaChargeRecord
from prettylisavpn.config import Settings
from prettylisavpn.connections import Postgres
from prettylisavpn.fleet.domain import FleetError
from prettylisavpn.product_analytics.payments import read_payment_history
from prettylisavpn.product_analytics.service import ProductAnalyticsService
from prettylisavpn.users.model import UserRecord

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("RUN_INTEGRATION_TESTS") != "1", reason="Needs PostgreSQL"),
]


async def test_payment_sources_exclusions_initial_charge_dedup_and_readonly_report():
    pg = Postgres(Settings())
    users = [
        await create_user(pg, f"payments-{uuid4()}@{domain}")
        for domain in ("gmail.com", "example.com")
    ]
    user, test_user = users
    now = datetime.now(UTC)

    def operation(
        owner=user,
        *,
        provider="cardlink",
        action="SUBSCRIBE",
        status="SUCCEEDED",
        amount=19999,
        currency="RUB",
        at=now,
    ):
        return BillingOperationRecord(
            id=uuid4(),
            user_id=owner.id,
            request_id=uuid4(),
            fingerprint="a" * 64,
            command={"action": action, "currency": currency},
            quote={"amount_minor": amount, "offer": {"plan": "PREMIUM"}},
            provider_name=provider,
            status=status,
            created_at=at,
            completed_at=at if status == "SUCCEEDED" else None,
            next_attempt_at=at,
            attempts=0,
        )

    try:
        old = operation(at=now - timedelta(days=100), currency="USD", amount=299)
        initial = operation(provider="platega", amount=10000)
        first_charge = uuid4()
        async with pg.session() as session, session.begin():
            session.add_all(
                [
                    old,
                    initial,
                    operation(provider="platega_one_time", amount=1),
                    operation(currency="USD", amount=299),
                    operation(provider="development_sandbox"),
                    operation(test_user),
                    operation(status="FAILED"),
                    operation(status="PENDING"),
                    operation(action="CHANGE_METHOD"),
                    operation(action="CANCEL", amount=None),
                    operation(amount=0),
                    operation(at=now + timedelta(days=1)),
                ]
            )
            await session.flush()
            session.add(
                PlategaAgreementRecord(
                    operation_id=initial.id,
                    user_id=user.id,
                    create_started_at=now,
                    first_payment_id=first_charge,
                )
            )
            await session.flush()
            session.add_all(
                [
                    PlategaChargeRecord(
                        id=identity,
                        agreement_id=initial.id,
                        amount_minor=10000,
                        currency="RUB",
                        status="PARTIALLY_REFUNDED"
                        if identity != first_charge and applied
                        else "CONFIRMED",
                        received_at=now,
                        verified_at=None,
                        applied_at=applied,
                    )
                    for identity, applied in [(first_charge, now), (uuid4(), now), (uuid4(), None)]
                ]
            )
        async with pg.session() as session:
            report = await read_payment_history(session, now, None)
            point = report["points"][-1]
            assert point["first_count"] == 0
            assert point["repeat_count"] == 4
            assert point["amount_minor"] == {
                "RUB": {"first": 0, "repeat": 20001},
                "USD": {"first": 0, "repeat": 299},
            }
            assert (await read_payment_history(session, now, "FREE"))["points"][-1][
                "repeat_count"
            ] == 0
        # Additive field; stored daily snapshots need no rewrite.
        service = ProductAnalyticsService(pg)
        await service.refresh(now)
        result = await service.latest(now)
        assert result["payment_history"] == report
        async with pg.session() as session, session.begin():
            session.add(operation(amount="199.99"))
        async with pg.session() as session:
            with pytest.raises(FleetError):
                await read_payment_history(session, now, None)
    finally:
        async with pg.session() as session, session.begin():
            await session.execute(
                delete(UserRecord).where(UserRecord.id.in_([u.id for u in users]))
            )
        await pg.close()
