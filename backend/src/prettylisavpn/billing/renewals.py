"""Durable 24-hour reminders with payment-only, expiring renewal links."""

import asyncio
import secrets
from datetime import UTC, datetime, timedelta
from html import escape
from uuid import UUID, uuid4

from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError

from prettylisavpn.billing.checkout_context import CheckoutContext
from prettylisavpn.billing.model import (
    BillingAccountRecord,
    BillingContractRecord,
    BillingOperationRecord,
)
from prettylisavpn.billing.operations import BillingConflictError, BillingOperationsService
from prettylisavpn.billing.operations_domain import BillingCommand, BillingOperation
from prettylisavpn.billing.platega_model import BillingRenewalNoticeRecord, PlategaPaymentRecord
from prettylisavpn.billing.renewal_lock import lock_renewal_delivery
from prettylisavpn.billing.service import BillingOverviewService
from prettylisavpn.connections import Postgres
from prettylisavpn.emailing.domain import EmailDeliveryError, EmailProvider, OutboundEmail
from prettylisavpn.subscriptions.domain import SubscriptionPlan, SubscriptionStatus
from prettylisavpn.subscriptions.model import SubscriptionRecord
from prettylisavpn.users.domain import UserStatus
from prettylisavpn.users.model import UserRecord


def reminder_email(
    recipient: str, notice: BillingRenewalNoticeRecord, amount: int
) -> OutboundEmail:
    russian = notice.language.split("-")[0] == "ru"
    language = notice.language.split("-")[0]
    prefix = (
        ""
        if language == "ru"
        else "/" + (language if language in ("en", "de", "fr", "es", "zh") else "en")
    )
    url = notice.website_origin + prefix + "/account/#renewal=" + notice.token
    deadline = notice.paid_until.astimezone(UTC).strftime("%Y-%m-%d %H:%M UTC")
    price = f"{amount / 100:.2f} RUB"
    subject = "Пора продлить PrettyLisaVPN" if russian else "Time to renew PrettyLisaVPN"
    body = (
        (
            f"Оплаченный доступ PrettyLisaVPN заканчивается {deadline}.\n"
            f"Оплатите ещё один календарный месяц за {price}:\n{url}\n\n"
            "Автоматического списания нет. При оплате оставшийся срок сохраняется. "
            "Без оплаты после указанной даты будет доступен бесплатный тариф.\n"
            "Ссылка действительна ещё 7 дней после окончания оплаченного периода."
        )
        if russian
        else (
            f"Your paid PrettyLisaVPN access ends on {deadline}.\n"
            f"Pay {price} for another calendar month:\n{url}\n\n"
            "There is no automatic charge. Payment preserves your remaining paid time. "
            "Without payment, your plan becomes Free at the deadline.\n"
            "This link remains valid for 7 days after the paid period ends."
        )
    )
    html = (
        "<!doctype html><html><body>"
        + "".join(
            f"<p>{escape(line)}</p>"
            if line != url
            else f'<p><a href="{escape(url, quote=True)}">{escape(url)}</a></p>'
            for line in body.splitlines()
            if line
        )
        + "</body></html>"
    )
    return OutboundEmail(recipient=recipient, subject=subject, text_body=body, html_body=html)


