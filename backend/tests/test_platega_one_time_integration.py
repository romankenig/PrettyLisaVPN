import asyncio
import json
import os
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from sqlalchemy import select
from test_billing_operations_integration import due
from test_platega_integration import ProviderAPI, projection
from test_platega_integration import state as _recurring_state
from test_subscription_access_integration import access_state as _access_state

from prettylisavpn.billing.checkout_context import CheckoutContext
from prettylisavpn.billing.operations import BillingConflictError
from prettylisavpn.billing.operations_domain import BillingCommand, next_month
from prettylisavpn.billing.platega_api import (
    CreatedPayment,
    PlategaPayment,
    PlategaUnavailable,
    description_for,
)
from prettylisavpn.billing.platega_model import BillingRenewalNoticeRecord, PlategaPaymentRecord
from prettylisavpn.billing.renewals import BillingRenewals
from prettylisavpn.subscriptions.domain import SubscriptionPlan, SubscriptionStatus
from prettylisavpn.subscriptions.model import SubscriptionRecord

recurring_state = _recurring_state
access_state = _access_state

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(os.getenv("RUN_INTEGRATION_TESTS") != "1", reason="Requires PostgreSQL"),
]


class PaymentsAPI(ProviderAPI):
    async def create_payment(self, operation, account, amount, email, *, website_origin=None):
        self.payment_origin = website_origin
        self.creates += 1
        identity = uuid4()
        self.payments[identity] = PlategaPayment(
            id=identity,
            status="PENDING",
            amount_minor=amount,
            currency="RUB",
            description=description_for(operation),
            payload=str(operation),
            payment_method="SBPQR",
        )
        if self.lose_create_response:
            raise PlategaUnavailable
        return CreatedPayment(
            id=identity,
            redirect=None
            if getattr(self, "omit_create_link", False)
            else "https://checkout.provider.example/pay/%2f?z=1&a=two%20words",
        )


@pytest.fixture
async def state(recurring_state):
    api = PaymentsAPI()
    provider = recurring_state[4]
    provider.one_time = True
    provider.checkout_origin = "https://test.prettylisavpn.com"
    from prettylisavpn.billing.domain import RouteCapability

    provider.capabilities = (RouteCapability(id="SBP", currencies=("RUB",)),)
    provider.api = provider.payments.api = api
    return (*recurring_state[:3], api, *recurring_state[4:])


async def command(state, language="ru", country=None):
    view = await state[6].overview(state[2])
    return BillingCommand(
        action="SUBSCRIBE" if view.new_contract_required else "RENEW",
        payment_route="SBP",
        request_id=uuid4(),
        expected_revision=view.revision,
        offer_id=view.offers[0].id,
        currency="RUB",
        checkout_context=CheckoutContext(language=language, initial_country=country),
    )


async def confirm(state, operation):
    async with state[0].session() as session:
        payment = await session.get(PlategaPaymentRecord, operation.id)
    receipt = state[3].payments[payment.provider_id]
    state[3].payments[receipt.id] = receipt.model_copy(update={"status": "CONFIRMED"})
    body = json.dumps(
        {
            "id": str(receipt.id),
            "payload": str(operation.id),
            "amount": receipt.amount_minor // 100,
            "currency": "RUB",
            "status": "CONFIRMED",
            "paymentMethod": 2,
        }
    ).encode()
    await state[7].accept(body)
    await state[7].accept(body)
    await due(state[0], operation.id)
    assert (await state[5].get(state[2], operation.id)).status == "SUCCEEDED"
    return body


async def cancel_command(state):
    view = await state[6].overview(state[2])
    assert "CANCEL" in view.actions
    return BillingCommand(
        action="CANCEL",
        payment_route=None,
        offer_id=None,
        request_id=uuid4(),
        expected_revision=view.revision,
        currency="RUB",
    )


async def test_callback_trace_is_account_bound_and_does_not_settle_payment(state):
    from prettylisavpn.billing.platega_trace import PlategaTrace

    op = await state[5].start(state[2], await command(state))
    cache = AsyncMock()
    cache.get.return_value = json.dumps(
        {
            "account_id": str(state[1]),
            "trace_id": str(uuid4()),
            "expires_at": datetime.now(UTC).timestamp() + 300,
        }
    )
    state[7].trace = PlategaTrace(cache, "https://test.prettylisavpn.com")
    body = json.dumps(
        {"payload": str(op.id), "status": "CONFIRMED", "email": "private@example.org"}
    ).encode()
    before = await projection(state)
    await state[7].record_callback(body, 200)
    cache.eval.assert_awaited_once()
    saved = json.loads(cache.eval.call_args.args[-1])
    assert saved["body"]["email"] == "[redacted]"
    assert saved["response"] == {"http_status": 200, "body": None}
    assert await projection(state) == before
    cache.get.return_value = json.dumps(
        {
            "account_id": str(uuid4()),
            "trace_id": str(uuid4()),
            "expires_at": datetime.now(UTC).timestamp() + 300,
        }
    )
    await state[7].record_callback(body, 200)
    await state[7].record_callback(b"invalid JSON", 400)
    assert cache.eval.await_count == 1


