"""Real authenticated usage, message compatibility, version updates and privacy."""

import asyncio
import os
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from test_device_management_integration import FakeDependency, create_state, headers
from test_fleet import MONITOR, settings

from prettylisavpn.auth.tokens import AccessTokenService
from prettylisavpn.connections import Postgres
from prettylisavpn.devices.domain import DevicePlatform, DeviceStatus
from prettylisavpn.devices.model import DeviceRecord
from prettylisavpn.main import create_app
from prettylisavpn.product_analytics.app_versions import AppVersionAnalytics
from prettylisavpn.product_analytics.domain import day
from prettylisavpn.product_analytics.model import AppActivityRecord, DeviceAppVersionRecord
from prettylisavpn.users.model import UserRecord

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("RUN_INTEGRATION_TESTS") != "1", reason="Needs PostgreSQL"),
]


@pytest.fixture
async def version_state():
    config = settings()
    pg = Postgres(config)
    own = await create_state(pg, config, f"app-version-{uuid4()}@gmail.com", device_count=2)
    other = await create_state(pg, config, f"app-version-test-{uuid4()}@example.com")
    try:
        yield pg, config, own, other
    finally:
        async with pg.session() as session, session.begin():
            await session.execute(
                delete(UserRecord).where(UserRecord.id.in_([own.user.id, other.user.id]))
            )
        await pg.close()


async def test_concurrent_daily_capture_version_upgrades_old_writes_and_ownership(version_state):
    pg, _, own, other = version_state
    service = AppVersionAnalytics(pg)
    now = datetime(2097, 10, 16, 12, tzinfo=UTC)
    device = own.devices[0].id
    await asyncio.gather(
        *(service.record(own.user.id, device, "1.0.0+build", now=now) for _ in range(4))
    )
    await service.record(own.user.id, device, "1.1.0", now=now + timedelta(seconds=1))
    await service.record(own.user.id, device, "0.9.0", now=now - timedelta(seconds=1))
    await service.record(own.user.id, device, None, now=now + timedelta(seconds=2))
    await service.record(own.user.id, device, None, now=now + timedelta(days=1))
    await service.record(other.user.id, other.devices[0].id, "9.0.0", now=now)
    await service.record(own.user.id, other.devices[0].id, "9.0.0", now=now)
    async with pg.session() as session:
        rows = list(
            await session.scalars(
                select(AppActivityRecord).where(
                    AppActivityRecord.user_id.in_([own.user.id, other.user.id])
                )
            )
        )
        assert len(rows) == 2
        first = next(row for row in rows if row.day == day(now))
        assert first.app_version == "1.1.0" and first.observed_at == now + timedelta(seconds=2)
        assert first.version_observed_at == now + timedelta(seconds=1)
        assert next(row for row in rows if row.day != day(now)).app_version is None
    report = await service.latest(now + timedelta(days=1))
    assert report["points"][-2]["platforms"]["WINDOWS"]["users"] == {"1.1.0": 1}
    assert report["points"][-1]["platforms"]["WINDOWS"]["users"] == {"UNKNOWN": 1}


