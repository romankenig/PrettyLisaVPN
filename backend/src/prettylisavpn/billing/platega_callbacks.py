"""Authenticated, bounded callback inbox; only the server API can confirm a payment."""

import hmac
import json
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import SecretStr
from sqlalchemy import select

from prettylisavpn.billing.model import BillingOperationRecord
from prettylisavpn.billing.platega_api import minor_units
from prettylisavpn.billing.platega_model import (
    PlategaAgreementRecord,
    PlategaChargeRecord,
    PlategaPaymentRecord,
)
from prettylisavpn.billing.platega_trace import PlategaTrace, body_view, capture
from prettylisavpn.connections import Postgres

PAYMENT_STATUSES = {"CONFIRMED", "CANCELED", "CHARGEBACKED", "PARTIALLY_REFUNDED", "DISPUTED"}
SUBSCRIPTION_STATUSES = {
    "SUBSCRIPTION_ACTIVATED",
    "SUBSCRIPTION_PAST_DUE",
    "SUBSCRIPTION_CANCELLED",
    "SUBSCRIPTION_FAILED",
}


class InvalidPlategaCallback(ValueError):
    pass


class PlategaCallbacks:
    def __init__(self, postgres: Postgres, merchant_id: UUID, secret: SecretStr) -> None:
        self.postgres, self._merchant, self._secret = postgres, str(merchant_id), secret
        self.trace: PlategaTrace | None = None

    async def record_callback(self, body: bytes, status: int) -> None:
        """Only authenticated, account-bound one-time callbacks may enter diagnostics."""
        if self.trace is None:
            return
        try:
            value = json.loads(body)
            operation_id = UUID(value["payload"])
            async with self.postgres.session() as session:
                operation = await session.get(BillingOperationRecord, operation_id)
                if operation is None or operation.provider_name != "platega_one_time":
                    return
                account = operation.user_id
            async with self.trace.operation(account, operation_id):
                await capture(
                    direction="incoming",
                    phase="callback",
                    method="POST",
                    path="/api/payments/platega/callback",
                    headers={"X-MerchantId": "[redacted]", "X-Secret": "[redacted]"},
                    body=body_view(body),
                    response={
                        "http_status": status,
                        "body": None
                        if status == 200
                        else {
                            "error": {
                                "code": "PAYMENT_CALLBACK_INVALID"
                                if status == 400
                                else "PAYMENT_CALLBACK_UNAVAILABLE"
                            }
                        },
                    },
                )
        except Exception:
            pass

    def authenticated(self, merchant: str, secret: str) -> bool:
        # Both comparisons run; neither credential enters logs or exception details.
        return hmac.compare_digest(
            merchant.encode(), self._merchant.encode()
        ) & hmac.compare_digest(secret.encode(), self._secret.get_secret_value().encode())

    async def accept(self, body: bytes) -> None:
        try:
            value = json.loads(body, parse_float=Decimal)
            if not isinstance(value, dict):
                raise ValueError
            status = value["status"]
            if status not in PAYMENT_STATUSES | SUBSCRIPTION_STATUSES:
                raise ValueError
            if "subscriptionId" not in value:
                await self.accept_payment(value)
                return
            identity, provider_id = UUID(value["id"]), UUID(value["subscriptionId"])
            amount = minor_units(value["amount"])
            if value["currency"] != "RUB" or (
                status in SUBSCRIPTION_STATUSES and identity != provider_id
            ):
                raise ValueError
        except (ValueError, KeyError, TypeError, AttributeError):
            raise InvalidPlategaCallback from None
        async with self.postgres.session() as session, session.begin():
            agreement = await session.scalar(
                select(PlategaAgreementRecord)
                .where(PlategaAgreementRecord.provider_id == provider_id)
                .with_for_update()
            )
            if agreement is None:
                return  # This merchant can have unrelated products; never bind by client payload.
            operation = await session.get(BillingOperationRecord, agreement.operation_id)
            if operation is None or operation.quote["amount_minor"] != amount:
                raise InvalidPlategaCallback
            agreement.checked_at = None
            if status in SUBSCRIPTION_STATUSES:
                return  # Activation is a schedule notification, not proof of paid access.
            charge = await session.get(PlategaChargeRecord, identity, with_for_update=True)
            if charge is None:
                session.add(
                    PlategaChargeRecord(
                        id=identity,
                        agreement_id=agreement.operation_id,
                        amount_minor=amount,
                        currency="RUB",
                        status="PENDING",
                        received_at=datetime.now(UTC),
                    )
                )
            elif charge.agreement_id != agreement.operation_id or charge.amount_minor != amount:
                raise InvalidPlategaCallback
            else:
                charge.verified_at = None  # Reconcile even reordered/duplicate notifications.

    async def accept_payment(self, value: dict[str, object]) -> None:
        try:
            identity = UUID(str(value["id"]))
            operation_id = UUID(str(value["payload"]))
            amount = minor_units(value["amount"])
            status = value["status"]
            if (
                value["currency"] != "RUB"
                or value["paymentMethod"] != 2
                or status not in PAYMENT_STATUSES
            ):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            raise InvalidPlategaCallback from None
        async with self.postgres.session() as session, session.begin():
            # Existing durable admission is required even when callback beats POST response.
            operation = await session.get(
                BillingOperationRecord, operation_id, with_for_update=True
            )
            payment = await session.get(PlategaPaymentRecord, operation_id, with_for_update=True)
            if operation is None or payment is None:
                return
            if (
                operation.provider_name != "platega_one_time"
                or operation.quote.get("recurring_supported") is not False
                or operation.quote["amount_minor"] != amount
                or payment.provider_id not in (None, identity)
            ):
                raise InvalidPlategaCallback
            payment.provider_id = identity
            payment.checked_at = None
            # A late success after definite cancellation needs operator reconciliation.
            payment.review_required = (
                payment.review_required
                or status in ("CHARGEBACKED", "PARTIALLY_REFUNDED", "DISPUTED")
                or (status == "CONFIRMED" and operation.status in ("FAILED", "CANCELED"))
            )
            if operation.status == "PENDING":
                operation.next_attempt_at = datetime.now(UTC)