async def test_one_time_cancel_stops_queued_reminders_and_repurchase_restores_them(state):
    op = await state[5].start(state[2], await command(state))
    await confirm(state, op)
    now = datetime.now(UTC)
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_end = now + timedelta(hours=23)
        start = subscription.current_period_start
    email = AsyncMock()
    reminders = BillingRenewals(
        state[0], state[5], state[6], email, "https://test.prettylisavpn.com"
    )
    await reminders.enqueue(now)
    async with state[0].session() as session:
        notice = await session.scalar(
            select(BillingRenewalNoticeRecord).where(BillingRenewalNoticeRecord.user_id == state[1])
        )
    before = await projection(state)
    cancellation = await cancel_command(state)
    result = await state[5].start(state[2], cancellation)
    assert result.status == "SUCCEEDED" and result.redirect_url is None
    assert (await state[5].start(state[2], cancellation)).id == result.id
    assert await projection(state) == before
    await reminders.run_once(now)
    await reminders.run_once(now + timedelta(minutes=10))
    email.send.assert_not_awaited()
    assert (await reminders.resolve(notice.token))["available"] is False
    with pytest.raises(BillingConflictError):
        await reminders.pay(notice.token, uuid4())
    view = await state[6].overview(state[2])
    assert view.plan is SubscriptionPlan.PREMIUM and view.new_contract_required
    assert view.actions == ["SUBSCRIBE"]
    assert state[3].creates == 1 and not state[3].subscriptions
    replacement = await state[5].start(state[2], await command(state))
    await confirm(state, replacement)
    view = await state[6].overview(state[2])
    assert view.plan is SubscriptionPlan.PREMIUM and not view.new_contract_required
    assert set(view.actions) == {"CANCEL", "RENEW"}
    assert view.paid_until == next_month(before[0])
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        assert subscription.current_period_start == start
        subscription.current_period_end = now + timedelta(hours=22)
    await reminders.run_once(now)
    email.send.assert_awaited_once()
    assert state[3].creates == 2


async def test_cancel_waits_for_inflight_reminder_then_prevents_more_delivery(state):
    op = await state[5].start(state[2], await command(state))
    await confirm(state, op)
    now = datetime.now(UTC)
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_end = now + timedelta(hours=23)
    sending, finish = asyncio.Event(), asyncio.Event()

    async def send(_):
        sending.set()
        await finish.wait()

    email = AsyncMock()
    email.send.side_effect = send
    reminders = BillingRenewals(
        state[0], state[5], state[6], email, "https://test.prettylisavpn.com"
    )
    delivery = asyncio.create_task(reminders.run_once(now))
    await asyncio.wait_for(sending.wait(), 5)
    cancel = asyncio.create_task(state[5].start(state[2], await cancel_command(state)))
    try:
        await asyncio.sleep(0.1)
        assert not cancel.done()
    finally:
        finish.set()
    assert (await cancel).status == "SUCCEEDED"
    await delivery
    await reminders.run_once(now + timedelta(minutes=5))
    email.send.assert_awaited_once()


async def test_payment_and_duplicate_callback_grant_one_month_then_renew_preserves_time(state):
    original = await command(state)
    op = await state[5].start(state[2], original)
    assert op.status == "PENDING" and op.redirect_url
    assert (await state[6].overview(state[2])).plan.value == "FREE"
    body = await confirm(state, op)
    end, automatic, contract = await projection(state)
    assert automatic is False and end > datetime.now(UTC) + timedelta(days=27)
    await state[7].accept(body)
    assert (await state[5].start(state[2], original)).id == op.id
    assert await projection(state) == (end, automatic, contract)
    renewal = await state[5].start(state[2], await command(state, "en", "RU"))
    await confirm(state, renewal)
    assert await projection(state) == (next_month(end), False, contract)
    assert state[3].creates == 2