async def test_existing_messages_and_new_headers_capture_only_valid_authenticated_devices(
    version_state,
):
    pg, config, own, other = version_state
    async with pg.session() as session, session.begin():
        await session.execute(
            update(DeviceRecord)
            .where(DeviceRecord.id == own.devices[1].id)
            .values(platform=DevicePlatform.CHROME_EXTENSION)
        )
    chrome_token = (
        AccessTokenService(config)
        .issue(own.user.id, own.devices[1].id, own.sessions[1].session.id)
        .token
    )
    app = create_app(config, postgres=pg, valkey=FakeDependency(), product_events=AsyncMock())
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="https://test") as client,
    ):
        assert (
            await client.get("/me", headers={"X-PrettyLisaVPN-App-Version": "99.0.0"})
        ).status_code == 401
        assert (await client.get("/me", headers=headers(own.access_token))).status_code == 200
        params = {
            "platform": "WINDOWS",
            "app_version": "1.0.0+build.1",
            "locale": "en",
            "schema_version": "1",
        }
        assert (
            await client.get("/messages", params=params, headers=headers(own.access_token))
        ).status_code == 200
        assert (
            await client.get(
                "/messages",
                params={**params, "platform": "ANDROID", "app_version": "9.0.0"},
                headers=headers(own.access_token),
            )
        ).status_code == 200
        assert (
            await client.get(
                "/me", headers={**headers(chrome_token), "X-PrettyLisaVPN-App-Version": "0.4.1"}
            )
        ).status_code == 200
        # Missing/bad metadata cannot erase today's known version or fail a request.
        assert (
            await client.get(
                "/me",
                headers={**headers(chrome_token), "X-PrettyLisaVPN-App-Version": "not-a-version"},
            )
        ).status_code == 200
        assert (await client.get("/me", headers=headers(other.access_token))).status_code == 200
        report = (
            await client.get("/admin/monitoring/app-versions", headers=headers(MONITOR))
        ).json()
        today = report["points"][-1]["platforms"]
        assert today["WINDOWS"]["users"].get("1.0.0") == 1
        assert today["CHROME_EXTENSION"]["users"].get("0.4.1") == 1
        assert "9.0.0" not in str(report) and "99.0.0" not in str(report)
        assert own.user.email not in str(report) and str(own.user.id) not in str(report)
        async with pg.session() as session:
            rows = list(
                await session.scalars(
                    select(AppActivityRecord).where(
                        AppActivityRecord.user_id.in_([own.user.id, other.user.id])
                    )
                )
            )
            assert len(rows) == 2

        history = await history_for(pg, own.user.id)
        assert {r.app_version for r in history} == {"1.0.0", "0.4.1"}
        assert all(r.valid_to_dt is None for r in history)
        assert await history_for(pg, other.user.id) == []


async def test_pending_cabinet_with_version_metadata_records_usage_only_after_activation(
    version_state,
):
    pg, config, own, _ = version_state
    device_id = own.devices[0].id
    async with pg.session() as session, session.begin():
        await session.execute(
            update(DeviceRecord)
            .where(DeviceRecord.id == device_id)
            .values(status=DeviceStatus.PENDING)
        )
    app = create_app(config, postgres=pg, valkey=FakeDependency(), product_events=AsyncMock())
    version_headers = {**headers(own.access_token), "X-PrettyLisaVPN-App-Version": "0.5.0"}
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="https://test") as client,
    ):
        profile = await client.get("/me", headers=version_headers)
        assert profile.status_code == 200 and profile.json()["device_limit_reached"] is True
        assert (await client.get("/devices", headers=version_headers)).status_code == 200
        assert (await client.get("/billing/overview", headers=version_headers)).status_code == 403
        async with pg.session() as session:
            assert (
                await session.scalar(
                    select(AppActivityRecord).where(AppActivityRecord.device_id == device_id)
                )
                is None
            )
        assert (await client.post("/devices/activate", headers=version_headers)).status_code == 200
        profile = await client.get("/me", headers=version_headers)
        assert profile.status_code == 200 and profile.json()["device_limit_reached"] is False
        async with pg.session() as session:
            usage = await session.scalar(
                select(AppActivityRecord).where(AppActivityRecord.device_id == device_id)
            )
            assert usage is not None and usage.app_version == "0.5.0"


async def history_for(pg, user_id):
    async with pg.session() as session:
        return list(
            await session.scalars(
                select(DeviceAppVersionRecord)
                .where(DeviceAppVersionRecord.user_id == user_id)
                .order_by(DeviceAppVersionRecord.device_id, DeviceAppVersionRecord.valid_from_dt)
            )
        )


