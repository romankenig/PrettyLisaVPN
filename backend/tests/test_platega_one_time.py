import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import httpx
import pytest
from pydantic import SecretStr

from prettylisavpn.billing.checkout_context import CheckoutContext
from prettylisavpn.billing.model import BillingAccountRecord
from prettylisavpn.billing.operations_domain import BillingCommand
from prettylisavpn.billing.platega_api import PlategaAPI, description_for
from prettylisavpn.billing.platega_model import BillingRenewalNoticeRecord
from prettylisavpn.billing.renewals import reminder_email, renewal_notice_current
from prettylisavpn.subscriptions.domain import SubscriptionPlan, SubscriptionStatus
from prettylisavpn.subscriptions.model import SubscriptionRecord


@pytest.mark.parametrize(
    "change", [None, "canceled", "mandate", "contract", "period", "expired", "free", "automatic"]
)
def test_reminder_delivery_requires_current_uncanceled_purchase(change):
    end, contract = datetime.now(UTC) + timedelta(hours=23), uuid4()
    notice = BillingRenewalNoticeRecord(contract_id=contract, paid_until=end)
    account = BillingAccountRecord(contract_id=contract)
    subscription = SubscriptionRecord(
        plan=SubscriptionPlan.PREMIUM,
        status=SubscriptionStatus.CANCELED,
        current_period_end=end,
        auto_renew=False,
    )
    if change == "canceled":
        account.renewal_canceled_at = datetime.now(UTC)
    if change == "mandate":
        account.mandate_reference = "existing"
    if change == "contract":
        account.contract_id = uuid4()
    if change == "period":
        subscription.current_period_end += timedelta(days=1)
    if change == "expired":
        subscription.current_period_end = notice.paid_until = datetime.now(UTC) - timedelta(
            seconds=1
        )
    if change == "free":
        subscription.plan = SubscriptionPlan.FREE
    if change == "automatic":
        subscription.auto_renew = True
    assert renewal_notice_current(notice, subscription, account) is (change is None)


@pytest.mark.parametrize(
    "language,country,allowed",
    [
        ("ru", None, True),
        ("ru-RU", "US", True),
        ("en", "RU", True),
        ("de", "DE", False),
        ("en", None, False),
        ("und", None, False),
    ],
)
def test_checkout_routes_by_language_or_initial_country(language, country, allowed):
    assert CheckoutContext(language=language, initial_country=country).platega_available is allowed


