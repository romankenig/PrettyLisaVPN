"""Interval business rules: version ordering is temporal, not SemVer ordering."""

from datetime import UTC, datetime, timedelta

import pytest

from prettylisavpn.product_analytics.version_history import version_transition

NOW = datetime(2026, 11, 28, 9, tzinfo=UTC)


@pytest.mark.parametrize(
    "current,last,version,at,expected",
    [
        (None, None, "1.0.3", NOW, "change"),
        ("1.0.3", NOW, "1.0.3", NOW + timedelta(days=1), "refresh"),
        ("1.0.3", NOW, "1.0.4", NOW + timedelta(seconds=1), "change"),
        ("1.0.4", NOW, "1.0.3", NOW + timedelta(seconds=1), "change"),
        ("1.0.4", NOW, "1.0.3", NOW - timedelta(seconds=1), "ignore"),
        ("1.0.4", NOW, "1.0.4", NOW - timedelta(seconds=1), "ignore"),
        ("1.0.4", NOW, "1.0.3", NOW, "ignore"),
        ("1.0.4", NOW, "1.0.4", NOW, "ignore"),
    ],
)
def test_observed_version_transition(current, last, version, at, expected):
    assert version_transition(current, last, version, at) == expected
