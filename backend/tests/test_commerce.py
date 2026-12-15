"""Money, schedule, assignment and term boundaries for opt-in offers."""

from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError

from prettylisavpn.billing.commerce import Campaign, Promotion
from prettylisavpn.billing.operations_domain import next_month


def document():
    return dict(
        name="Fixture",
        starts="2026-01-01T00:00:00Z",
        ends="2027-01-01T00:00:00Z",
        variants=[
            dict(name=name, weight=50, packages=[dict(months=12, RUB=238800, USD=4900)])
            for name in "AB"
        ],
    )


def test_stable_assignment_across_reloads():
    key = uuid4()
    campaign = Campaign.model_validate(document())
    users = [UUID(int=i) for i in range(100)]
    first = [campaign.allocate(key, u) for u in users]
    assert set(first) == {0, 1}
    restored = Campaign.model_validate_json(campaign.model_dump_json())
    assert first == [restored.allocate(key, u) for u in users]


@pytest.mark.parametrize(
    "changes",
    [
        {"weight": 49},
        {"weight": 51},
        {"name": "B"},
        {"packages": []},
        {"promos": [{"code": "ABC", "percent": 50, "fixed": 5}]},
        {"promos": [{"code": "ABC", "fixed": 238800, "currency": "RUB"}]},
        {"promos": [{"code": "ABC", "percent": 10, "months": [1]}]},
    ],
)
def test_reject_ambiguous_or_invalid_conditions(changes):
    doc = document()
    doc["variants"][0].update(changes)
    with pytest.raises(ValidationError):
        Campaign.model_validate(doc)


def test_fixed_discount_restricted_by_currency_and_duration():
    code = Promotion(code="FIX", fixed=10000, currency="RUB", months=(12,))
    assert code.apply(238800, 12, "RUB") == 228800
    with pytest.raises(ValueError):
        code.apply(238800, 1, "RUB")
    with pytest.raises(ValueError):
        code.apply(238800, 12, "USD")
    assert Promotion(code="HALF", percent=50).apply(101, 1, "USD") == 50


def test_calendar_term_uses_original_day():
    assert next_month(datetime(2024, 2, 29, tzinfo=UTC), 12) == datetime(2025, 2, 28, tzinfo=UTC)
    assert next_month(datetime(2025, 1, 31, tzinfo=UTC), 2) == datetime(2025, 3, 31, tzinfo=UTC)