def test_existing_command_fingerprint_is_unchanged():
    import hashlib

    command = dict(
        action="SUBSCRIBE",
        payment_route="SBP",
        request_id=str(uuid4()),
        expected_revision="v1",
        offer_id=str(uuid4()),
        currency="RUB",
    )
    expected = hashlib.sha256(
        json.dumps(command, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    assert BillingCommand.model_validate(command).fingerprint() == expected


@pytest.mark.parametrize("host", ["pay.platega.io", "checkout.provider.example", "platigate.net"])
async def test_one_time_transport_has_no_subscription_or_charge_interval(host):
    merchant, operation, account, transaction = uuid4(), uuid4(), uuid4(), uuid4()

    def handler(request):
        body = json.loads(request.content)
        assert body == {
            "paymentMethod": 2,
            "paymentDetails": {"amount": 399, "currency": "RUB"},
            "description": description_for(operation),
            "payload": str(operation),
            "metadata": {"user_email": "payer@example.com", "userId": str(account)},
            "return": f"https://test.prettylisavpn.com/account/success/?operation={operation}",
            "failedUrl": f"https://test.prettylisavpn.com/account/failure/?operation={operation}",
        }
        return httpx.Response(
            200,
            json={
                "transactionId": str(transaction),
                "merchantId": str(merchant),
                "paymentMethod": "SBPQR",
                "status": "PENDING",
                "redirect": f"https://{host}/pay/%2f?z=1&a=two%20words",
            },
        )

    api = PlategaAPI(
        merchant,
        SecretStr("unit-test-secret-not-real"),
        website_origin="https://test.prettylisavpn.com",
        transport=httpx.MockTransport(handler),
    )
    created = await api.create_payment(operation, account, 39900, "payer@example.com")
    assert created.id == transaction
    assert created.redirect == f"https://{host}/pay/%2f?z=1&a=two%20words"
    assert "token=test" not in repr(created)
    # A worker on the other host must still return to the persisted admission origin.
    api.website_origin = "https://prettylisavpn.com"
    await api.create_payment(
        operation,
        account,
        39900,
        "payer@example.com",
        website_origin="https://test.prettylisavpn.com",
    )
    with pytest.raises(ValueError):
        await api.create_payment(
            operation, account, 39900, "payer@example.com", website_origin="https://evil.test"
        )


@pytest.mark.parametrize(
    "redirect",
    [
        "http://pay.platega.io/",
        "https://pay.platega.io/#secret",
        "https://user@pay.platega.io/",
        "http://payplatega.com/",
        "https://user@payplatega.com/",
        "https://payplatega.com:444/",
        "https://user@payment.platega.com/",
        "https://payment.platega.com:444/",
        "http://platigate.net/",
        "https://user@platigate.net/",
        "https://platigate.net:444/",
        "https://platigate.net/#secret",
        None,
    ],
)
async def test_one_time_transport_rejects_untrusted_redirect(redirect):
    merchant = uuid4()
    api = PlategaAPI(
        merchant,
        SecretStr("unit-test-secret-not-real"),
        transport=httpx.MockTransport(
            lambda request: httpx.Response(
                200,
                json={
                    "transactionId": str(uuid4()),
                    "merchantId": str(merchant),
                    "paymentMethod": "SBPQR",
                    "status": "PENDING",
                    "redirect": redirect,
                },
            )
        ),
    )
    result = await api.create_payment(uuid4(), uuid4(), 39900, "payer@example.com")
    assert result.id and result.redirect is None


@pytest.mark.parametrize("host", ["pay.platega.io", "platigate.net", "checkout.provider.example"])
@pytest.mark.parametrize("status", ["PENDING", "CONFIRMED", "CANCELED"])
async def test_status_success_url_is_never_a_checkout_link(host, status):
    merchant, payment = uuid4(), uuid4()
    value = {
        "id": str(payment),
        "mechantId": str(merchant),
        "status": status,
        "paymentDetails": {"amount": 399, "currency": "RUB"},
        "paymentMethod": "SBPQR",
        "payformSuccessUrl": f"https://{host}/success?id={payment}&mh={merchant}",
        "redirect": "https://checkout.provider.example/also-not-a-create-response",
    }
    api = PlategaAPI(
        merchant,
        SecretStr("unit-test-secret-not-real"),
        transport=httpx.MockTransport(lambda _: httpx.Response(200, json=value)),
    )
    receipt = await api.payment(payment)
    assert receipt.status == status
    assert "redirect_url" not in receipt.model_dump()
    assert "mh=" not in repr(receipt)


@pytest.mark.parametrize("language", ["ru", "en"])
def test_reminder_contains_scoped_fragment_link_and_no_autocharge_claim(language):
    notice = BillingRenewalNoticeRecord(
        language=language,
        paid_until=datetime(2026, 12, 24, tzinfo=UTC),
        website_origin="https://test.prettylisavpn.com",
        token="a" * 43,
    )
    email = reminder_email("payer@example.com", notice, 39900)
    assert "399.00 RUB" in email.text_body
    assert "2026-12-24 00:00 UTC" in email.text_body
    assert "/account/#renewal=" + "a" * 43 in email.text_body
    assert "pay.platega.io" not in email.text_body
    assert (
        "автоматического" not in email.text_body.lower()
        or "автоматического списания нет" in email.text_body.lower()
    )
    assert "a" * 43 not in repr(email)


@pytest.mark.parametrize("language", ["ru", "en", "de", "fr", "es", "zh"])
@pytest.mark.parametrize("stage", ["DAY", "SIX_HOURS", "EXPIRED"])
def test_three_branded_email_templates_have_one_safe_payment_link(language, stage):
    notice = BillingRenewalNoticeRecord(
        language=language,
        stage=stage,
        paid_until=datetime(2026, 12, 24, 14, 35, tzinfo=UTC),
        website_origin="https://prettylisavpn.com",
        token="a" * 43,
    )
    email = reminder_email("payer@example.com", notice, 39900)
    assert "14:35 UTC" in email.text_body
    for token in ("PrettyLisaVPN", "#2c016d", "#51d6ca", "Rubik", "/assets/brand-mark.png"):
        assert token in email.html_body
    assert "platega" not in email.html_body.lower()
    assert email.html_body.count("#renewal=") == 1
    assert "<script" not in email.html_body


def test_month_preserves_1735_and_rolls_short_month_without_midnight():
    from datetime import timezone

    from prettylisavpn.billing.operations_domain import next_month

    local = datetime(2026, 11, 27, 17, 35, 42, tzinfo=timezone(timedelta(hours=3)))
    end = next_month(local.astimezone(UTC)).astimezone(local.tzinfo)
    assert end == datetime(2026, 12, 27, 17, 35, 42, tzinfo=local.tzinfo)
    assert next_month(datetime(2027, 1, 31, 14, 35, tzinfo=UTC)) == datetime(
        2027, 2, 28, 14, 35, tzinfo=UTC
    )


@pytest.mark.parametrize(
    "hours,stage",
    [
        (-25, None),
        (-24, "DAY"),
        (-7, "DAY"),
        (-6, "SIX_HOURS"),
        (-1, "SIX_HOURS"),
        (0, None),
        (0.5, None),
        (1, "EXPIRED"),
        (24, "EXPIRED"),
        (168, None),
    ],
)
def test_reminder_stage_boundaries_never_send_early_or_replay_stale_stages(hours, stage):
    from prettylisavpn.billing.renewals import notice_stage

    end = datetime(2026, 11, 28, 16, tzinfo=UTC)
    assert notice_stage(end, end + timedelta(hours=hours)) == stage