class BillingRenewals:
    def __init__(
        self,
        postgres: Postgres,
        operations: BillingOperationsService,
        overview: BillingOverviewService,
        email: EmailProvider | None,
        website_origin: str,
    ) -> None:
        self.postgres, self.operations, self.overview = postgres, operations, overview
        self.email, self.website_origin = email, website_origin

    async def _notice(self, token: str) -> BillingRenewalNoticeRecord:
        async with self.postgres.session() as session:
            row = await session.scalar(
                select(BillingRenewalNoticeRecord).where(
                    BillingRenewalNoticeRecord.token == token,
                    BillingRenewalNoticeRecord.website_origin == self.website_origin,
                )
            )
            user = await session.get(UserRecord, row.user_id) if row else None
            if (
                row is None
                or user is None
                or user.status != UserStatus.ACTIVE
                or datetime.now(UTC) >= row.paid_until + timedelta(days=7)
            ):
                raise BillingConflictError("BILLING_RENEWAL_UNAVAILABLE")
            return row

    async def resolve(self, token: str) -> dict[str, object]:
        notice = await self._notice(token)
        async with self.postgres.session() as session:
            contract = await session.get(BillingContractRecord, notice.contract_id)
            subscription = await session.scalar(
                select(SubscriptionRecord).where(SubscriptionRecord.user_id == notice.user_id)
            )
            account = await session.get(BillingAccountRecord, notice.user_id)
            operation = (
                await session.get(BillingOperationRecord, notice.operation_id)
                if notice.operation_id
                else None
            )
            if contract is None or subscription is None or account is None:
                raise BillingConflictError("BILLING_RENEWAL_UNAVAILABLE")
            available = (
                subscription.plan == SubscriptionPlan.PREMIUM
                and subscription.status in (SubscriptionStatus.ACTIVE, SubscriptionStatus.CANCELED)
                and subscription.current_period_end == notice.paid_until
                and not subscription.auto_renew
                and account.contract_id == notice.contract_id
                and account.mandate_reference is None
                and account.renewal_canceled_at is None
            )
            return {
                "amount_minor": contract.amount_minor,
                "currency": contract.currency,
                "paid_until": notice.paid_until.isoformat(),
                "available": available,
                "operation": {
                    "id": str(operation.id),
                    "status": operation.status,
                    "redirect_url": operation.redirect_url,
                }
                if operation
                else None,
            }

    async def pay(self, token: str, request_id: UUID) -> BillingOperation:
        notice = await self._notice(token)
        if notice.operation_id:
            previous = await self.operations.get_for_account(notice.user_id, notice.operation_id)
            if previous.status in ("PENDING", "SUCCEEDED"):
                return previous
        overview = await self.overview.overview_for_account(notice.user_id)
        if "RENEW" not in overview.actions or not overview.offers:
            raise BillingConflictError("BILLING_RENEWAL_UNAVAILABLE")
        return await self.operations.start_for_account(
            notice.user_id,
            BillingCommand(
                action="RENEW",
                payment_route="SBP",
                request_id=request_id,
                expected_revision=overview.revision,
                offer_id=overview.offers[0].id,
                currency="RUB",
                checkout_context=CheckoutContext(
                    language=notice.language, initial_country=notice.initial_country
                ),
                renewal_notice_id=notice.id,
            ),
        )

    async def enqueue(self, now: datetime) -> None:
        async with self.postgres.session() as session, session.begin():
            rows = (
                await session.execute(
                    select(SubscriptionRecord, BillingAccountRecord, BillingOperationRecord)
                    .join(
                        BillingAccountRecord,
                        BillingAccountRecord.user_id == SubscriptionRecord.user_id,
                    )
                    .join(
                        BillingOperationRecord,
                        BillingOperationRecord.id == BillingAccountRecord.contract_id,
                    )
                    .join(
                        PlategaPaymentRecord,
                        PlategaPaymentRecord.operation_id == BillingOperationRecord.id,
                    )
                    .join(UserRecord, UserRecord.id == SubscriptionRecord.user_id)
                    .where(
                        SubscriptionRecord.plan == SubscriptionPlan.PREMIUM,
                        SubscriptionRecord.status.in_(
                            (SubscriptionStatus.ACTIVE, SubscriptionStatus.CANCELED)
                        ),
                        SubscriptionRecord.current_period_start <= now,
                        SubscriptionRecord.auto_renew.is_(False),
                        SubscriptionRecord.current_period_end > now,
                        SubscriptionRecord.current_period_end <= now + timedelta(days=1),
                        BillingAccountRecord.mandate_reference.is_(None),
                        BillingAccountRecord.renewal_canceled_at.is_(None),
                        BillingOperationRecord.status == "SUCCEEDED",
                        BillingOperationRecord.quote["checkout_origin"].astext
                        == self.website_origin,
                        PlategaPaymentRecord.review_required.is_(False),
                        UserRecord.status == UserStatus.ACTIVE,
                    )
                )
            ).all()
            for subscription, account, operation in rows:
                context = CheckoutContext.model_validate(operation.command["checkout_context"])
                await session.execute(
                    insert(BillingRenewalNoticeRecord)
                    .values(
                        id=uuid4(),
                        user_id=subscription.user_id,
                        contract_id=account.contract_id,
                        paid_until=subscription.current_period_end,
                        token=secrets.token_urlsafe(32),
                        language=context.language,
                        initial_country=context.initial_country,
                        website_origin=self.website_origin,
                        next_attempt_at=now,
                        attempts=0,
                    )
                    .on_conflict_do_nothing(constraint="uq_billing_renewal_period")
                )

    async def run_once(self, now: datetime | None = None) -> None:
        if self.email is None:
            return
        now = now or datetime.now(UTC)
        await self.enqueue(now)
        for _ in range(20):
            async with self.postgres.session() as session, session.begin():
                notice = await session.scalar(
                    select(BillingRenewalNoticeRecord)
                    .where(
                        BillingRenewalNoticeRecord.sent_at.is_(None),
                        BillingRenewalNoticeRecord.website_origin == self.website_origin,
                        BillingRenewalNoticeRecord.paid_until > now,
                        BillingRenewalNoticeRecord.next_attempt_at <= now,
                        or_(
                            BillingRenewalNoticeRecord.lease_until.is_(None),
                            BillingRenewalNoticeRecord.lease_until <= now,
                        ),
                    )
                    .order_by(BillingRenewalNoticeRecord.next_attempt_at)
                    .with_for_update(skip_locked=True)
                    .limit(1)
                )
                if notice is None:
                    return
                notice.claim_token = uuid4()
                notice.lease_until = datetime.now(UTC) + timedelta(minutes=2)
                notice.attempts += 1
                user = await session.get(UserRecord, notice.user_id)
                contract = await session.get(BillingContractRecord, notice.contract_id)
                subscription = await session.scalar(
                    select(SubscriptionRecord).where(SubscriptionRecord.user_id == notice.user_id)
                )
                account = await session.get(BillingAccountRecord, notice.user_id)
                if (
                    user is None
                    or user.status != UserStatus.ACTIVE
                    or contract is None
                    or subscription is None
                    or subscription.plan != SubscriptionPlan.PREMIUM
                    or subscription.status
                    not in (SubscriptionStatus.ACTIVE, SubscriptionStatus.CANCELED)
                    or subscription.current_period_end != notice.paid_until
                    or subscription.auto_renew
                    or account is None
                    or account.contract_id != notice.contract_id
                    or account.renewal_canceled_at is not None
                    or account.mandate_reference is not None
                ):
                    notice.next_attempt_at = notice.paid_until + timedelta(days=1)
                    continue
                email = reminder_email(user.email, notice, contract.amount_minor)
            delivered = False
            try:
                async with self.postgres.session() as session, session.begin():
                    await lock_renewal_delivery(session, notice.user_id)
                    account = await session.get(BillingAccountRecord, notice.user_id)
                    subscription = await session.scalar(
                        select(SubscriptionRecord).where(
                            SubscriptionRecord.user_id == notice.user_id
                        )
                    )
                    # A cancellation may have committed after this notice was claimed.
                    # Hold only the account-specific delivery lock through SMTP; the
                    # cancellation cannot be acknowledged while a send is still active.
                    if renewal_notice_current(notice, subscription, account):
                        await asyncio.wait_for(self.email.send(email), timeout=60)
                        delivered = True
            except (EmailDeliveryError, TimeoutError, OSError):
                pass
            async with self.postgres.session() as session, session.begin():
                current = await session.get(
                    BillingRenewalNoticeRecord, notice.id, with_for_update=True
                )
                if current is not None and current.claim_token == notice.claim_token:
                    current.sent_at = datetime.now(UTC) if delivered else None
                    current.claim_token = current.lease_until = None
                    current.next_attempt_at = now + timedelta(
                        minutes=min(60, 2 ** min(current.attempts, 6))
                    )

    async def run(self, stop: asyncio.Event) -> None:
        while not stop.is_set():
            try:
                await self.run_once()
            except (SQLAlchemyError, ValueError):
                pass
            try:
                await asyncio.wait_for(stop.wait(), timeout=30)
            except TimeoutError:
                pass


def renewal_notice_current(
    notice: BillingRenewalNoticeRecord,
    subscription: SubscriptionRecord | None,
    account: BillingAccountRecord | None,
) -> bool:
    return bool(
        subscription
        and account
        and subscription.plan == SubscriptionPlan.PREMIUM
        and subscription.status in (SubscriptionStatus.ACTIVE, SubscriptionStatus.CANCELED)
        and subscription.current_period_end == notice.paid_until
        and subscription.current_period_end > datetime.now(UTC)
        and not subscription.auto_renew
        and account.contract_id == notice.contract_id
        and account.mandate_reference is None
        and account.renewal_canceled_at is None
    )
