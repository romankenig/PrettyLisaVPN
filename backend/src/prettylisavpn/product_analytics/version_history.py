"""Version transitions serialize on the owning device, not the whole account."""

from datetime import datetime
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from prettylisavpn.devices.model import DeviceRecord
from prettylisavpn.product_analytics.model import DeviceAppVersionRecord


def version_transition(
    current_version: str | None,
    last_observed_dt: datetime | None,
    version: str,
    observed_at: datetime,
) -> Literal["ignore", "refresh", "change"]:
    # A delayed request must not turn the current version back into a stale one.
    # Equal timestamps keep the first observation; no zero-length intervals.
    if last_observed_dt is not None and observed_at <= last_observed_dt:
        return "ignore"
    return "refresh" if current_version == version else "change"


async def record_version_history(
    session: AsyncSession, device: DeviceRecord, version: str, observed_at: datetime
) -> None:
    """Caller holds this device's row lock until both history and daily usage commit."""
    current = await session.scalar(
        select(DeviceAppVersionRecord).where(
            DeviceAppVersionRecord.device_id == device.id,
            DeviceAppVersionRecord.valid_to_dt.is_(None),
        )
    )
    action = version_transition(
        current.app_version if current else None,
        current.last_observed_dt if current else None,
        version,
        observed_at,
    )
    if action == "ignore":
        return
    if action == "refresh":
        assert current is not None
        current.last_observed_dt = observed_at
        return
    if current is not None:
        current.valid_to_dt = observed_at
        # Release the unique current-version slot before inserting its successor.
        await session.flush()
    session.add(
        DeviceAppVersionRecord(
            device_id=device.id,
            user_id=device.user_id,
            platform=device.platform.value,
            app_version=version,
            valid_from_dt=observed_at,
            valid_to_dt=None,
            last_observed_dt=observed_at,
        )
    )