async def test_history_keeps_intra_day_upgrade_downgrade_and_independent_devices(version_state):
    pg, _, own, _ = version_state
    service = AppVersionAnalytics(pg)
    first, second = (d.id for d in own.devices)
    start = datetime(2097, 10, 16, 12, tzinfo=UTC)
    await service.record(own.user.id, first, "1.0.3+build.78", now=start)
    await service.record(own.user.id, second, "0.30.3", now=start)
    await service.record(own.user.id, first, "1.0.3+other", now=start + timedelta(seconds=1))
    await service.record(own.user.id, first, "1.0.4", now=start + timedelta(seconds=2))
    await service.record(own.user.id, first, "1.0.3", now=start + timedelta(seconds=3))
    # A missing version, including on a new day, cannot erase the known interval.
    await service.record(own.user.id, first, None, now=start + timedelta(days=1))
    await service.record(own.user.id, first, "invalid", now=start + timedelta(days=1, seconds=1))
    await service.record(own.user.id, first, "1.0.3", now=start + timedelta(days=2))
    rows = await history_for(pg, own.user.id)
    device_rows = [r for r in rows if r.device_id == first]
    assert [r.app_version for r in device_rows] == ["1.0.3", "1.0.4", "1.0.3"]
    assert [r.valid_from_dt for r in device_rows] == [
        start,
        start + timedelta(seconds=2),
        start + timedelta(seconds=3),
    ]
    assert [r.valid_to_dt for r in device_rows] == [
        start + timedelta(seconds=2),
        start + timedelta(seconds=3),
        None,
    ]
    assert device_rows[0].last_observed_dt == start + timedelta(seconds=1)
    assert device_rows[-1].last_observed_dt == start + timedelta(days=2)
    other = [r for r in rows if r.device_id == second]
    assert len(other) == 1 and other[0].app_version == "0.30.3"
    assert other[0].valid_to_dt is None and other[0].valid_from_dt == start


async def test_concurrent_history_and_late_requests_do_not_duplicate_or_overlap(version_state):
    pg, _, own, _ = version_state
    service = AppVersionAnalytics(pg)
    device = own.devices[0].id
    start = datetime(2097, 10, 16, 12, tzinfo=UTC)
    await asyncio.gather(
        *(service.record(own.user.id, device, "1.0.3", now=start) for _ in range(6))
    )
    later = start + timedelta(seconds=2)
    await asyncio.gather(
        *(service.record(own.user.id, device, "1.0.4", now=later) for _ in range(6))
    )
    await service.record(own.user.id, device, "1.0.2", now=start + timedelta(seconds=1))
    await service.record(own.user.id, device, "1.0.5", now=later)
    rows = await history_for(pg, own.user.id)
    assert len(rows) == 2
    assert [(r.app_version, r.valid_from_dt, r.valid_to_dt) for r in rows] == [
        ("1.0.3", start, later),
        ("1.0.4", later, None),
    ]


async def test_history_rejects_foreign_pending_revoked_and_test_devices(version_state):
    pg, _, own, other = version_state
    service = AppVersionAnalytics(pg)
    device = own.devices[0].id
    await service.record(own.user.id, other.devices[0].id, "1.0.4")
    await service.record(other.user.id, other.devices[0].id, "1.0.4")
    for status in (DeviceStatus.PENDING, DeviceStatus.REVOKED):
        async with pg.session() as session, session.begin():
            await session.execute(
                update(DeviceRecord)
                .where(DeviceRecord.id == device)
                .values(
                    status=status,
                    revoked_at=datetime.now(UTC) if status == DeviceStatus.REVOKED else None,
                )
            )
        await service.record(own.user.id, device, "1.0.4")
    assert await history_for(pg, own.user.id) == []
    assert await history_for(pg, other.user.id) == []


async def test_history_constraints_and_revoke_preserve_evidence(version_state):
    pg, _, own, _ = version_state
    service = AppVersionAnalytics(pg)
    device = own.devices[0].id
    start = datetime(2097, 10, 16, 12, tzinfo=UTC)
    await service.record(own.user.id, device, "1.0.4", now=start)
    with pytest.raises(IntegrityError):
        async with pg.session() as session, session.begin():
            session.add(
                DeviceAppVersionRecord(
                    device_id=device,
                    user_id=own.user.id,
                    platform="WINDOWS",
                    app_version="1.0.5",
                    valid_from_dt=start + timedelta(seconds=1),
                    last_observed_dt=start + timedelta(seconds=1),
                )
            )
    with pytest.raises(IntegrityError):
        async with pg.session() as session, session.begin():
            await session.execute(
                update(DeviceAppVersionRecord)
                .where(
                    DeviceAppVersionRecord.device_id == device,
                )
                .values(valid_to_dt=start)
            )
    async with pg.session() as session, session.begin():
        await session.execute(
            update(DeviceRecord)
            .where(DeviceRecord.id == device)
            .values(
                status=DeviceStatus.REVOKED,
                revoked_at=datetime.now(UTC),
            )
        )
    rows = await history_for(pg, own.user.id)
    assert len(rows) == 1 and rows[0].app_version == "1.0.4"
