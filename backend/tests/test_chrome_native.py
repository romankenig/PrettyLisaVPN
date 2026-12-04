"""Chrome's native proxy uses existing VPN admission without relaxing principals."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from prettylisavpn.auth_sessions.model import AuthSessionRecord
from prettylisavpn.client_vpn.methods import METHODS
from prettylisavpn.client_vpn.service import principals_valid
from prettylisavpn.devices.domain import DevicePlatform, DeviceStatus
from prettylisavpn.devices.model import DeviceRecord
from prettylisavpn.users.domain import UserStatus
from prettylisavpn.users.model import UserRecord


@pytest.mark.parametrize("method", sorted(METHODS))
@pytest.mark.parametrize("active", [False, True])
async def test_chrome_protocols_still_require_active_owned_device_and_live_auth(method, active):
    now = datetime.now(UTC)
    identity = SimpleNamespace(user_id=uuid4(), device_id=uuid4(), session_id=uuid4())
    records = {
        UserRecord: SimpleNamespace(status=UserStatus.ACTIVE),
        DeviceRecord: SimpleNamespace(
            user_id=identity.user_id,
            platform=DevicePlatform.CHROME_EXTENSION,
            status=DeviceStatus.ACTIVE if active else DeviceStatus.REVOKED,
        ),
        AuthSessionRecord: SimpleNamespace(
            user_id=identity.user_id,
            device_id=identity.device_id,
            revoked_at=None,
            expires_at=now + timedelta(hours=1),
        ),
    }
    session = SimpleNamespace(
        execute=AsyncMock(
            return_value=SimpleNamespace(
                one_or_none=lambda: (
                    records[UserRecord],
                    records[DeviceRecord],
                    records[AuthSessionRecord],
                )
            )
        )
    )
    assert await principals_valid(session, identity, now, method) is active
    if active:
        records[AuthSessionRecord].revoked_at = now
        assert not await principals_valid(session, identity, now, method)
        records[AuthSessionRecord].revoked_at = None
        records[DeviceRecord].user_id = uuid4()
        assert not await principals_valid(session, identity, now, method)
