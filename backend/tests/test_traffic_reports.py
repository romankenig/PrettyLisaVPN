import asyncio
from unittest.mock import AsyncMock

import pytest

from prettylisavpn.fleet.domain import FleetError
from prettylisavpn.fleet.traffic_reports import TrafficReports


async def test_report_readers_share_one_scan_and_do_not_queue_other_filters():
    gate = TrafficReports()
    started, finish = asyncio.Event(), asyncio.Event()
    calls = 0

    async def calculate():
        nonlocal calls
        calls += 1
        started.set()
        await finish.wait()
        return {"points": [1]}

    first = asyncio.create_task(gate.get(("7d", None), calculate))
    await started.wait()
    readers = [asyncio.create_task(gate.get(("7d", None), calculate)) for _ in range(20)]
    with pytest.raises(FleetError, match="traffic_report_busy"):
        await gate.get(("24h", None), calculate)
    # A browser timeout cannot cancel the shared calculation or restart it.
    first.cancel()
    with pytest.raises(asyncio.CancelledError):
        await first
    finish.set()
    assert await asyncio.gather(*readers) == [{"points": [1]}] * 20
    assert await gate.get(("7d", None), calculate) == {"points": [1]}
    assert calls == 1


async def test_failed_or_expired_report_can_retry_and_timeout_releases_resources():
    gate = TrafficReports(timeout=0.01, ttl=0)
    released = asyncio.Event()

    async def blocked():
        try:
            await asyncio.Event().wait()
        finally:
            released.set()

    with pytest.raises(FleetError, match="traffic_report_timeout"):
        await gate.get("7d", blocked)
    assert released.is_set()
    good = AsyncMock(return_value={"points": []})
    assert await gate.get("7d", good) == {"points": []}
    assert await gate.get("7d", good) == {"points": []}
    assert good.await_count == 2


async def test_cache_is_not_shared_between_filters():
    gate = TrafficReports()
    first = AsyncMock(return_value={"plan": "FREE"})
    second = AsyncMock(return_value={"plan": "PREMIUM"})
    assert await gate.get(("7d", "FREE"), first) == {"plan": "FREE"}
    assert await gate.get(("7d", "PREMIUM"), second) == {"plan": "PREMIUM"}
    assert second.await_count == 1