@pytest.mark.parametrize("action", ["SUBSCRIBE", "RENEW"])
@pytest.mark.parametrize("outcome", ["CONFIRMED", "CANCELED"])
async def test_platinum_becomes_premium_only_after_verified_purchase(state, action, outcome):
    if action == "RENEW":
        previous = await state[5].start(state[2], await command(state))
        await confirm(state, previous)
    start, end = datetime.now(UTC) - timedelta(days=5), datetime(2126, 11, 16, tzinfo=UTC)
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.plan = SubscriptionPlan.PLATINUM
        subscription.status = SubscriptionStatus.ACTIVE
        subscription.current_period_start, subscription.current_period_end = start, end
    purchase = await command(state)
    assert purchase.action == action
    op = await state[5].start(state[2], purchase)
    assert (await state[6].overview(state[2])).plan is SubscriptionPlan.PLATINUM
    assert (await projection(state))[0] == end
    if outcome == "CONFIRMED":
        body = await confirm(state, op)
        view = await state[6].overview(state[2])
        assert view.plan is SubscriptionPlan.PREMIUM and view.paid_until == next_month(end)
        assert (await state[6].authenticated_sessions.me(state[2])).plan is SubscriptionPlan.PREMIUM
        saved = await projection(state)
        await state[7].accept(body)
        assert (await state[5].start(state[2], purchase)).id == op.id
        assert await projection(state) == saved
    else:
        async with state[0].session() as session:
            payment = await session.get(PlategaPaymentRecord, op.id)
        receipt = state[3].payments[payment.provider_id]
        state[3].payments[receipt.id] = receipt.model_copy(update={"status": "CANCELED"})
        await due(state[0], op.id)
        assert (await state[5].get(state[2], op.id)).status == "CANCELED"
        assert (await state[6].overview(state[2])).plan is SubscriptionPlan.PLATINUM
        assert (await projection(state))[0] == end
    async with state[0].session() as session:
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        assert subscription.current_period_start == start
    assert state[3].creates == (2 if action == "RENEW" else 1)


async def test_lost_post_recovers_same_payment_without_creating_again(state):
    state[3].lose_create_response = True
    original = await command(state)
    op = await state[5].start(state[2], original)
    assert op.status == "PENDING" and op.redirect_url is None
    await due(state[0], op.id)
    recovered = await state[5].get(state[2], op.id)
    assert recovered.redirect_url is None
    assert recovered.status == "PENDING"
    assert (await state[6].overview(state[2])).plan.value == "FREE"
    await confirm(state, op)
    assert state[3].creates == 1


async def test_create_without_link_preserves_id_through_receipt_timeout(state):
    api = state[3]
    api.omit_create_link = True
    original_read = api.payment
    api.payment = AsyncMock(side_effect=PlategaUnavailable)
    purchase = await command(state)
    op = await state[5].start(state[2], purchase)
    assert op.status == "PENDING" and op.redirect_url is None
    async with state[0].session() as session:
        assert (await session.get(PlategaPaymentRecord, op.id)).provider_id is not None
    api.payment = original_read
    api.recover_payments = AsyncMock(side_effect=AssertionError("ID must already be retained"))
    await due(state[0], op.id)
    restored = await state[5].get(state[2], op.id)
    assert restored.status == "PENDING" and restored.redirect_url is None
    assert api.creates == 1
    assert (await state[5].start(state[2], purchase)).id == op.id


async def test_existing_pending_payment_with_missing_redirect_is_repaired(state):
    from prettylisavpn.billing.model import BillingOperationRecord

    op = await state[5].start(state[2], await command(state))
    expected = op.redirect_url
    async with state[0].session() as session, session.begin():
        payment = await session.get(PlategaPaymentRecord, op.id)
        operation = await session.get(BillingOperationRecord, op.id)
        payment.redirect_url = operation.redirect_url = None
    await due(state[0], op.id)
    restored = await state[5].get(state[2], op.id)
    assert restored.redirect_url == expected and restored.status == "PENDING"
    assert state[3].creates == 1
    async with state[0].session() as session:
        assert (await session.get(PlategaPaymentRecord, op.id)).redirect_url == expected


@pytest.mark.parametrize("worker_due", [False, True])
async def test_legacy_guessed_checkout_is_hidden_even_during_rolling_deploy(state, worker_due):
    from prettylisavpn.billing.model import BillingOperationRecord

    purchase = await command(state)
    op = await state[5].start(state[2], purchase)
    async with state[0].session() as session, session.begin():
        payment = await session.get(PlategaPaymentRecord, op.id)
        operation = await session.get(BillingOperationRecord, op.id)
        payment.create_redirect_url = None  # pre-migration provenance is unknown
        payment.redirect_url = operation.redirect_url = "https://legacy.example/guessed"
    if worker_due:
        await due(state[0], op.id)
    restored = await state[5].get(state[2], op.id)
    assert restored.status == "PENDING" and restored.redirect_url is None
    assert (await state[5].start(state[2], purchase)).id == op.id
    await confirm(state, op)
    assert state[3].creates == 1


