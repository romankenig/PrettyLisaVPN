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


@pytest.mark.parametrize(
    "host", ["pay.platega.io", "payplatega.com", "payment.platega.com", "platigate.net"]
)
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
                "redirect": f"https://{host}/?token=test",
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
    assert created.redirect == f"https://{host}/?token=test"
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
        "https://pay.platega.io.evil.test/",
        "https://pay.platega.io/#secret",
        "https://user@pay.platega.io/",
        "https://payplatega.com.evil.test/",
        "http://payplatega.com/",
        "https://user@payplatega.com/",
        "https://payplatega.com:444/",
        "https://payment.platega.com.evil.test/",
        "https://user@payment.platega.com/",
        "https://payment.platega.com:444/",
        "https://platigate.net.evil.test/",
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


@pytest.mark.parametrize("host", ["pay.platega.io", "payplatega.com"])
async def test_pending_payment_recovers_checkout_from_bound_success_route(host):
    merchant, payment = uuid4(), uuid4()
    value = {
        "id": str(payment),
        "mechantId": str(merchant),
        "status": "PENDING",
        "paymentDetails": {"amount": 399, "currency": "RUB"},
        "paymentMethod": "SBPQR",
        "payformSuccessUrl": f"https://{host}/success/p/{payment}?mh={merchant}",
    }
    api = PlategaAPI(
        merchant,
        SecretStr("unit-test-secret-not-real"),
        transport=httpx.MockTransport(lambda _: httpx.Response(200, json=value)),
    )
    receipt = await api.payment(payment)
    assert receipt.redirect_url == f"https://{host}/p/{payment}?mh={merchant}"
    assert "mh=" not in repr(receipt)
    value["status"] = "CONFIRMED"
    assert (await api.payment(payment)).redirect_url is None


@pytest.mark.parametrize(
    "template",
    [
        "https://evil.test/success/p/{payment}?mh={merchant}",
        "http://payplatega.com/success/p/{payment}?mh={merchant}",
        "https://payplatega.com/success/p/{other}?mh={merchant}",
        "https://payplatega.com/success/p/{payment}?mh={other}",
        "https://payplatega.com/success/p/{payment}?mh={merchant}&mh={merchant}",
        "https://payplatega.com/success/p/{payment}?mh={merchant}&return=https://evil.test",
        "https://payplatega.com/success/p/{payment}?mh={merchant}#fragment",
        "https://payplatega.com/success",
        "https://payplatega.com/p/{payment}?mh={merchant}",
        "https://payment.platega.com/success?id={other}&mh={merchant}",
        "https://payment.platega.com/success?id={payment}&mh={other}",
        "https://payment.platega.com/success?id={payment}&mh={merchant}&id={payment}",
        "https://payment.platega.com/success?id={payment}&mh={merchant}&return=https://evil.test",
        "https://payment.platega.com/success?id={payment}&mh={merchant}#fragment",
        "https://platigate.net/success?id={other}&mh={merchant}",
        "https://platigate.net/success?id={payment}&mh={other}",
        "https://platigate.net/success?id={payment}&mh={merchant}&id={payment}",
        "https://platigate.net/success?id={payment}&mh={merchant}&mh={merchant}",
        "https://platigate.net/success?id={payment}&mh={merchant}&return=https://evil.test",
        "https://platigate.net/success?id={payment}&mh={merchant}#fragment",
        "https://platigate.net.evil.test/success?id={payment}&mh={merchant}",
        "https://platigate.net/p/{payment}?mh={merchant}",
        "not a URL",
        "",
        None,
    ],
)
def test_checkout_recovery_never_guesses_unknown_or_mismatched_routes(template):
    from prettylisavpn.billing.platega_api import payment_checkout_url

    merchant, payment = uuid4(), uuid4()
    value = (
        template.format(payment=payment, merchant=merchant, other=uuid4()) if template else template
    )
    assert payment_checkout_url(value, payment, merchant) is None


@pytest.mark.parametrize("host", ["payment.platega.com", "platigate.net"])
async def test_current_platega_form_recovers_only_bound_pending_payment(host):
    merchant, payment = uuid4(), uuid4()
    value = {
        "id": str(payment),
        "mechantId": str(merchant),
        "status": "PENDING",
        "paymentDetails": {"amount": 399, "currency": "RUB"},
        "paymentMethod": "SBPQR",
        "payformSuccessUrl": f"https://{host}/success?id={payment}&mh={merchant}",
    }
    api = PlategaAPI(
        merchant,
        SecretStr("unit-test-secret-not-real"),
        transport=httpx.MockTransport(lambda _: httpx.Response(200, json=value)),
    )
    assert (await api.payment(payment)).redirect_url == (
        f"https://{host}/?id={payment}&mh={merchant}"
    )
    for status in ("CANCELED", "CONFIRMED"):
        value["status"] = status
        assert (await api.payment(payment)).redirect_url is None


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
