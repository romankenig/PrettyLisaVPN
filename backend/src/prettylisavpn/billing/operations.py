"""Persist admission BEFORE provider IO. Retries never create another payment key."""

from datetime import UTC, datetime, timedelta
from typing import Protocol
from uuid import UUID, uuid4

from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError

from prettylisavpn.auth.session_service import AuthenticatedSessionHandler
from prettylisavpn.billing.commerce import Preview, resolve
from prettylisavpn.billing.model import BillingOperationRecord
from prettylisavpn.billing.operations_domain import BillingCommand, BillingOperation, ProviderResult
from prettylisavpn.billing.platega_model import (
    BillingRenewalNoticeRecord,
    PlategaAgreementRecord,
    PlategaPaymentRecord,
)
from prettylisavpn.billing.provider import BillingProvider, validate_provider
from prettylisavpn.billing.renewal_lock import lock_renewal_delivery
from prettylisavpn.billing.service import BillingUnavailableError, read_context
from prettylisavpn.billing.worker import BillingWorker
from prettylisavpn.connections import Postgres
from prettylisavpn.subscriptions.domain import SubscriptionPlan, SubscriptionStatus
from prettylisavpn.subscriptions.model import SubscriptionRecord


class BillingConflictError(RuntimeError):
    def __init__(self, code: str) -> None:
        self.code = code


class BillingDisabledError(RuntimeError):
    pass


class BillingOperationNotFoundError(RuntimeError):
    pass


class BillingOperationsPort(Protocol):
    async def start(self, token: str, command: BillingCommand) -> BillingOperation: ...
    async def get(self, token: str, operation_id: UUID) -> BillingOperation: ...


def public_operation(row: BillingOperationRecord) -> BillingOperation:
    return BillingOperation.model_validate(
        {"id": row.id, "status": row.status, "redirect_url": row.redirect_url}
    )