async def test_opaque_create_redirect_survives_restart_and_cache_repair(state):
    from prettylisavpn.billing.operations import BillingOperationsService

    purchase = await command(state)
    op = await state[5].start(state[2], purchase)
    expected = "https://checkout.provider.example/pay/%2f?z=1&a=two%20words"
    assert op.redirect_url == expected
    service = BillingOperationsService(state[0], state[5].auth, state[4])
    await due(state[0], op.id)
    assert (await service.get(state[2], op.id)).redirect_url == expected
    assert (await service.start(state[2], purchase)).redirect_url == expected
    assert state[3].creates == 1


@pytest.mark.parametrize("language,country", [("en", None), ("de", "DE")])
async def test_other_regions_do_not_admit_payments(state, language, country):
    with pytest.raises(BillingConflictError) as error:
        await state[5].start(state[2], await command(state, language, country))
    assert error.value.code == "BILLING_REGION_UNAVAILABLE" and state[3].creates == 0


async def test_mismatch_never_grants_access_and_canceled_payment_can_retry(state):
    op = await state[5].start(state[2], await command(state))
    identity = next(iter(state[3].payments))
    correct = state[3].payments[identity]
    state[3].payments[identity] = correct.model_copy(
        update={"status": "CONFIRMED", "amount_minor": correct.amount_minor + 100}
    )
    await due(state[0], op.id)
    assert (await state[5].get(state[2], op.id)).status == "PENDING"
    assert (await state[6].overview(state[2])).plan.value == "FREE"
    state[3].payments[identity] = correct.model_copy(update={"status": "CANCELED"})
    await due(state[0], op.id)
    assert (await state[5].get(state[2], op.id)).status == "CANCELED"
    assert (await state[5].start(state[2], await command(state))).id != op.id


async def test_reminder_once_retry_expiry_scoped_payment_and_stale_link(state):
    op = await state[5].start(state[2], await command(state))
    await confirm(state, op)
    now = datetime.now(UTC)
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_end = now + timedelta(hours=25)
    email = AsyncMock()
    reminders = BillingRenewals(
        state[0], state[5], state[6], email, "https://test.prettylisavpn.com"
    )
    await reminders.run_once(now)
    email.send.assert_not_awaited()
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_end = now + timedelta(hours=23)
    await asyncio.gather(reminders.run_once(now), reminders.run_once(now))
    email.send.assert_awaited_once()
    await reminders.run_once(now + timedelta(minutes=5))
    email.send.assert_awaited_once()
    async with state[0].session() as session:
        notice = await session.scalar(
            select(BillingRenewalNoticeRecord).where(BillingRenewalNoticeRecord.user_id == state[1])
        )
    assert notice.sent_at and (await reminders.resolve(notice.token))["available"]
    request = uuid4()
    renewal = await reminders.pay(notice.token, request)
    assert (await reminders.pay(notice.token, request)).id == renewal.id
    await confirm(state, renewal)
    assert (await reminders.resolve(notice.token))["available"] is False
    assert (await reminders.pay(notice.token, uuid4())).id == renewal.id
    assert state[3].creates == 2


async def test_unpaid_expiry_is_free_and_keeps_locked_price(state):
    op = await state[5].start(state[2], await command(state))
    await confirm(state, op)
    old = await state[6].overview(state[2])
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_start = datetime.now(UTC) - timedelta(days=31)
        subscription.current_period_end = datetime.now(UTC) - timedelta(seconds=1)
    current = await state[6].overview(state[2])
    assert current.plan.value == "FREE" and current.current_price == old.current_price
    assert "RENEW" in current.actions and not current.auto_renew


