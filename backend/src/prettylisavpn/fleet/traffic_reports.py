"""One bounded traffic calculation per API process, shared by repeated readers."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from time import monotonic
from typing import Any
from uuid import UUID

from sqlalchemy.exc import SQLAlchemyError

from prettylisavpn.config import Settings
from prettylisavpn.connections import Postgres
from prettylisavpn.fleet.domain import FleetError
from prettylisavpn.fleet.traffic_service import TrafficService
from prettylisavpn.product_analytics.domain import PlanFilter


class TrafficReports:
    def __init__(self, timeout: float = 60, ttl: float = 30) -> None:
        self.timeout, self.ttl = timeout, ttl
        self.task: asyncio.Task[dict[str, Any]] | None = None
        self.key: object = None
        self.finished_at = 0.0

    async def history(
        self,
        settings: Settings,
        period: str,
        node_ids: list[UUID] | None,
        *,
        plan: PlanFilter = None,
    ) -> dict[str, Any]:
        key = (period, None if node_ids is None else tuple(sorted(set(node_ids))), plan)

        async def calculate() -> dict[str, Any]:
            # Reports must never consume the authentication/heartbeat pool. Their
            # SQL deadline is separate too; the whole calculation is still bounded.
            postgres = Postgres(
                settings.model_copy(
                    update={
                        "postgres_pool_size": 1,
                        "postgres_max_overflow": 0,
                        "dependency_timeout_seconds": 30,
                    }
                )
            )
            try:
                return await TrafficService(postgres, settings).history(period, node_ids, plan=plan)
            finally:
                await postgres.close()

        return await self.get(key, calculate)

    async def get(
        self, key: object, calculate: Callable[[], Awaitable[dict[str, Any]]]
    ) -> dict[str, Any]:
        if self.task is not None and not self.task.done():
            if self.key != key:
                # Never queue another scan or consume another DB connection.
                raise FleetError("traffic_report_busy", 503)
        elif (
            self.task is None
            or self.key != key
            or self.finished_at == 0
            or monotonic() - self.finished_at >= self.ttl
        ):
            self.key = key
            self.task = asyncio.create_task(self._calculate(calculate))
            # A disconnected reader must not leave an unobserved exception.
            self.task.add_done_callback(lambda task: None if task.cancelled() else task.exception())
        return await asyncio.shield(self.task)

    async def _calculate(
        self, calculate: Callable[[], Awaitable[dict[str, Any]]]
    ) -> dict[str, Any]:
        try:
            async with asyncio.timeout(self.timeout):
                result = await calculate()
            self.finished_at = monotonic()
            return result
        except TimeoutError:
            self.finished_at = 0
            raise FleetError("traffic_report_timeout", 503) from None
        except SQLAlchemyError:
            self.finished_at = 0
            logging.getLogger(__name__).warning("traffic_report_database_unavailable")
            raise FleetError("traffic_report_unavailable", 503) from None
        except BaseException:
            self.finished_at = 0
            raise
