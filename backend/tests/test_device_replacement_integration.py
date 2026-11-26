"""Real database/auth coverage for explicit cross-installation replacement."""

from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from test_device_management_integration import (
    FakeDependency,
    cleanup_users,
    create_state,
    headers,
    settings,
)
from test_device_management_integration import (
    pytestmark as pytestmark,
)

from prettylisavpn.auth_sessions.repository import AuthSessionRepository
from prettylisavpn.connections import Postgres
from prettylisavpn.devices.domain import DevicePlatform, DeviceStatus
from prettylisavpn.devices.model import DeviceReplacementRecord
from prettylisavpn.devices.repository import DeviceRepository
from prettylisavpn.devices.service import DeviceService
from prettylisavpn.main import create_app


async def test_replacement_preserves_current_session_and_reuses_old_installation():
    config = settings()
    postgres = Postgres(config)
    email = f"replacement-{uuid4()}@example.com"
    own = await create_state(
        postgres, config, email, device_count=3, platform=DevicePlatform.ANDROID
    )
    current, old, same_model = own.devices
    app = create_app(config, postgres=postgres, valkey=FakeDependency(), product_events=AsyncMock())
    async with app.router.lifespan_context(app):
        try:
            async with AsyncClient(
                transport=ASGITransport(app=app), base_url="http://test"
            ) as client:
                before = (await client.get("/me", headers=headers(own.access_token))).json()
                for _ in range(2):
                    response = await client.post(
                        f"/devices/{old.id}/replace",
                        json={"confirm_same_device": True},
                        headers=headers(own.access_token),
                    )
                    assert response.status_code == 200
                    assert response.json()["id"] == str(current.id)
                after = (await client.get("/me", headers=headers(own.access_token))).json()
                assert after["subscription"] == before["subscription"]
                assert after["active_device_count"] == before["active_device_count"] - 1
            async with postgres.session() as session, session.begin():
                repository = DeviceRepository(session)
                assert (await repository.get(old.id)).status is DeviceStatus.REVOKED
                assert (await repository.get(same_model.id)).status is DeviceStatus.ACTIVE
                sessions = AuthSessionRepository(session)
                assert (await sessions.get(own.sessions[0].session.id)).revoked_at is None
                assert (await sessions.get(own.sessions[1].session.id)).revoked_at is not None
                resumed = await DeviceService(repository).register(
                    own.user.id, old.installation_id, DevicePlatform.ANDROID, old.device_name
                )
                assert resumed.id == current.id
                assert await repository.count_active(own.user.id) == 2
                assert len(list(await session.scalars(select(DeviceReplacementRecord)))) >= 1
        finally:
            await cleanup_users(postgres, email)


@pytest.mark.parametrize("case", ["self", "foreign", "platform", "revoked_current"])
async def test_replacement_rejects_invalid_targets_without_changing_devices(case):
    config = settings()
    postgres = Postgres(config)
    emails = [f"replace-invalid-{uuid4()}@example.com" for _ in range(2)]
    own = await create_state(
        postgres,
        config,
        emails[0],
        device_count=2,
        platform=DevicePlatform.WINDOWS if case == "platform" else DevicePlatform.ANDROID,
    )
    other = await create_state(postgres, config, emails[1], platform=DevicePlatform.ANDROID)
    target = (
        own.devices[0]
        if case == "self"
        else other.devices[0]
        if case == "foreign"
        else own.devices[1]
    )
    if case == "revoked_current":
        async with postgres.session() as session, session.begin():
            await DeviceService(DeviceRepository(session)).revoke(own.devices[0].id)
    app = create_app(config, postgres=postgres, valkey=FakeDependency(), product_events=AsyncMock())
    async with app.router.lifespan_context(app):
        try:
            async with AsyncClient(
                transport=ASGITransport(app=app), base_url="http://test"
            ) as client:
                response = await client.post(
                    f"/devices/{target.id}/replace",
                    json={"confirm_same_device": True},
                    headers=headers(own.access_token),
                )
                assert response.status_code == (
                    404 if case == "foreign" else 403 if case == "revoked_current" else 409
                )
            async with postgres.session() as session:
                assert await session.get(DeviceReplacementRecord, target.id) is None
                assert (
                    await DeviceRepository(session).get(own.devices[1].id)
                ).status is DeviceStatus.ACTIVE
        finally:
            await cleanup_users(postgres, *emails)
