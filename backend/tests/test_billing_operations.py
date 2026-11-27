"""Transport shapes and provider policies; no simulated monetary result is a real charge."""

from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from billing_fake import TestBillingProvider
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from prettylisavpn.billing.model import BillingAccountRecord, BillingOperationRecord
from prettylisavpn.billing.operations_domain import (
    BillingCommand,
    ProviderMandate,
    ProviderRequest,
    ProviderResult,
    next_month,
    safe_redirect,
)
from prettylisavpn.billing.provider import validate_provider
from prettylisavpn.billing.worker import BillingWorker
from prettylisavpn.subscriptions.domain import SubscriptionPlan, SubscriptionStatus
from prettylisavpn.subscriptions.model import SubscriptionRecord


def command(**updates):
    data = {
        "action": "SUBSCRIBE",
        "payment_route": "MIR",
        "request_id": str(uuid4()),
        "expected_revision": "revision",
        "offer_id": str(uuid4()),
        "currency": "RUB",
    }
    return {**data, **updates}


@pytest.mark.parametrize("action", ["RENEW", "CANCEL"])
async def test_purchase_replaces_manual_platinum_but_cancellation_preserves_it(action):
    user, operation = uuid4(), uuid4()
    start, end = datetime.now(UTC) - timedelta(days=5), datetime(2126, 11, 16, tzinfo=UTC)
    subscription = SubscriptionRecord(
        user_id=user,
        plan=SubscriptionPlan.PLATINUM,
        status=SubscriptionStatus.ACTIVE,
        current_period_start=start,
        current_period_end=end,
        auto_renew=False,
    )
    session = AsyncMock(spec=AsyncSession)
    session.get.return_value = BillingAccountRecord(user_id=user, contract_id=uuid4())
    purchase = action == "RENEW"
    accepted = BillingCommand.model_validate(
        command(
            action=action,
            payment_route="MIR" if purchase else None,
            offer_id=str(uuid4()) if purchase else None,
        )
    )
    row = BillingOperationRecord(id=operation, user_id=user, provider_name="test-ledger-v1")
    result = ProviderResult(
        operation_id=operation,
        status="SUCCEEDED",
        amount_minor=39900 if purchase else None,
        currency="RUB" if purchase else None,
        recurring_stopped=not purchase,
        previous_mandate_revoked=not purchase,
    )
    await BillingWorker(None, None)._apply(session, subscription, row, accepted, result)
    assert subscription.plan is (
        SubscriptionPlan.PREMIUM if purchase else SubscriptionPlan.PLATINUM
    )
    assert subscription.current_period_start == start
    assert subscription.current_period_end == (next_month(end) if purchase else end)


@pytest.mark.parametrize(
    "updates",
    [
        {"amount_minor": 1},
        {"currency": "EUR"},
        {"request_id": "bad"},
        {"expected_revision": ""},
        {"payment_route": None},
        {"offer_id": None},
        {"action": "CANCEL"},
        {"action": "PLATINUM"},
        {"provider_url": "https://evil.example"},
    ],
)
def test_invalid_commands_are_not_admitted(updates):
    with pytest.raises(ValidationError):
        BillingCommand.model_validate(command(**updates))


def test_canonical_fingerprint_covers_revision_route_currency_and_action():
    data = command()
    parsed = BillingCommand.model_validate(data)
    assert (
        parsed.fingerprint()
        == BillingCommand.model_validate(dict(reversed(list(data.items())))).fingerprint()
    )
    for name, value in [
        ("expected_revision", "new"),
        ("currency", "USD"),
        ("payment_route", "CRYPTO"),
        ("offer_id", str(uuid4())),
    ]:
        assert (
            BillingCommand.model_validate({**data, name: value}).fingerprint()
            != parsed.fingerprint()
        )
    BillingCommand.model_validate(command(action="CANCEL", payment_route=None, offer_id=None))


@pytest.mark.parametrize(
    "url",
    [
        "http://payments.example.test/pay",
        "https://evil.example/pay",
        "https://payments.example.test.evil/pay",
        "https://user@payments.example.test/pay",
        "https://payments.example.test:444/pay",
        "https://payments.example.test/#f",
        "https://payments.example.test/\nsecret",
    ],
)
def test_provider_redirect_is_not_arbitrary_navigation(url):
    with pytest.raises(ValueError):
        safe_redirect(url, frozenset({"payments.example.test"}))


@pytest.mark.parametrize(
    "date,expected",
    [("2026-01-31", "2026-02-28"), ("2028-01-31", "2028-02-29"), ("2026-12-31", "2027-01-31")],
)
def test_month_is_calendar_month_with_clamped_day(date, expected):
    assert (
        next_month(datetime.fromisoformat(date).replace(tzinfo=UTC)).date().isoformat() == expected
    )


def test_cancellation_requires_both_authoritative_confirmations():
    request = ProviderRequest(
        operation_id=uuid4(),
        account_id=uuid4(),
        action="CANCEL",
        payment_route=None,
        amount_minor=None,
        currency="RUB",
        previous_mandate_reference="old",
    )
    result = ProviderResult(operation_id=request.operation_id, status="SUCCEEDED")
    for receipt in [
        result,
        result.model_copy(update={"recurring_stopped": True}),
        result.model_copy(update={"previous_mandate_revoked": True}),
    ]:
        with pytest.raises(ValueError):
            BillingWorker._validate_confirmation(request, receipt)
    BillingWorker._validate_confirmation(
        request,
        result.model_copy(update={"recurring_stopped": True, "previous_mandate_revoked": True}),
    )