@pytest.mark.parametrize("unknown", [False, True])
async def test_reminder_new_request_replaces_unpaid_but_retry_keeps_receipt(state, unknown):
    paid = await state[5].start(state[2], await command(state))
    await confirm(state, paid)
    now = datetime.now(UTC)
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_end = now + timedelta(hours=23)
    reminders = BillingRenewals(
        state[0], state[5], state[6], AsyncMock(), "https://test.prettylisavpn.com"
    )
    await reminders.run_once(now)
    async with state[0].session() as session:
        notice = await session.scalar(
            select(BillingRenewalNoticeRecord).where(BillingRenewalNoticeRecord.user_id == state[1])
        )
    first_request = uuid4()
    state[3].lose_create_response = unknown
    old = await reminders.pay(notice.token, first_request)
    assert state[3].creates == 2
    resolved = await reminders.resolve(notice.token)
    assert resolved["operation"]["redirect_url"] is None
    if unknown:
        state[3].recover_payments = AsyncMock(return_value=[])
        with pytest.raises(BillingConflictError) as error:
            await reminders.pay(notice.token, uuid4())
        assert error.value.code == "BILLING_REPLACEMENT_UNAVAILABLE"
        assert state[3].creates == 2
        assert (await reminders.pay(notice.token, first_request)).id == old.id
        return
    second_request = uuid4()
    new = await reminders.pay(notice.token, second_request)
    assert new.id != old.id and new.redirect_url and state[3].creates == 3
    assert (await reminders.pay(notice.token, second_request)).id == new.id
    replay = await reminders.pay(notice.token, first_request)
    assert replay.id == old.id and replay.redirect_url is None
    assert state[3].creates == 3
    await reminders.run_once(now + timedelta(hours=17))
    async with state[0].session() as session:
        second_notice = await session.scalar(
            select(BillingRenewalNoticeRecord).where(
                BillingRenewalNoticeRecord.user_id == state[1],
                BillingRenewalNoticeRecord.id != notice.id,
            )
        )
    with pytest.raises(BillingConflictError) as conflict:
        await reminders.pay(second_notice.token, second_request)
    assert conflict.value.code == "BILLING_IDEMPOTENCY_CONFLICT"
    assert state[3].creates == 3
    before = await projection(state)
    await confirm(state, new)
    await confirm(state, old)
    assert (await projection(state))[0] == next_month(next_month(before[0]))
    assert (await reminders.pay(notice.token, uuid4())).id == new.id


async def test_failed_email_retries_same_notice_and_stale_notice_cannot_purchase(state):
    from prettylisavpn.emailing.domain import EmailProviderUnavailableError

    op = await state[5].start(state[2], await command(state))
    await confirm(state, op)
    now = datetime.now(UTC)
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_end = now + timedelta(hours=23)
    email = AsyncMock()
    email.send.side_effect = EmailProviderUnavailableError()
    reminders = BillingRenewals(
        state[0], state[5], state[6], email, "https://test.prettylisavpn.com"
    )
    await reminders.run_once(now)
    first = email.send.call_args.args[0].text_body
    async with state[0].session() as session:
        notice = await session.scalar(
            select(BillingRenewalNoticeRecord).where(BillingRenewalNoticeRecord.user_id == state[1])
        )
        assert notice.sent_at is None
    email.send.side_effect = None
    await reminders.run_once(now + timedelta(minutes=3))
    assert email.send.call_args.args[0].text_body == first
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_end += timedelta(days=5)
    assert not (await reminders.resolve(notice.token))["available"]
    with pytest.raises(BillingConflictError):
        await reminders.pay(notice.token, uuid4())
    assert state[3].creates == 1


async def test_existing_recurring_authority_can_cancel_but_cannot_buy_one_time(recurring_state):
    from test_platega_integration import subscribe

    from prettylisavpn.billing.domain import RouteCapability

    await subscribe(recurring_state)
    recurring_state[4].one_time = True
    recurring_state[4].capabilities = (RouteCapability(id="SBP", currencies=("RUB",)),)
    overview = await recurring_state[6].overview(recurring_state[2])
    assert overview.actions == ["CANCEL"]


async def test_late_confirmed_after_cancellation_is_audited_without_double_access(state):
    from prettylisavpn.billing.platega_audit import report

    op = await state[5].start(state[2], await command(state))
    identity = next(iter(state[3].payments))
    receipt = state[3].payments[identity]
    state[3].payments[identity] = receipt.model_copy(update={"status": "CANCELED"})
    await due(state[0], op.id)
    assert (await state[5].get(state[2], op.id)).status == "CANCELED"
    await state[7].accept(
        json.dumps(
            {
                "id": str(identity),
                "payload": str(op.id),
                "amount": receipt.amount_minor // 100,
                "currency": "RUB",
                "status": "CONFIRMED",
                "paymentMethod": 2,
            }
        ).encode()
    )
    assert (await state[6].overview(state[2])).plan.value == "FREE"
    assert any(
        row["operation_id"] == str(op.id)
        for row in (await report(state[0]))["one_time_review_required"]
    )


