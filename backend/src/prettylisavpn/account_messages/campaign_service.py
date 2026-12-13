"""Atomic draft lifecycle; test deliveries never share the campaign message ID."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid5

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from prettylisavpn.account_messages.campaign_audience import capture_audience
from prettylisavpn.account_messages.campaign_domain import (
    CampaignError,
    CampaignInput,
    CampaignUpdate,
    campaign_status,
)
from prettylisavpn.account_messages.campaign_timeline import campaign_timeline, reporting_window
from prettylisavpn.account_messages.domain import Publication
from prettylisavpn.account_messages.model import (
    MessageCampaignRecord,
    MessageCampaignTestRecord,
    MessageReceiptRecord,
    MessageRecord,
    MessageRevisionRecord,
)
from prettylisavpn.account_messages.service import MessagePublicationService
from prettylisavpn.connections import Postgres
from prettylisavpn.demo.domain import is_demo_email
from prettylisavpn.users.domain import UserStatus
from prettylisavpn.users.model import UserRecord


class CampaignService:
    def __init__(self, postgres: Postgres, *, shared_control_plane: bool = False) -> None:
        self.postgres = postgres
        self.shared_control_plane = shared_control_plane
        self.publisher = MessagePublicationService(postgres)

    async def _lock(self, session: AsyncSession, identity: UUID) -> MessageCampaignRecord:
        row = await session.scalar(
            select(MessageCampaignRecord)
            .where(MessageCampaignRecord.id == identity)
            .with_for_update()
        )
        if row is None:
            raise CampaignError("CAMPAIGN_NOT_FOUND", 404)
        return row

    def _version(self, row: MessageCampaignRecord, version: int) -> None:
        if row.version != version:
            raise CampaignError("CAMPAIGN_CHANGED")

    async def create(self, data: CampaignInput) -> UUID:
        identity = data.publication.id
        payload = data.publication.storage_payload()
        async with self.postgres.session() as session, session.begin():
            await session.execute(
                insert(MessageCampaignRecord)
                .values(
                    id=identity,
                    name=data.name,
                    payload=payload,
                    version=1,
                    published=False,
                )
                .on_conflict_do_nothing()
            )
            row = await self._lock(session, identity)
            if row.name != data.name or row.payload != payload:
                raise CampaignError("CAMPAIGN_CHANGED")
            # Never adopt or overwrite an unrelated CLI publication.
            if not row.published and await session.get(MessageRecord, identity) is not None:
                raise CampaignError("CAMPAIGN_ID_IN_USE")
        return identity

    async def save(self, identity: UUID, data: CampaignUpdate) -> None:
        if data.publication.id != identity:
            raise CampaignError("CAMPAIGN_ID_MISMATCH", 422)
        async with self.postgres.session() as session, session.begin():
            row = await self._lock(session, identity)
            self._version(row, data.version)
            if row.published:
                raise CampaignError("CAMPAIGN_IMMUTABLE")
            row.name, row.payload = data.name, data.publication.storage_payload()
            row.version += 1
            row.updated_at = datetime.now(UTC)
            await self._withdraw_tests(session, identity)

    async def _registered(self, session: AsyncSession, identities: list[UUID]) -> None:
        users = list(await session.scalars(select(UserRecord).where(UserRecord.id.in_(identities))))
        if len(users) != len(set(identities)) or any(
            user.status is not UserStatus.ACTIVE or is_demo_email(user.email) for user in users
        ):
            raise CampaignError("CAMPAIGN_RECIPIENT_UNAVAILABLE", 422)

    async def publish(self, identity: UUID, version: int) -> None:
        async with self.postgres.session() as session, session.begin():
            row = await self._lock(session, identity)
            self._version(row, version)
            if row.published:
                return  # retry cannot reactivate a withdrawn message
            publication = Publication.model_validate(row.payload)
            if publication.expires_at and publication.expires_at <= datetime.now(UTC):
                raise CampaignError("CAMPAIGN_EXPIRED", 422)
            if publication.user_ids:
                await self._registered(session, publication.user_ids)
            if await session.get(MessageRecord, identity) is not None:
                raise CampaignError("CAMPAIGN_ID_IN_USE")
            await self.publisher.publish_in_session(session, publication, "dashboard")
            row.published = True
            row.updated_at = datetime.now(UTC)
            row.audience_due_at = max(row.updated_at, publication.starts_at or row.updated_at)
            await capture_audience(session, row, row.updated_at)
            await self._withdraw_tests(session, identity)

    async def test(self, identity: UUID, version: int, user_id: UUID) -> UUID:
        test_id = uuid5(identity, f"test/{version}/{user_id}")
        async with self.postgres.session() as session, session.begin():
            row = await self._lock(session, identity)
            self._version(row, version)
            if row.published:
                raise CampaignError("CAMPAIGN_IMMUTABLE")
            await self._registered(session, [user_id])
            if await session.get(MessageCampaignTestRecord, test_id) is not None:
                return test_id
            # Test starts now, lasts at most 24 hours, and ignores commercial audience filters.
            payload = {
                **row.payload,
                "id": test_id,
                "user_ids": [user_id],
                "plans": None,
                "starts_at": None,
                "expires_at": datetime.now(UTC) + timedelta(hours=24),
            }
            await self.publisher.publish_in_session(
                session, Publication.model_validate(payload), "dashboard-test"
            )
            session.add(
                MessageCampaignTestRecord(
                    message_id=test_id,
                    campaign_id=identity,
                    draft_version=version,
                    user_id=user_id,
                )
            )
        return test_id

    async def _withdraw_tests(self, session: AsyncSession, identity: UUID) -> None:
        await session.execute(
            update(MessageRecord)
            .where(
                MessageRecord.id.in_(
                    select(MessageCampaignTestRecord.message_id).where(
                        MessageCampaignTestRecord.campaign_id == identity
                    )
                )
            )
            .values(active=False)
        )

    async def withdraw(self, identity: UUID, version: int) -> None:
        async with self.postgres.session() as session, session.begin():
            row = await self._lock(session, identity)
            self._version(row, version)
            # Published drafts are immutable. Preserve the first withdrawal timestamp.
            changed = await session.scalar(
                update(MessageRecord)
                .where(MessageRecord.id == identity, MessageRecord.active.is_(True))
                .values(active=False)
                .returning(MessageRecord.id)
            )
            await self._withdraw_tests(session, identity)
            if changed is not None or not row.published:
                row.updated_at = datetime.now(UTC)

    async def _view(
        self, session: AsyncSession, row: MessageCampaignRecord, *, detail: bool
    ) -> dict[str, Any]:
        publication = Publication.model_validate(row.payload)
        message = await session.get(MessageRecord, row.id)
        now = datetime.now(UTC)
        revision = await session.get(MessageRevisionRecord, (row.id, 1)) if message else None
        started = ended = None
        if revision is not None:
            started, ended = reporting_window(
                revision.published_at,
                publication.starts_at,
                publication.expires_at,
                row.updated_at if message and not message.active else None,
                now,
            )
        receipts = MessageReceiptRecord
        counts = (
            await session.execute(
                select(
                    func.count(receipts.user_id),
                    func.count(receipts.acknowledged_at),
                    func.count(receipts.acted_at),
                ).where(receipts.message_id == row.id, receipts.revision == 1)
            )
        ).one()
        return {
            "id": row.id,
            "name": row.name,
            "version": row.version,
            "status": campaign_status(message.active if message else None, publication, now),
            "started_at": started,
            "ended_at": ended,
            "published": row.published,
            "created_at": row.created_at,
            "updated_at": row.updated_at,
            "starts_at": publication.starts_at,
            "expires_at": publication.expires_at,
            "dismissal_mode": publication.dismissal_mode,
            "delivered": counts[0],
            "acknowledged": counts[1] if publication.dismissal_mode == "ONCE" else None,
            "acted": counts[2],
            "audience_count": row.audience_count,
            "audience_captured_at": row.audience_captured_at,
            **({"publication": row.payload} if detail else {}),
        }

    async def list(self, offset: int) -> dict[str, Any]:
        async with self.postgres.session() as session:
            rows = list(
                await session.scalars(
                    select(MessageCampaignRecord)
                    .order_by(MessageCampaignRecord.created_at.desc(), MessageCampaignRecord.id)
                    .offset(offset)
                    .limit(51)
                )
            )
            return {
                "items": [await self._view(session, row, detail=False) for row in rows[:50]],
                "has_more": len(rows) > 50,
                "shared_control_plane": self.shared_control_plane,
            }

    async def get(self, identity: UUID) -> dict[str, Any]:
        async with self.postgres.session() as session:
            row = await session.get(MessageCampaignRecord, identity)
            if row is None:
                raise CampaignError("CAMPAIGN_NOT_FOUND", 404)
            result = await self._view(session, row, detail=True)
            tests = list(
                await session.scalars(
                    select(MessageCampaignTestRecord)
                    .where(MessageCampaignTestRecord.campaign_id == identity)
                    .order_by(MessageCampaignTestRecord.created_at.desc())
                    .limit(50)
                )
            )
            result["timeline"] = None
            start = result["started_at"]
            if result["status"] == "SCHEDULED":
                start = result["starts_at"]
            if start is not None:
                result["timeline"] = await campaign_timeline(
                    session,
                    identity,
                    start,
                    result["ended_at"] or result["expires_at"],
                    datetime.now(UTC),
                    result["dismissal_mode"] == "ONCE",
                )
            result["tests"] = [
                {
                    "message_id": test.message_id,
                    "user_id": test.user_id,
                    "version": test.draft_version,
                    "created_at": test.created_at,
                }
                for test in tests
            ]
            return result
