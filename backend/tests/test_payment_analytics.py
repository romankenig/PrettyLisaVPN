"""Lifetime classification, Moscow dates and exact integer currency totals."""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from prettylisavpn.product_analytics.payments import Payment, payment_history

NOW = datetime(2026, 12, 12, 12, tzinfo=UTC)


def payment(identity, user, at, amount=19999, currency="RUB", plan="PREMIUM"):
    return Payment(identity, user, at, amount, currency, plan)


def test_first_is_lifetime_account_wide_before_period_currency_and_plan_filters():
    user = uuid4()
    rows = [
        payment("old", user, NOW - timedelta(days=100), 100, "USD", "UNKNOWN"),
        payment("new", user, NOW, 19999),
        payment("later", user, NOW + timedelta(seconds=1)),
    ]
    point = payment_history(rows, NOW, "PREMIUM")["points"][-1]
    assert point["first_count"] == 0 and point["repeat_count"] == 1
    assert point["amount_minor"] == {
        "RUB": {"first": 0, "repeat": 19999},
        "USD": {"first": 0, "repeat": 0},
    }


def test_cross_currency_multiple_payments_and_duplicates_do_not_count_users_instead():
    user = uuid4()
    rows = [payment("1", user, NOW, 1), payment("2", user, NOW, 299, "USD")]
    point = payment_history([rows[1], *rows], NOW)["points"][-1]
    assert point["first_count"] == point["repeat_count"] == 1
    assert point["amount_minor"] == {
        "RUB": {"first": 1, "repeat": 0},
        "USD": {"first": 0, "repeat": 299},
    }


def test_moscow_midnight_partial_day_empty_days_and_empty_plan_filter():
    user = UUID(int=1)
    midnight = datetime(2026, 12, 11, 21, tzinfo=UTC)
    rows = [payment("a", user, midnight - timedelta(microseconds=1)), payment("b", user, midnight)]
    report = payment_history(rows, NOW)
    assert report["timezone"] == "GMT+3" and report["partial_date"] == "2026-12-12"
    assert report["points"][-2]["first_count"] == 1
    assert report["points"][-1]["repeat_count"] == 1
    assert report["points"][0]["first_count"] == 0
    assert all(
        point["first_count"] == point["repeat_count"] == 0
        for point in payment_history(rows, NOW, ())["points"]
    )