async def test_expired_period_link_renews_from_payment_and_does_not_authenticate(state):
    from prettylisavpn.users.domain import UserStatus
    from prettylisavpn.users.model import UserRecord

    op = await state[5].start(state[2], await command(state))
    await confirm(state, op)
    now = datetime.now(UTC)
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_start = now - timedelta(days=31)
        subscription.current_period_end = now + timedelta(hours=23)
    reminders = BillingRenewals(
        state[0], state[5], state[6], AsyncMock(), "https://test.prettylisavpn.com"
    )
    await reminders.run_once(now)
    async with state[0].session() as session, session.begin():
        notice = await session.scalar(
            select(BillingRenewalNoticeRecord).where(BillingRenewalNoticeRecord.user_id == state[1])
        )
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        notice.paid_until = subscription.current_period_end = now - timedelta(hours=1)
    wrong_origin = BillingRenewals(
        state[0], state[5], state[6], AsyncMock(), "https://prettylisavpn.com"
    )
    with pytest.raises(BillingConflictError):
        await wrong_origin.resolve(notice.token)
    resolved = await reminders.resolve(notice.token)
    assert resolved["available"] and "email" not in resolved and "account_id" not in resolved
    async with state[0].session() as session, session.begin():
        user = await session.get(UserRecord, state[1])
        user.status = UserStatus.BLOCKED
    with pytest.raises(BillingConflictError):
        await reminders.pay(notice.token, uuid4())
    async with state[0].session() as session, session.begin():
        user = await session.get(UserRecord, state[1])
        user.status = UserStatus.ACTIVE
    renewal = await reminders.pay(notice.token, uuid4())
    await confirm(state, renewal)
    end, automatic, contract = await projection(state)
    assert end >= next_month(now) and not automatic and contract == op.id
    async with state[0].session() as session, session.begin():
        record = await session.get(BillingRenewalNoticeRecord, notice.id)
        record.paid_until = now - timedelta(days=8)
    with pytest.raises(BillingConflictError):
        await reminders.resolve(notice.token)


async def test_shared_database_fences_old_workers_and_preserves_checkout_origin(state):
    from unittest.mock import patch

    from prettylisavpn.billing.model import BillingOperationRecord
    from prettylisavpn.billing.platega import PlategaBillingProvider
    from prettylisavpn.billing.platega_audit import report
    from prettylisavpn.billing.worker import BillingWorker

    with patch.object(state[5].worker, "process", new=AsyncMock(return_value=False)):
        op = await state[5].start(state[2], await command(state))
    async with state[0].session() as session:
        row = await session.get(BillingOperationRecord, op.id)
        assert row.provider_name == "platega_one_time"
        # This is the exact predicate in the deployed pre-0.55 worker.
        assert (
            await session.scalar(
                select(BillingOperationRecord.id).where(
                    BillingOperationRecord.id == op.id,
                    BillingOperationRecord.provider_name == "platega",
                )
            )
            is None
        )
    assert any(item["operation_id"] == str(op.id) for item in (await report(state[0]))["pending"])
    compatible = PlategaBillingProvider(
        state[0], state[3], checkout_origin="https://prettylisavpn.com"
    )
    assert not compatible.one_time
    assert await BillingWorker(state[0], compatible).process(op.id)
    assert state[3].payment_origin == "https://test.prettylisavpn.com"
    assert state[3].creates == 1
    await confirm(state, op)
    now = datetime.now(UTC)
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_end = now + timedelta(hours=23)
    wrong_mailer = AsyncMock()
    await BillingRenewals(
        state[0], state[5], state[6], wrong_mailer, "https://prettylisavpn.com"
    ).run_once(now)
    wrong_mailer.send.assert_not_awaited()
    right_mailer = AsyncMock()
    await BillingRenewals(
        state[0], state[5], state[6], right_mailer, "https://test.prettylisavpn.com"
    ).run_once(now)
    right_mailer.send.assert_awaited_once()


async def replacement_command(state, previous):
    view = await state[6].overview(state[2])
    assert view.replacement_action in ("SUBSCRIBE", "RENEW")
    return (await command(state)).model_copy(update={"replace_operation_id": previous.id})


