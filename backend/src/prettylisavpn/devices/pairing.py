"""Short lived, single-use delegation from a signed-in mobile device."""

from collections.abc import Awaitable
from datetime import timedelta
from hashlib import sha256
from secrets import token_hex
from typing import cast
from uuid import UUID

from redis.asyncio import Redis

from prettylisavpn.auth.service import LoginResult
from prettylisavpn.auth.session_service import AccessIdentity, InvalidSessionError
from prettylisavpn.auth.tokens import AccessTokenService
from prettylisavpn.auth_sessions.repository import AuthSessionRepository
from prettylisavpn.auth_sessions.service import AuthSessionService
from prettylisavpn.config import Settings
from prettylisavpn.connections import Postgres
from prettylisavpn.devices.domain import DevicePlatform
from prettylisavpn.devices.preferences import Conflict, verify_owner
from prettylisavpn.devices.repository import DeviceRepository
from prettylisavpn.devices.service import DeviceService
from prettylisavpn.subscriptions.repository import SubscriptionRepository
from prettylisavpn.users.repository import UserRepository


class RateLimit(Exception):
    pass


def digest(value: str) -> str:
    return sha256(value.encode()).hexdigest()


class Pairing:
    def __init__(self, cache: Redis) -> None:
        self.cache = cache

    async def start(self, ip: str, installation: UUID) -> dict[str, str]:
        script = """
        local count=redis.call('INCR', KEYS[1])
        if count==1 then redis.call('EXPIRE', KEYS[1], 120) end
        return count
        """
        count = await cast(Awaitable[int], self.cache.eval(script, 1, "tv:limit:" + digest(ip)))
        if count > 30:
            raise RateLimit
        secret = token_hex(32)
        challenge = digest(secret)
        await self.cache.set("tv:pair:" + challenge, str(installation), ex=120)
        return {"challenge": challenge, "secret": secret}

    async def approve(self, challenge: str, owner: AccessIdentity) -> None:
        owner.require_registered()
        script = """
        local value=redis.call('GET',KEYS[1])
        if not value or string.find(value, ':') then return 0 end
        redis.call('SET',KEYS[1],value..':'..ARGV[1],'KEEPTTL')
        return 1
        """
        grant = f"{owner.user_id}:{owner.device_id}:{owner.session_id}"
        if not await cast(
            Awaitable[int], self.cache.eval(script, 1, "tv:pair:" + challenge, grant)
        ):
            raise Conflict

    async def consume(self, secret: str) -> tuple[UUID, AccessIdentity] | None:
        script = """
        local value=redis.call('GET',KEYS[1])
        if not value then return 'expired' end
        if not string.find(value, ':') then return 'pending' end
        redis.call('DEL',KEYS[1])
        return value
        """
        result = await cast(Awaitable[str], self.cache.eval(script, 1, "tv:pair:" + digest(secret)))
        if result == "pending":
            return None
        if result == "expired":
            raise Conflict
        installation, user, device, session = map(UUID, result.split(":"))
        return installation, AccessIdentity(user, device, session)


async def issue_tv(
    postgres: Postgres, settings: Settings, installation: UUID, owner: AccessIdentity
) -> LoginResult:
    async with postgres.session() as session, session.begin():
        await verify_owner(session, owner)
        user = await UserRepository(session).get_by_id(owner.user_id)
        subscription = await SubscriptionRepository(session).get_by_user_id(owner.user_id)
        devices = DeviceRepository(session)
        existing = await devices.get_by_installation_for_update(owner.user_id, installation)
        if (
            not user
            or not subscription
            or (existing and existing.platform != DevicePlatform.ANDROID_TV)
        ):
            raise InvalidSessionError
        device, _ = await DeviceService(devices).register_with_result(
            user.id,
            installation,
            DevicePlatform.ANDROID_TV,
            "Android TV",
            allow_device_management=True,
        )
        auth = await AuthSessionService(
            AuthSessionRepository(session), timedelta(seconds=settings.refresh_token_ttl_seconds)
        ).issue(user.id, device.id)
        access = AccessTokenService(settings).issue(user.id, device.id, auth.session.id)
        return LoginResult(user, subscription, device, auth, access)
