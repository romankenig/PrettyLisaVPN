"""Serialize reminder delivery with an account's cancellation acknowledgement."""

from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


async def lock_renewal_delivery(session: AsyncSession, user_id: UUID) -> None:
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"billing-renewal:{user_id}"},
    )