@pytest.mark.parametrize("reverse", [False, True])
async def test_explicit_replacement_keeps_old_receipt_and_each_payment_grants_month(state, reverse):
    from prettylisavpn.billing.model import BillingOperationRecord

    original = await command(state)
    old = await state[5].start(state[2], original)
    assert old.redirect_url
    retry = await replacement_command(state, old)
    new = await state[5].start(state[2], retry)
    assert new.id != old.id and state[3].creates == 2
    assert new.redirect_url
    assert (await state[5].get(state[2], old.id)).redirect_url is None
    assert (await state[5].start(state[2], original)).redirect_url is None
    assert (await state[5].start(state[2], retry)).id == new.id
    assert state[3].creates == 2
    async with state[0].session() as session:
        replaced = await session.get(BillingOperationRecord, old.id)
        assert replaced.status == "PENDING" and replaced.superseded_at is not None
    assert (await state[6].overview(state[2])).pending_operation_id == new.id
    first, second = (new, old) if reverse else (old, new)
    first_body = await confirm(state, first)
    first_projection = await projection(state)
    second_body = await confirm(state, second)
    after = await projection(state)
    assert after[0] == next_month(first_projection[0])
    assert after[2] == first_projection[2]  # Late receipt never replaces accepted contract price.
    await state[7].accept(first_body)
    await state[7].accept(second_body)
    assert (await state[5].get(state[2], first.id)).status == "SUCCEEDED"
    assert (await state[5].get(state[2], second.id)).status == "SUCCEEDED"
    assert await projection(state) == after
    assert (await state[6].overview(state[2])).pending_operation_id is None


async def test_replacement_of_renewal_preserves_paid_time_and_contract(state):
    paid = await state[5].start(state[2], await command(state))
    await confirm(state, paid)
    before = await projection(state)
    old = await state[5].start(state[2], await command(state))
    new = await state[5].start(state[2], await replacement_command(state, old))
    await confirm(state, new)
    await confirm(state, old)
    after = await projection(state)
    assert after[0] == next_month(next_month(before[0])) and after[2] == before[2]


async def test_replacement_resolves_paid_race_without_creating_another_payment(state):
    old = await state[5].start(state[2], await command(state))
    retry = await replacement_command(state, old)
    async with state[0].session() as session:
        receipt = await session.get(PlategaPaymentRecord, old.id)
    state[3].payments[receipt.provider_id] = (
        state[3].payments[receipt.provider_id].model_copy(update={"status": "CONFIRMED"})
    )
    result = await state[5].start(state[2], retry)
    assert result.id == old.id and result.status == "SUCCEEDED" and state[3].creates == 1


@pytest.mark.parametrize("unknown", ["lost_create", "get_error", "review", "lease"])
async def test_unknown_outcome_never_admits_a_new_payment(state, unknown):
    from prettylisavpn.billing.model import BillingOperationRecord

    state[3].lose_create_response = unknown == "lost_create"
    old = await state[5].start(state[2], await command(state))
    retry = await replacement_command(state, old)
    if unknown == "lost_create":
        state[3].recover_payments = AsyncMock(return_value=[])
    elif unknown == "get_error":
        state[3].payment = AsyncMock(side_effect=PlategaUnavailable)
    else:
        async with state[0].session() as session, session.begin():
            if unknown == "review":
                row = await session.get(PlategaPaymentRecord, old.id)
                row.review_required = True
            else:
                row = await session.get(BillingOperationRecord, old.id)
                row.lease_until = datetime.now(UTC) + timedelta(minutes=1)
    with pytest.raises(BillingConflictError) as error:
        await state[5].start(state[2], retry)
    assert error.value.code == "BILLING_REPLACEMENT_UNAVAILABLE"
    assert state[3].creates == 1
    async with state[0].session() as session:
        row = await session.get(BillingOperationRecord, old.id)
        assert row.superseded_at is None and row.status == "PENDING"


async def test_replacement_race_has_only_one_current_payment_and_keeps_request_identity(state):
    from prettylisavpn.billing.model import BillingOperationRecord

    old = await state[5].start(state[2], await command(state))
    retry = await replacement_command(state, old)
    results = await asyncio.gather(
        state[5].start(state[2], retry),
        state[5].start(state[2], retry.model_copy(update={"request_id": uuid4()})),
        return_exceptions=True,
    )
    assert sum(not isinstance(result, Exception) for result in results) == 1
    assert state[3].creates == 2
    with pytest.raises(BillingConflictError):
        await state[5].start(state[2], retry.model_copy(update={"request_id": uuid4()}))
    async with state[0].session() as session:
        active = list(
            await session.scalars(
                select(BillingOperationRecord).where(
                    BillingOperationRecord.user_id == state[1],
                    BillingOperationRecord.status == "PENDING",
                    BillingOperationRecord.superseded_at.is_(None),
                )
            )
        )
        assert len(active) == 1


async def test_replaced_payment_does_not_overwrite_manual_subscription_change(state):
    from prettylisavpn.billing.model import BillingOperationRecord

    old = await state[5].start(state[2], await command(state))
    new = await state[5].start(state[2], await replacement_command(state, old))
    await confirm(state, new)
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_end += timedelta(days=3)
        subscription.updated_at = datetime.now(UTC)
        receipt = await session.get(PlategaPaymentRecord, old.id)
    before = await projection(state)
    state[3].payments[receipt.provider_id] = (
        state[3].payments[receipt.provider_id].model_copy(update={"status": "CONFIRMED"})
    )
    await due(state[0], old.id)
    assert (await state[5].get(state[2], old.id)).status == "PENDING"
    assert await projection(state) == before
    async with state[0].session() as session:
        row = await session.get(BillingOperationRecord, old.id)
        assert row.last_error == "SUBSCRIPTION_CHANGED"