class BillingOperationsService:
    def __init__(
        self,
        postgres: Postgres,
        auth: AuthenticatedSessionHandler,
        provider: BillingProvider | None = None,
        environment: str = "development",
    ) -> None:
        self.environment = environment
        validate_provider(provider)
        self.postgres, self.auth, self.provider = postgres, auth, provider
        self.worker = BillingWorker(postgres, provider)

    async def start(self, token: str, command: BillingCommand) -> BillingOperation:
        identity = await self.auth.authenticate(token)
        identity.require_registered()
        return await self.start_for_account(identity.user_id, command)

    async def start_for_account(self, user_id: UUID, command: BillingCommand) -> BillingOperation:
        """Internal entry point after native or billing-only web authentication."""
        try:
            checked_after = datetime.now(UTC)
            if command.replace_operation_id is not None:
                resolved = await self._prepare_replacement(user_id, command)
                if resolved is not None:
                    return resolved
            async with self.postgres.session() as session, session.begin():
                if command.action == "CANCEL":
                    # Acquire before the catalogue/subscription locks: a slow SMTP send
                    # must not hold up unrelated accounts' billing admission.
                    await lock_renewal_delivery(session, user_id)
                # Same lock order as catalogue publication/legacy price confirmation.
                await session.execute(text("SELECT pg_advisory_xact_lock(903115991)"))
                subscription = await session.scalar(
                    select(SubscriptionRecord)
                    .where(SubscriptionRecord.user_id == user_id)
                    .with_for_update()
                )
                if subscription is None:
                    raise BillingUnavailableError
                existing = await session.scalar(
                    select(BillingOperationRecord).where(
                        BillingOperationRecord.user_id == user_id,
                        BillingOperationRecord.request_id == command.request_id,
                    )
                )
                if existing is not None:
                    if existing.fingerprint != command.fingerprint():
                        raise BillingConflictError("BILLING_IDEMPOTENCY_CONFLICT")
                    operation_id = existing.id
                else:
                    if self.provider is None:
                        raise BillingDisabledError
                    context = await read_context(session, user_id, self.provider, datetime.now(UTC))
                    notice = None
                    if command.renewal_notice_id is not None:
                        notice = await session.get(
                            BillingRenewalNoticeRecord,
                            command.renewal_notice_id,
                            with_for_update=True,
                        )
                        if (
                            notice is None
                            or notice.user_id != user_id
                            or command.action != "RENEW"
                            or context.account is None
                            or context.account.contract_id != notice.contract_id
                            or subscription.plan != SubscriptionPlan.PREMIUM
                            or subscription.status
                            not in (SubscriptionStatus.ACTIVE, SubscriptionStatus.CANCELED)
                            or subscription.current_period_end != notice.paid_until
                            or datetime.now(UTC) >= notice.paid_until + timedelta(days=7)
                            or subscription.auto_renew
                            or context.account.mandate_reference
                            or context.account.renewal_canceled_at is not None
                        ):
                            raise BillingConflictError("BILLING_RENEWAL_UNAVAILABLE")
                    overview = context.overview
                    if (
                        overview.pending_operation_id is not None
                        and command.replace_operation_id is None
                    ):
                        raise BillingConflictError("BILLING_OPERATION_IN_PROGRESS")
                    if overview.revision != command.expected_revision:
                        raise BillingConflictError("BILLING_REVISION_CHANGED")
                    replaced = None
                    if command.replace_operation_id is not None:
                        replaced = await session.get(
                            BillingOperationRecord,
                            command.replace_operation_id,
                            with_for_update=True,
                        )
                        payment = await session.get(
                            PlategaPaymentRecord, command.replace_operation_id
                        )
                        if (
                            replaced is None
                            or replaced.user_id != user_id
                            or overview.pending_operation_id != replaced.id
                            or overview.replacement_action != command.action
                            or replaced.provider_name != "platega_one_time"
                            or replaced.status != "PENDING"
                            or replaced.superseded_at is not None
                            or replaced.lease_until is not None
                            or replaced.last_error is not None
                            or payment is None
                            or payment.provider_id is None
                            or payment.state != "PENDING"
                            or payment.review_required
                            or payment.checked_at is None
                            or payment.checked_at < checked_after
                        ):
                            raise BillingConflictError("BILLING_REPLACEMENT_UNAVAILABLE")
                        # Local replacement is NOT provider cancellation. The old
                        # receipt remains pending and is still reconciled by workers.
                        replaced.superseded_at = datetime.now(UTC)
                        await session.flush()
                        context = await read_context(
                            session, user_id, self.provider, datetime.now(UTC)
                        )
                        overview = context.overview
                    if overview.pending_operation_id is not None:
                        raise BillingConflictError("BILLING_OPERATION_IN_PROGRESS")
                    if command.action not in overview.actions:
                        raise BillingConflictError("BILLING_ACTION_UNAVAILABLE")
                    if not self.provider.supports(
                        command.action, command.payment_route, command.currency
                    ):
                        raise BillingConflictError("BILLING_ROUTE_UNAVAILABLE")
                    offer = next(
                        (offer for offer in overview.offers if offer.id == command.offer_id), None
                    )
                    purchase = command.action in ("SUBSCRIBE", "RENEW")
                    if purchase and (
                        offer is None or command.payment_route not in self.provider.routes
                    ):
                        raise BillingConflictError("BILLING_OFFER_UNAVAILABLE")
                    if command.action == "RENEW" and (
                        overview.current_price is None
                        or overview.current_price.currency != command.currency
                    ):
                        raise BillingConflictError("BILLING_CURRENCY_LOCKED")
                    if purchase and not any(
                        cap.id == command.payment_route and command.currency in cap.currencies
                        for cap in overview.payment_routes
                    ):
                        raise BillingConflictError("BILLING_ROUTE_UNAVAILABLE")
                    if (
                        purchase
                        and self.provider.name == "platega"
                        and not any(
                            command.currency in cap.recurring_currencies
                            for cap in overview.payment_routes
                        )
                        and (
                            command.checkout_context is None
                            or not command.checkout_context.platega_available
                        )
                    ):
                        raise BillingConflictError("BILLING_REGION_UNAVAILABLE")
                    now = datetime.now(UTC)
                    amount = getattr(offer.prices, command.currency).amount_minor if offer else None
                    selection = command.selection
                    details = None
                    if selection:
                        promotion = await resolve(
                            session,
                            self.environment,
                            user_id,
                            Preview(
                                code=selection.code,
                                currency=command.currency,
                                language=command.checkout_context.language
                                if command.checkout_context
                                else "und",
                                source=selection.source,
                            ),
                            reserve=True,
                        )
                        if (
                            not promotion
                            or promotion["campaign"] != str(selection.campaign)
                            or command.payment_route not in promotion["routes"]
                            or overview.auto_renew
                        ):
                            raise BillingConflictError("BILLING_OFFER_UNAVAILABLE")
                        option = next(
                            (
                                p
                                for p in promotion["packages"]
                                if p["months"] == selection.months
                                and p["total"] == selection.total
                                and p["code"] == selection.code
                                and (
                                    p["package"] == selection.package
                                    if selection.package is not None
                                    else p["unit"] == "month"
                                    and not p["recurring"]
                                    and sum(
                                        item["unit"] == "month"
                                        and item["months"] == selection.months
                                        and not item["recurring"]
                                        for item in promotion["packages"]
                                    )
                                    == 1
                                )
                            ),
                            None,
                        )
                        if not option:
                            raise BillingConflictError("BILLING_OFFER_UNAVAILABLE")
                        recurring = option["recurring"]
                        supports_renewal = any(
                            cap.id == command.payment_route
                            and command.currency in cap.recurring_currencies
                            for cap in overview.payment_routes
                        )
                        if selection.recurring_months != (option["term"] if recurring else None):
                            raise BillingConflictError("BILLING_OFFER_UNAVAILABLE")
                        if recurring and (
                            not getattr(
                                self.provider, "supports_package_interval", lambda *_: False
                            )(command.payment_route, command.currency)
                            or command.action != "SUBSCRIBE"
                            or self.provider.name != "platega"
                        ):
                            raise BillingConflictError("BILLING_ROUTE_UNAVAILABLE")
                        if (
                            not recurring
                            and supports_renewal
                            and self.provider.name != "platega"
                            and option["total"]
                        ):
                            raise BillingConflictError("BILLING_ROUTE_UNAVAILABLE")
                        if (
                            not recurring
                            and self.provider.name == "platega"
                            and option["total"]
                            and (
                                not command.checkout_context
                                or not command.checkout_context.platega_available
                            )
                        ):
                            raise BillingConflictError("BILLING_REGION_UNAVAILABLE")
                        details = {
                            **option,
                            "campaign": promotion["campaign"],
                            "variant": promotion["variant"],
                            "preview": promotion["preview"],
                            "renewal_minor": option["total"] if recurring else amount,
                        }
                        amount = option["total"]
                    if (
                        purchase
                        and offer
                        and command.payment_route
                        and amount != 0
                        and not self.provider.supports_amount(
                            command.payment_route,
                            command.currency,
                            int(amount or 0),
                        )
                    ):
                        raise BillingConflictError("BILLING_PRICE_UNSUPPORTED")
                    quote = {
                        "recurring_supported": any(
                            cap.id == command.payment_route
                            and command.currency in cap.recurring_currencies
                            for cap in overview.payment_routes
                        )
                        if purchase
                        else command.action == "CHANGE_METHOD",
                        "subscription_id": str(subscription.id),
                        "subscription_updated_at": subscription.updated_at.isoformat(),
                        "group_id": str(
                            context.price.group_id
                            if command.action == "RENEW" and context.price
                            else context.group_id
                        ),
                        "catalog_revision": str(
                            context.price.catalog_revision
                            if command.action == "RENEW" and context.price
                            else context.catalog_revision
                        ),
                        "offer": offer.model_dump(mode="json") if offer else None,
                        "amount_minor": amount,
                        **({"commerce": details} if details else {}),
                        "previous_mandate_reference": context.account.mandate_reference
                        if context.account
                        else None,
                    }
                    grant = details is not None and amount == 0
                    if details:
                        quote["recurring_supported"] = details["recurring"]
                        if details["recurring"] and offer:
                            frozen = offer.model_dump(mode="json")
                            frozen["prices"][command.currency] = {"amount_minor": amount}
                            quote["offer"] = frozen
                    operation_id = uuid4()
                    if replaced is not None:
                        quote["replacement_root_id"] = replaced.quote.get(
                            "replacement_root_id", str(replaced.id)
                        )
                    provider_name = self.provider.name
                    local_cancel = command.action == "CANCEL" and context.one_time_contract
                    if grant:
                        if replaced or quote["previous_mandate_reference"]:
                            raise BillingConflictError("BILLING_OFFER_UNAVAILABLE")
                        provider_name = "commerce_grant"
                    if provider_name == "platega" and purchase and not quote["recurring_supported"]:
                        provider_name = "platega_one_time"
                        quote["checkout_origin"] = getattr(self.provider, "checkout_origin", None)
                        if quote["checkout_origin"] not in (
                            "https://prettylisavpn.com",
                            "https://test.prettylisavpn.com",
                        ):
                            raise BillingUnavailableError
                    if replaced is not None and provider_name != "platega_one_time":
                        raise BillingConflictError("BILLING_REPLACEMENT_UNAVAILABLE")
                    row = BillingOperationRecord(
                        id=operation_id,
                        user_id=user_id,
                        request_id=command.request_id,
                        fingerprint=command.fingerprint(),
                        command=command.model_dump(mode="json"),
                        quote=quote,
                        provider_name="platega_one_time" if local_cancel else provider_name,
                        status="PENDING",
                        next_attempt_at=now,
                        created_at=now,
                        attempts=0,
                    )
                    session.add(row)
                    if local_cancel or grant:
                        # No external authority exists for a one-time purchase. Persist
                        # cancellation and its idempotent receipt atomically, never as
                        # a PENDING row that an older provider worker might process.
                        await self.worker._apply(
                            session,
                            subscription,
                            row,
                            command,
                            ProviderResult(
                                operation_id=row.id,
                                status="SUCCEEDED",
                                renewal_canceled=local_cancel,
                            ),
                        )
                        row.status, row.completed_at = "SUCCEEDED", now
                    if notice is not None:
                        await session.flush()
                        notice.operation_id = operation_id
            # Transaction is durably committed before the first external call.
            await self.worker.process(operation_id)
            return await self._get_owned(user_id, operation_id)
        except SQLAlchemyError:
            raise BillingUnavailableError from None

    async def _prepare_replacement(
        self, user_id: UUID, command: BillingCommand
    ) -> BillingOperation | None:
        """Resolve ownership/idempotency before fresh provider IO, outside DB locks."""
        async with self.postgres.session() as session:
            existing = await session.scalar(
                select(BillingOperationRecord).where(
                    BillingOperationRecord.user_id == user_id,
                    BillingOperationRecord.request_id == command.request_id,
                )
            )
            if existing is not None:
                if existing.fingerprint != command.fingerprint():
                    raise BillingConflictError("BILLING_IDEMPOTENCY_CONFLICT")
                return await self._get_owned(user_id, existing.id)
            previous = await session.get(BillingOperationRecord, command.replace_operation_id)
            if previous is None or previous.user_id != user_id:
                raise BillingOperationNotFoundError
            if previous.superseded_at is not None or previous.provider_name != "platega_one_time":
                raise BillingConflictError("BILLING_REPLACEMENT_UNAVAILABLE")
        await self.worker.process(previous.id, force=True)
        result = await self._get_owned(user_id, previous.id)
        # If already paid/terminal, show that result. A fresh explicit purchase
        # uses a new overview; this retry must not unexpectedly charge again.
        return result if result.status != "PENDING" else None

    async def _get_owned(self, user_id: UUID, operation_id: UUID) -> BillingOperation:
        async with self.postgres.session() as session:
            row = await session.scalar(
                select(BillingOperationRecord).where(
                    BillingOperationRecord.id == operation_id,
                    BillingOperationRecord.user_id == user_id,
                )
            )
            if row is None:
                raise BillingOperationNotFoundError
            result = public_operation(row)
            if row.status == "PENDING" and row.provider_name in ("platega", "platega_one_time"):
                # During rolling deployment an old worker may still write a guessed
                # URL into the operation cache. Only new POST provenance is public.
                evidence: PlategaPaymentRecord | PlategaAgreementRecord | None
                if row.provider_name == "platega_one_time":
                    evidence = await session.get(PlategaPaymentRecord, row.id)
                else:
                    evidence = await session.get(PlategaAgreementRecord, row.id)
                redirect = evidence.create_redirect_url if evidence else None
                if redirect != row.redirect_url or row.superseded_at is not None:
                    redirect = None
                if isinstance(evidence, PlategaPaymentRecord) and evidence.review_required:
                    redirect = None
                result = result.model_copy(update={"redirect_url": redirect})
            return result

    async def get(self, token: str, operation_id: UUID) -> BillingOperation:
        identity = await self.auth.authenticate(token)
        identity.require_registered()
        return await self.get_for_account(identity.user_id, operation_id)

    async def get_for_account(self, user_id: UUID, operation_id: UUID) -> BillingOperation:
        try:
            await self._get_owned(user_id, operation_id)
            await self.worker.process(operation_id)
            return await self._get_owned(user_id, operation_id)
        except SQLAlchemyError:
            raise BillingUnavailableError from None
