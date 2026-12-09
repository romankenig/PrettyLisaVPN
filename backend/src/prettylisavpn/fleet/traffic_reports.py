"""One bounded traffic calculation per API process, shared by repeated readers."""

import asyncio
from collections.abc import Awaitable, Callable
from time import monotonic
from typing import Any

from prettylisavpn.fleet.domain import FleetError


class TrafficReports:
    def __init__(self, timeout: float = 60, ttl: float = 30) -> None:
        self.timeout, self.ttl = timeout, ttl
        self.task: asyncio.Task[dict[str, Any]] | None = None
        self.key: object = None
        self.finished_at = 0.0

    async def get(
        self, key: object, calculate: Callable[[], Awaitable[dict[str, Any]]]
    ) -> dict[str, Any]:
        if self.task is not None and not self.task.done():
            if self.key != key:
                # Never queue another scan or consume another DB connection.
                raise FleetError("traffic_report_busy", 503)
        elif self.task is None or self.key != key or monotonic() - self.finished_at >= self.ttl:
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
        except BaseException:
            self.finished_at = 0
            raise
