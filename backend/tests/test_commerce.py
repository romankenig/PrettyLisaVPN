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


@pytest.mark.parametrize("emails", [[], [""], ["a@b.com", "bad"], ["Name <a@b.com>"]])
def test_invalid_email_filter_never_opens_to_everyone(emails):
    with pytest.raises(ValidationError):
        Campaign.model_validate({**document(), "emails": emails})


def test_email_filter_is_exact_and_survives_round_trip():
    assert Campaign.model_validate(document()).includes_email("other@example.org")
    c = Campaign.model_validate(
        {**document(), "emails": [" Me@ya.ru ", "me@ya.ru", "b+x@mail.org"]}
    )
    restored = Campaign.model_validate_json(c.model_dump_json())
    assert restored.emails == ("me@ya.ru", "b+x@mail.org")
    assert restored.includes_email("ME@YA.RU")
    assert not restored.includes_email("me@yandex.ru")
    assert not restored.includes_email("b@mail.org")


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
        {"promos": [{"code": "ABC", "fixed": 238801, "currency": "RUB"}]},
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


def test_terms_and_stacking():
    from prettylisavpn.billing.commerce import Package, Preview, discount

    package = Package(months=2, unit="year", RUB=10000)
    assert package.term == 24 and Package(months=3, unit="week", USD=700).days == 21
    promos = [
        Promotion(code="LOW", percent=10, automatic=True),
        Promotion(code="HIGH", priority=10, fixed=1000, currency="RUB", automatic=True),
    ]
    assert discount(10000, package, Preview(), promos, False) == (9000, ["HIGH"])
    assert discount(10000, package, Preview(), promos, True) == (8100, ["HIGH", "LOW"])
    assert Promotion(code="GIFT", percent=100).apply(39900, 1, "RUB") == 0
    assert (
        len(
            Campaign.model_validate(
                {**document(), "emails": [f"user{i}@mail.org" for i in range(120)]}
            ).emails
        )
        == 120
    )


def test_combined_filters_and_sampling():
    from types import SimpleNamespace

    from prettylisavpn.billing.commerce import Preview, eligible

    c = Campaign.model_validate(
        {
            **document(),
            "plans": ["FREE"],
            "sources": ["demo"],
            "platforms": ["IOS"],
            "languages": ["ru"],
            "traffic": 50,
        }
    )
    profile = SimpleNamespace(email="user@a.org", plan="FREE", platforms=["IOS"])
    key = uuid4()
    ctx = Preview(language="ru", source="demo")
    choices = [eligible(c, key, UUID(int=i), profile, ctx) for i in range(100)]
    assert any(choices) and not all(choices)
    assert not eligible(c, key, uuid4(), profile, Preview(language="en", source="demo"))
    assert not eligible(c, key, uuid4(), profile, Preview(language="ru"))
    assert choices == [eligible(c, key, UUID(int=i), profile, ctx) for i in range(100)]