async def test_replacement_cannot_cross_accounts_or_reuse_a_key_for_another_command(state):
    from prettylisavpn.billing.operations import BillingOperationNotFoundError

    old = await state[5].start(state[2], await command(state))
    retry = await replacement_command(state, old)
    with pytest.raises(BillingOperationNotFoundError):
        await state[5].start_for_account(uuid4(), retry)
    new = await state[5].start(state[2], retry)
    with pytest.raises(BillingConflictError) as error:
        await state[5].start(state[2], retry.model_copy(update={"replace_operation_id": new.id}))
    assert error.value.code == "BILLING_IDEMPOTENCY_CONFLICT"
    assert state[3].creates == 2


async def test_three_reminders_fire_at_exact_offsets_once_and_expired_link_can_renew(state):
    op = await state[5].start(state[2], await command(state))
    await confirm(state, op)
    now = datetime.now(UTC)
    end = now + timedelta(hours=25)
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_end = end
    email = AsyncMock()
    reminders = BillingRenewals(
        state[0], state[5], state[6], email, "https://test.prettylisavpn.com"
    )
    for offset, expected in [(-24, 1), (-6, 2), (1, 3)]:
        due_at = end + timedelta(hours=offset)
        await reminders.run_once(due_at - timedelta(microseconds=1))
        assert email.send.await_count == expected - 1
        await asyncio.gather(reminders.run_once(due_at), reminders.run_once(due_at))
        await reminders.run_once(due_at + timedelta(seconds=30))
        assert email.send.await_count == expected
    subjects = [call.args[0].subject for call in email.send.await_args_list]
    assert len(set(subjects)) == 3
    async with state[0].session() as session:
        notices = list(
            await session.scalars(
                select(BillingRenewalNoticeRecord).where(
                    BillingRenewalNoticeRecord.user_id == state[1]
                )
            )
        )
    assert {n.stage for n in notices} == {"DAY", "SIX_HOURS", "EXPIRED"}
    assert all(n.sent_at for n in notices)
    expired = next(n for n in notices if n.stage == "EXPIRED")
    assert (await reminders.resolve(expired.token))["available"]
    await reminders.run_once(end + timedelta(days=1))
    assert email.send.await_count == 3


async def test_renewal_suppresses_six_hour_and_expired_messages_for_old_period(state):
    op = await state[5].start(state[2], await command(state))
    await confirm(state, op)
    now = datetime.now(UTC)
    end = now + timedelta(hours=24)
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_end = end
    email = AsyncMock()
    reminders = BillingRenewals(
        state[0], state[5], state[6], email, "https://test.prettylisavpn.com"
    )
    await reminders.run_once(now)
    renewed = await state[5].start(state[2], await command(state))
    await confirm(state, renewed)
    await reminders.run_once(end - timedelta(hours=6))
    await reminders.run_once(end + timedelta(hours=1))
    assert email.send.await_count == 1
    assert (await projection(state))[0] == next_month(end)


async def test_production_renewal_moves_reminder_origin_without_repricing_test_contract(state):
    first = await state[5].start(state[2], await command(state))
    await confirm(state, first)
    original = await projection(state)
    state[4].checkout_origin = "https://prettylisavpn.com"
    renewal = await state[5].start(state[2], await command(state))
    await confirm(state, renewal)
    assert (await projection(state))[2] == original[2]
    now = datetime.now(UTC)
    async with state[0].session() as session, session.begin():
        subscription = await session.scalar(
            select(SubscriptionRecord).where(SubscriptionRecord.user_id == state[1])
        )
        subscription.current_period_end = now + timedelta(hours=24)
    test_mail, production_mail = AsyncMock(), AsyncMock()
    await BillingRenewals(
        state[0], state[5], state[6], test_mail, "https://test.prettylisavpn.com"
    ).run_once(now)
    await BillingRenewals(
        state[0], state[5], state[6], production_mail, "https://prettylisavpn.com"
    ).run_once(now)
    test_mail.send.assert_not_awaited()
    production_mail.send.assert_awaited_once()
    assert (
        "https://prettylisavpn.com/account/#renewal="
        in production_mail.send.call_args.args[0].text_body
    )
