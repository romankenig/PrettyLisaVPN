"""One-time SBP payments. The committed fence forbids reposting an uncertain create."""

from datetime import UTC, datetime, timedelta

from prettylisavpn.billing.model import BillingOperationRecord
from prettylisavpn.billing.operations_domain import ProviderRequest, ProviderResult, safe_redirect
from prettylisavpn.billing.platega_api import (
    PLATEGA_REDIRECT_HOSTS,
    PlategaCreateRejected,
    PlategaPort,
    PlategaUnavailable,
    description_for,
)
from prettylisavpn.billing.platega_model import PlategaPaymentRecord
from prettylisavpn.connections import Postgres
from prettylisavpn.users.model import UserRecord


class PlategaOneTime:
    def __init__(self, postgres: Postgres, api: PlategaPort) -> None:
        self.postgres, self.api = postgres, api

    async def reconcile(self, request: ProviderRequest) -> ProviderResult:
        if (
            request.action not in ("SUBSCRIBE", "RENEW")
            or request.payment_route != "SBP"
            or request.currency != "RUB"
            or request.amount_minor is None
            or request.previous_mandate_reference
            or request.recurring_supported is not False
            or request.checkout_origin is None
        ):
            raise ValueError("Invalid one-time purchase")
        first_create = False
        async with self.postgres.session() as session, session.begin():
            operation = await session.get(
                BillingOperationRecord, request.operation_id, with_for_update=True
            )
            if (
                operation is None
                or operation.user_id != request.account_id
                or operation.provider_name != "platega_one_time"
                or operation.quote["amount_minor"] != request.amount_minor
                or operation.quote.get("recurring_supported") is not False
                or operation.quote.get("checkout_origin") != request.checkout_origin
            ):
                raise ValueError("Invalid one-time operation binding")
            row = await session.get(PlategaPaymentRecord, request.operation_id)
            if row is None:
                row = PlategaPaymentRecord(
                    operation_id=request.operation_id,
                    create_started_at=datetime.now(UTC),
                    review_required=False,
                )
                session.add(row)
                first_create = True
            user = await session.get(UserRecord, request.account_id)
            if user is None:
                raise ValueError("Account unavailable")
            email = user.email
        if row.state == "CreateRejected" and row.provider_id is None:
            return ProviderResult(operation_id=request.operation_id, status="FAILED")
        if row.review_required:
            return ProviderResult(operation_id=request.operation_id, status="PENDING")
        if row.provider_id is None:
            if first_create:
                try:
                    created = await self.api.create_payment(
                        request.operation_id,
                        request.account_id,
                        request.amount_minor,
                        email,
                        website_origin=request.checkout_origin,
                    )
                except PlategaCreateRejected:
                    async with self.postgres.session() as session, session.begin():
                        current = await session.get(
                            PlategaPaymentRecord, request.operation_id, with_for_update=True
                        )
                        if current is None or current.provider_id is not None:
                            raise PlategaUnavailable from None
                        current.state = "CreateRejected"
                    return ProviderResult(operation_id=request.operation_id, status="FAILED")
                provider_id, redirect = created.id, created.redirect
            else:
                matches = await self.api.recover_payments(
                    request.operation_id, row.create_started_at - timedelta(minutes=5)
                )
                if len(matches) != 1:
                    return ProviderResult(operation_id=request.operation_id, status="PENDING")
                provider_id, redirect = matches[0].id, None
            async with self.postgres.session() as session, session.begin():
                current = await session.get(
                    PlategaPaymentRecord, request.operation_id, with_for_update=True
                )
                if current is None or current.provider_id not in (None, provider_id):
                    raise PlategaUnavailable
                current.provider_id = provider_id
                current.redirect_url = safe_redirect(redirect, PLATEGA_REDIRECT_HOSTS)
        else:
            provider_id, redirect = row.provider_id, row.redirect_url
        receipt = await self.api.payment(provider_id)
        if (
            receipt.id != provider_id
            or receipt.amount_minor != request.amount_minor
            or receipt.currency != "RUB"
            or receipt.description != description_for(request.operation_id)
            or receipt.payload != str(request.operation_id)
            or receipt.payment_method not in ("SBPQR", 2)
        ):
            raise PlategaUnavailable
        # Also repairs rows whose ID was recovered before checkout URLs were retained.
        redirect = safe_redirect(redirect or receipt.redirect_url, PLATEGA_REDIRECT_HOSTS)
        async with self.postgres.session() as session, session.begin():
            current = await session.get(
                PlategaPaymentRecord, request.operation_id, with_for_update=True
            )
            if current is None or current.provider_id != receipt.id:
                raise PlategaUnavailable
            current.state = receipt.status
            current.redirect_url = redirect
            current.checked_at = datetime.now(UTC)
            current.review_required = current.review_required or receipt.status in (
                "CHARGEBACKED",
                "PARTIALLY_REFUNDED",
                "DISPUTED",
            )
            review = current.review_required
        if review:
            return ProviderResult(operation_id=request.operation_id, status="PENDING")
        if receipt.status == "CONFIRMED":
            return ProviderResult(
                operation_id=request.operation_id,
                status="SUCCEEDED",
                amount_minor=receipt.amount_minor,
                currency="RUB",
            )
        return ProviderResult(
            operation_id=request.operation_id,
            status="CANCELED" if receipt.status == "CANCELED" else "PENDING",
            redirect_url=redirect if receipt.status == "PENDING" else None,
        )
