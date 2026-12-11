from datetime import UTC, datetime, timedelta

import pytest

from prettylisavpn.account_messages.campaign_timeline import timeline_points


@pytest.mark.parametrize("duration", [1, 99, 101, 1000001, 86400000000, 9000000000000])
def test_points_are_hourly_unique_and_end_at_observation(duration):
    start = datetime(2026, 1, 1, tzinfo=UTC)
    end = start + timedelta(microseconds=duration)
    points = timeline_points(start, end)
    assert points[0] == start and points[-1] == end
    assert all(at == start + timedelta(hours=i) for i, at in enumerate(points[:-1]))
    assert points[-1] - points[-2] <= timedelta(hours=1)
    assert all(a < b for a, b in zip(points, points[1:], strict=False))


def test_scheduled_and_instant_campaigns():
    start = datetime(2026, 1, 1, tzinfo=UTC)
    assert timeline_points(start, start - timedelta(seconds=1)) == []
    assert timeline_points(start, start) == [start]
