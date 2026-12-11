"""One-time launch audience estimate from registered accounts and known devices."""

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from prettylisavpn.account_messages.domain import Publication
from prettylisavpn.account_messages.model import MessageCampaignRecord, MessageRecord
from prettylisavpn.connections import Postgres
from prettylisavpn.demo.domain import is_demo_email
from prettylisavpn.devices.domain import DevicePlatform, DeviceStatus
from prettylisavpn.devices.model import DeviceRecord
from prettylisavpn.product_analytics.model import DeviceAppVersionRecord
from prettylisavpn.subscriptions.domain import SubscriptionPlan
from prettylisavpn.subscriptions.model import SubscriptionRecord
from prettylisavpn.subscriptions.repository import SubscriptionRepository
from prettylisavpn.users.domain import UserStatus
from prettylisavpn.users.model import UserRecord


def eligible(
    publication: Publication,
    email: str,
    platform: DevicePlatform,
    version: str,
    plan: SubscriptionPlan,
) -> bool:
    if is_demo_email(email) or plan == SubscriptionPlan.DEMO:
        return False
    if publication.plans and plan not in publication.plans:
        return False
    interval = publication.platforms.get(platform)
    if interval is None:
        return False
    try:
        return interval.contains(version)
    except ValueError:
        return False


async def audience_count(session: AsyncSession, publication: Publication, now: datetime) -> int:
    """A single SQL snapshot; multiple matching devices count only once per account."""
    versions = DeviceAppVersionRecord
    query = (
        select(UserRecord, DeviceRecord.platform, versions.app_version, SubscriptionRecord)
        .join(DeviceRecord, DeviceRecord.user_id == UserRecord.id)
        .join(
            versions, (versions.device_id == DeviceRecord.id) & (versions.user_id == UserRecord.id)
        )
        .outerjoin(SubscriptionRecord, SubscriptionRecord.user_id == UserRecord.id)
        .where(
            UserRecord.status == UserStatus.ACTIVE,
            DeviceRecord.status == DeviceStatus.ACTIVE,
            DeviceRecord.platform.in_(publication.platforms),
            versions.valid_to_dt.is_(None),
        )
    )
    if publication.user_ids:
        query = query.where(UserRecord.id.in_(publication.user_ids))
    accounts: set[UUID] = set()
    rows = await session.stream(query.execution_options(yield_per=1000))
    try:
        async for user, platform, version, subscription in rows:
            if user.id in accounts:
                continue
            plan = (
                SubscriptionRepository._to_domain(subscription).effective_plan(now)
                if subscription
                else SubscriptionPlan.FREE
            )
            if eligible(publication, user.email, platform, version, plan):
                accounts.add(user.id)
    finally:
        await rows.close()
    return len(accounts)


async def capture_audience(
    session: AsyncSession, row: MessageCampaignRecord, now: datetime
) -> None:
    """Caller holds campaign row lock; retry and legacy publications remain unchanged."""
    if row.audience_due_at is None or row.audience_due_at > now:
        return
    publication = Publication.model_validate(row.payload)
    message = await session.get(MessageRecord, row.id)
    if (
        message is not None
        and message.active
        and (publication.expires_at is None or publication.expires_at > now)
    ):
        row.audience_count = await audience_count(session, publication, now)
        row.audience_captured_at = now
    row.audience_due_at = None


async def capture_before_delivery(session: AsyncSession, identity: UUID, now: datetime) -> None:
    row = await session.scalar(
        select(MessageCampaignRecord)
        .where(MessageCampaignRecord.id == identity, MessageCampaignRecord.audience_due_at <= now)
        .with_for_update()
    )
    if row is not None:
        await capture_audience(session, row, now)


async def capture_due_audiences(postgres: Postgres) -> None:
    """Periodic worker catches scheduled launches without requiring dashboard visits."""
    async with postgres.session() as session, session.begin():
        now = datetime.now(UTC)
        rows = await session.scalars(
            select(MessageCampaignRecord)
            .where(MessageCampaignRecord.audience_due_at <= now)
            .order_by(MessageCampaignRecord.audience_due_at, MessageCampaignRecord.id)
            .limit(100)
            .with_for_update(skip_locked=True)
        )
        for row in rows:
            await capture_audience(session, row, now)
