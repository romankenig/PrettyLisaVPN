"""Real database: immutable aliases, concurrent claims, reinstall and quota preservation."""
# ruff: noqa: F811

import asyncio
import importlib.util
from datetime import timedelta
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import delete, select
from test_client_vpn import KEY
from test_client_vpn_integration import vpn_state  # noqa: F401
from test_demo_integration import guest  # noqa: F401
from test_fleet_integration import fleet_state, pytestmark  # noqa: F401
from test_short_quota_integration import freeze

from prettylisavpn.auth.session_service import InvalidSessionError
from prettylisavpn.auth.tokens import AccessTokenService
from prettylisavpn.client_vpn.domain import ConnectRequest
from prettylisavpn.client_vpn.model import ClientLeaseRecord
from prettylisavpn.client_vpn.quota import ClientQuotaRepository
from prettylisavpn.demo import service as service_module
from prettylisavpn.demo.domain import (
    DemoMigrationConflictError,
    DemoMigrationForbiddenError,
    DemoUnavailableError,
)
from prettylisavpn.demo.model import DemoDeviceRecord, DemoIdentityAliasRecord
from prettylisavpn.devices.domain import DevicePlatform
from prettylisavpn.users.model import UserRecord


def android(guest):
    service = guest[5]
    if service.platform is not DevicePlatform.ANDROID:
        pytest.skip("Signing transition is Android-only; separate test covers rejection")
    service.settings.demo_identity_migration_enabled = True
    return service


async def test_alias_reinstall_uses_same_principal_device_and_survives_disabled_migration(guest):
    service = android(guest)
    original = guest[7]
    target = uuid4().hex * 2
    await service.migrate_identity(original.access_token.token, target)
    await service.migrate_identity(original.access_token.token, target)  # Lost response retry.
    service.settings.demo_identity_migration_enabled = False
    await service.migrate_identity(original.access_token.token, target)
    with pytest.raises(DemoUnavailableError):
        await service.migrate_identity(original.access_token.token, uuid4().hex * 2)
    for key in (target, guest[6], target):
        login = await service.login(key, "192.0.2.1")
        assert login.user.id == original.user.id
        assert login.device.id == original.device.id
        assert login.device.installation_id == original.device.installation_id
    async with guest[0].session() as session:
        assert (
            len(
                (
                    await session.scalars(
                        select(DemoIdentityAliasRecord).where(
                            DemoIdentityAliasRecord.canonical_digest.in_(
                                select(DemoDeviceRecord.identity_digest).where(
                                    DemoDeviceRecord.user_id == original.user.id
                                )
                            )
                        )
                    )
                ).all()
            )
            == 1
        )


async def test_migration_is_disabled_by_default_and_rejects_non_android_or_registered(guest):
    service, original, registered = guest[5], guest[7], guest[4]
    disabled_error = (
        DemoUnavailableError
        if service.platform is DevicePlatform.ANDROID
        else DemoMigrationForbiddenError
    )
    with pytest.raises(disabled_error):
        await service.migrate_identity(original.access_token.token, "e" * 64)
    service.settings.demo_identity_migration_enabled = True
    token = AccessTokenService(service.settings).issue(
        registered.user_id, registered.device_id, registered.session_id
    )
    with pytest.raises(DemoMigrationForbiddenError):
        await service.migrate_identity(token.token, "e" * 64)
    if service.platform is DevicePlatform.WINDOWS:
        with pytest.raises(DemoMigrationForbiddenError):
            await service.migrate_identity(original.access_token.token, "e" * 64)


async def test_concurrent_distinct_claims_have_exactly_one_winner(guest):
    service = android(guest)
    results = await asyncio.gather(
        *(service.migrate_identity(guest[7].access_token.token, uuid4().hex * 2) for _ in range(2)),
        return_exceptions=True,
    )
    assert sum(value is None for value in results) == 1
    assert sum(isinstance(value, DemoMigrationConflictError) for value in results) == 1


async def test_revoked_session_cannot_bind_an_identity(guest):
    service = android(guest)
    await service.login(guest[6], "192.0.2.1")
    with pytest.raises(InvalidSessionError):
        await service.migrate_identity(guest[7].access_token.token, uuid4().hex * 2)


async def test_downgrade_cannot_erase_an_active_identity_binding(guest):
    service = android(guest)
    target = uuid4().hex * 2
    await service.migrate_identity(guest[7].access_token.token, target)
    path = Path(__file__).parents[1] / "migrations/versions/0055_demo_identity_aliases.py"
    spec = importlib.util.spec_from_file_location("demo_identity_migration", path)
    assert spec is not None and spec.loader is not None
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    def attempt(connection):
        with Operations.context(MigrationContext.configure(connection)):
            with pytest.raises(RuntimeError, match="compatible forward rollback"):
                migration.downgrade()

    async with guest[0].session() as session, session.begin():
        connection = await session.connection()
        await connection.run_sync(attempt)
    assert (await service.login(target, "192.0.2.1")).user.id == guest[7].user.id


async def test_existing_target_principal_is_never_reassigned(guest):
    service = android(guest)
    target = uuid4().hex * 2
    other = await service.login(target, "192.0.2.1")
    try:
        with pytest.raises(DemoMigrationConflictError):
            await service.migrate_identity(guest[7].access_token.token, target)
        assert (await service.login(target, "192.0.2.1")).user.id == other.user.id
    finally:
        async with guest[0].session() as session, session.begin():
            await session.execute(
                delete(DemoDeviceRecord).where(DemoDeviceRecord.user_id == other.user.id)
            )
            await session.execute(delete(UserRecord).where(UserRecord.id == other.user.id))


async def test_migration_preserves_reserved_time_confirmed_cleanup_and_free_budget(
    guest, monkeypatch
):
    service = android(guest)
    pg, vpn, worker, provider, registered, _, _, original, _ = guest
    clock = freeze(monkeypatch)
    monkeypatch.setattr(service_module, "datetime", clock)
    lease = await vpn.connect(original.access_token.token, ConnectRequest(public_key=KEY), uuid4())
    assert await worker.tick()
    await vpn.get(original.access_token.token, UUID(lease["id"]), "probe", "1.1.1.1")
    clock.value += timedelta(seconds=100)
    target = uuid4().hex * 2
    await service.migrate_identity(original.access_token.token, target)
    fresh = await service.login(target, "192.0.2.1")
    assert fresh.user.id == original.user.id
    provider.revoke_access.return_value = False
    assert await worker.tick()
    async with pg.session() as session:
        assert (
            await ClientQuotaRepository(session).remaining_free_seconds(
                original.user.id, clock.value
            )
            == 720
        )
        row = await session.get(ClientLeaseRecord, UUID(lease["id"]))
        assert row.removed_at is None
    provider.revoke_access.return_value = True
    clock.value += timedelta(seconds=11)
    assert await worker.tick()
    async with pg.session() as session:
        quota = ClientQuotaRepository(session)
        assert await quota.remaining_free_seconds(original.user.id, clock.value) == 789
        assert await quota.remaining_free_seconds(registered.user_id, clock.value) == 3600
