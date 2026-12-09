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


async def test_report_uses_private_pool_and_closes_it(monkeypatch):
    from unittest.mock import Mock

    import prettylisavpn.fleet.traffic_reports as module
    from prettylisavpn.config import Settings

    pool = Mock(close=AsyncMock())
    create = Mock(return_value=pool)
    service = Mock(history=AsyncMock(return_value={"points": []}))
    monkeypatch.setattr(module, "Postgres", create)
    monkeypatch.setattr(module, "TrafficService", Mock(return_value=service))
    settings = Settings(dependency_timeout_seconds=2, postgres_pool_size=5)
    gate = TrafficReports()
    assert await gate.history(settings, "7d", None) == {"points": []}
    private = create.call_args.args[0]
    assert private.postgres_pool_size == 1 and private.postgres_max_overflow == 0
    assert private.dependency_timeout_seconds == 30
    assert settings.dependency_timeout_seconds == 2 and settings.postgres_pool_size == 5
    pool.close.assert_awaited_once()
    service.history.assert_awaited_once_with("7d", None, plan=None)
    await gate.history(settings, "7d", None)
    create.assert_called_once()


async def test_database_failure_is_safe_retryable_and_never_cached():
    from sqlalchemy.exc import InterfaceError

    gate = TrafficReports()
    calculate = AsyncMock(
        side_effect=[InterfaceError("private query", {}, Exception("private")), {"ok": True}]
    )
    with pytest.raises(FleetError, match="traffic_report_unavailable") as failure:
        await gate.get("7d", calculate)
    assert "private" not in str(failure.value)
    assert await gate.get("7d", calculate) == {"ok": True}