def test_price_currency_and_nonrecurring_route_must_match_confirmation():
    request = ProviderRequest(
        operation_id=uuid4(),
        account_id=uuid4(),
        action="SUBSCRIBE",
        payment_route="CRYPTO",
        amount_minor=100,
        currency="USD",
    )
    result = ProviderResult(
        operation_id=request.operation_id, status="SUCCEEDED", amount_minor=100, currency="USD"
    )
    for updates in [
        {"amount_minor": 99},
        {"currency": "RUB"},
        {"mandate": ProviderMandate(reference="ref", label="test")},
    ]:
        with pytest.raises(ValueError):
            BillingWorker._validate_confirmation(request, result.model_copy(update=updates))
    BillingWorker._validate_confirmation(request, result)


@pytest.mark.parametrize("sandbox", [False, "false", None])
def test_live_adapter_cannot_be_enabled_in_this_release(sandbox):
    provider = TestBillingProvider()
    provider.sandbox = sandbox
    with pytest.raises(ValueError):
        validate_provider(provider)


@pytest.mark.parametrize("change", ["same", "missing", "not_revoked", "not_stopped"])
def test_method_change_needs_a_distinct_authority_and_confirmed_previous_revocation(change):
    request = ProviderRequest(
        operation_id=uuid4(),
        account_id=uuid4(),
        action="CHANGE_METHOD",
        payment_route=None,
        amount_minor=None,
        currency="RUB",
        previous_mandate_reference="old",
    )
    result = ProviderResult(
        operation_id=request.operation_id,
        status="SUCCEEDED",
        mandate=ProviderMandate(reference="new", label="test"),
        recurring_stopped=True,
        previous_mandate_revoked=True,
    )
    BillingWorker._validate_confirmation(request, result)
    updates = {
        "same": {"mandate": ProviderMandate(reference="old", label="test")},
        "missing": {"mandate": None},
        "not_revoked": {"previous_mandate_revoked": False},
        "not_stopped": {"recurring_stopped": False},
    }
    with pytest.raises(ValueError):
        BillingWorker._validate_confirmation(request, result.model_copy(update=updates[change]))


@pytest.mark.parametrize("flag", ["recurring_stopped", "previous_mandate_revoked"])
def test_retained_renewal_authority_cannot_also_be_confirmed_revoked(flag):
    request = ProviderRequest(
        operation_id=uuid4(),
        account_id=uuid4(),
        action="RENEW",
        payment_route="MIR",
        amount_minor=19900,
        currency="RUB",
        previous_mandate_reference="old",
    )
    result = ProviderResult(
        operation_id=request.operation_id,
        status="SUCCEEDED",
        amount_minor=19900,
        currency="RUB",
        mandate=ProviderMandate(reference="old", label="test"),
    )
    BillingWorker._validate_confirmation(request, result)
    with pytest.raises(ValueError):
        BillingWorker._validate_confirmation(request, result.model_copy(update={flag: True}))


@pytest.mark.parametrize("status", ["FAILED", "CANCELED"])
@pytest.mark.parametrize("mutation", ["mandate", "recurring_stopped", "previous_mandate_revoked"])
def test_partial_external_mutation_is_not_a_clean_terminal_failure(status, mutation):
    request = ProviderRequest(
        operation_id=uuid4(),
        account_id=uuid4(),
        action="CANCEL",
        payment_route=None,
        amount_minor=None,
        currency="RUB",
        previous_mandate_reference="old",
    )
    result = ProviderResult(operation_id=request.operation_id, status=status)
    BillingWorker._validate_outcome(request, result)
    value = ProviderMandate(reference="partial", label="test") if mutation == "mandate" else True
    with pytest.raises(ValueError, match="mutation"):
        BillingWorker._validate_outcome(request, result.model_copy(update={mutation: value}))


async def test_replacement_requires_purchase_and_keeps_legacy_request_fingerprint():
    import hashlib
    import json

    original = command()
    parsed = BillingCommand.model_validate(original)
    expected = hashlib.sha256(
        json.dumps(original, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    assert parsed.fingerprint() == expected
    replaced = parsed.model_copy(update={"replace_operation_id": uuid4()})
    assert replaced.fingerprint() != parsed.fingerprint()
    renewal = BillingCommand.model_validate(
        command(action="RENEW", renewal_notice_id=uuid4(), replace_operation_id=uuid4())
    )
    assert renewal.replace_operation_id and renewal.renewal_notice_id
    with pytest.raises(ValidationError):
        BillingCommand.model_validate(
            command(
                action="CANCEL", payment_route=None, offer_id=None, replace_operation_id=uuid4()
            )
        )


async def test_replacement_chain_requires_applied_timestamp_and_same_subscription():
    session = AsyncMock(spec=AsyncSession)
    subscription = SubscriptionRecord(id=uuid4(), updated_at=datetime.now(UTC))
    root = uuid4()
    current = BillingOperationRecord(
        id=uuid4(),
        user_id=uuid4(),
        provider_name="platega_one_time",
        command={"action": "RENEW"},
        quote={"replacement_root_id": str(root), "recurring_supported": False},
    )
    previous = BillingOperationRecord(id=root, quote={"subscription_id": str(subscription.id)})
    session.scalar.return_value = previous
    assert await BillingWorker._same_replacement_chain(session, subscription, current)
    previous.quote = {"subscription_id": str(uuid4())}
    assert not await BillingWorker._same_replacement_chain(session, subscription, current)
    session.scalar.return_value = None
    assert not await BillingWorker._same_replacement_chain(session, subscription, current)
