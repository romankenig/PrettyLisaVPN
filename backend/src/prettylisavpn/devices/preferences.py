"""Owner-only, revisioned configuration. Never transport domains or device secrets."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from prettylisavpn.auth.session_service import AccessIdentity, InvalidSessionError
from prettylisavpn.auth_sessions.repository import AuthSessionRepository
from prettylisavpn.devices.domain import DeviceStatus
from prettylisavpn.devices.model import DevicePreferencesRecord, DeviceRecord
from prettylisavpn.traffic.model import TrafficServiceRecord
from prettylisavpn.users.domain import UserStatus
from prettylisavpn.users.repository import UserRepository

METHODS = {"https_proxy"} | {
    base + suffix
    for base in (
        "wireguard",
        "amneziawg",
        "sstp",
        "softether",
        "shadowsocks2022",
        "vmess",
        "vless",
        "vless_reality",
        "hysteria",
        "hysteria2",
        "hysteria2_salamander",
    )
    for suffix in ("", "_relay")
}


class Conflict(Exception):
    pass


class UnknownTarget(Exception):
    pass


class Rules(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["all", "include", "exclude"]
    include: Annotated[list[UUID], Field(max_length=64)]
    exclude: Annotated[list[UUID], Field(max_length=64)]
    automatic: bool
    methods: Annotated[list[str], Field(max_length=23)]

    @model_validator(mode="after")
    def valid(self) -> "Rules":
        if not set(self.methods) <= METHODS:
            raise ValueError("unknown method")
        if any(
            len(set(items)) != len(items) for items in (self.include, self.exclude, self.methods)
        ):
            raise ValueError("duplicate choice")
        return self


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: Annotated[int, Field(ge=0)]
    rules: Rules


class Snapshot(Change):
    pending: bool
    available: Annotated[list[str], Field(min_length=1, max_length=23)]


class Report(BaseModel):
    model_config = ConfigDict(extra="forbid")
    available: Annotated[list[str], Field(min_length=1, max_length=23)]
    rules: Rules


def reconcile(old: Snapshot | None, incoming: Report | Change) -> Snapshot:
    revision = old.revision if old else 0
    if isinstance(incoming, Report):
        available = incoming.available
        if not set(available) <= METHODS or len(set(available)) != len(available):
            raise Conflict
        if old and old.pending and old.rules != incoming.rules:
            return old
        if old and old.rules == incoming.rules and old.available == available:
            return old.model_copy(update={"pending": False})
    else:
        if not old or incoming.revision != revision:
            raise Conflict
        available = old.available
    if not set(incoming.rules.methods) <= set(available):
        raise Conflict
    return Snapshot(
        revision=revision + 1,
        rules=incoming.rules,
        available=available,
        pending=isinstance(incoming, Change),
    )


async def verify_owner(session: AsyncSession, identity: AccessIdentity) -> None:
    identity.require_registered()
    user = await UserRepository(session).get_by_id(identity.user_id, for_update=True)
    auth = await AuthSessionRepository(session).get(identity.session_id)
    current = await session.get(DeviceRecord, identity.device_id)
    if (
        not user
        or user.status != UserStatus.ACTIVE
        or not auth
        or auth.user_id != identity.user_id
        or auth.device_id != identity.device_id
        or not auth.is_active(datetime.now(UTC))
        or not current
        or current.user_id != identity.user_id
        or current.status != DeviceStatus.ACTIVE
    ):
        raise InvalidSessionError


async def preferences(
    session: AsyncSession, identity: AccessIdentity, target: UUID, incoming: Report | Change | None
) -> Snapshot | None:
    await verify_owner(session, identity)
    device = await session.scalar(
        select(DeviceRecord)
        .where(
            DeviceRecord.id == target,
            DeviceRecord.user_id == identity.user_id,
            DeviceRecord.status == DeviceStatus.ACTIVE,
        )
        .with_for_update()
    )
    if not device or (isinstance(incoming, Report) and target != identity.device_id):
        raise UnknownTarget
    record = await session.get(DevicePreferencesRecord, target)
    old = Snapshot.model_validate(record.snapshot) if record else None
    if incoming is None:
        return old
    new = reconcile(old, incoming)
    if new != old:
        ids = set(new.rules.include + new.rules.exclude)
        if ids and ids != set(
            await session.scalars(
                select(TrafficServiceRecord.id).where(
                    TrafficServiceRecord.id.in_(ids), TrafficServiceRecord.enabled.is_(True)
                )
            )
        ):
            raise Conflict
        if record is None:
            record = DevicePreferencesRecord(device_id=target)
            session.add(record)
        record.snapshot = new.model_dump(mode="json")
    return new
