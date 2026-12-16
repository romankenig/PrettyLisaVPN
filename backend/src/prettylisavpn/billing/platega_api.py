"""Server-only Platega transport. A timeout never authorizes another create.

Contract: docs.platega.com, payment/subscription API, reviewed 2026-11-27.
Responses are reduced to business evidence; optional private diagnostics redact before storage.
"""

import json
import logging
import re
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Literal, Protocol
from uuid import UUID, uuid4

import httpx
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, SecretStr

from prettylisavpn.billing.operations_domain import safe_redirect
from prettylisavpn.billing.platega_trace import body_view, capture, redact

logger = logging.getLogger(__name__)
PLATEGA_API_ORIGIN = "https://api.payplatform.cc"


def log_http_failure(status: int, content: bytes) -> None:
    """Keep only bounded error identifiers, never provider text, URLs or payer data."""
    code, trace = "unknown", "unknown"
    try:
        value = json.loads(content)
        if isinstance(value, dict):
            raw_code = value.get("code")
            if isinstance(raw_code, str) and re.fullmatch(
                r"(?:[A-Z][a-zA-Z]{0,31}:)?[A-Z][A-Z0-9_]{0,63}", raw_code
            ):
                code = raw_code
            raw_trace = value.get("traceId")
            if isinstance(raw_trace, str) and len(raw_trace) in (32, 36):
                try:
                    trace = str(UUID(raw_trace))
                except ValueError:
                    pass
    except (ValueError, UnicodeError):
        pass
    logger.warning("platega_http_error status=%d code=%s trace=%s", status, code, trace)


class PlategaUnavailable(RuntimeError):
    pass


class PlategaCreateRejected(PlategaUnavailable):
    """The create request was explicitly rejected before a subscription existed."""


def create_was_rejected(status: int, content: bytes) -> bool:
    if status != 400:
        return False
    try:
        value = json.loads(content)
    except (ValueError, UnicodeError):
        return False
    return (
        isinstance(value, dict)
        and value.get("code") == "Common:VAL_0001"
        and value.get("type") == 4001
        and isinstance(value.get("data"), list)
        and bool(value["data"])
        and all(
            isinstance(item, dict) and isinstance(item.get("key"), str) for item in value["data"]
        )
        and not any(key in value for key in ("transactionId", "subscriptionId", "redirect"))
    )


def minor_units(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, Decimal)):
        raise ValueError("Invalid payment amount")
    amount = Decimal(value) * 100
    if not amount.is_finite() or amount != amount.to_integral_value() or not 0 < amount <= 10**12:
        raise ValueError("Invalid payment amount")
    return int(amount)


class Evidence(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True, hide_input_in_errors=True)


class PlategaSubscription(Evidence):
    interval_months: int = Field(default=1, ge=1, strict=True)
    id: UUID
    status: Literal["PendingAgreement", "Active", "PastDue", "Cancelled", "Failed"]
    amount_minor: int = Field(gt=0, le=10**12)
    currency: Literal["RUB"]
    next_charge_at: AwareDatetime | None
    last_charge_at: AwareDatetime | None
    description: str = Field(repr=False)
    created_at: AwareDatetime
    successful_charges: int = Field(ge=0)


class PlategaPayment(Evidence):
    id: UUID
    status: Literal[
        "PENDING", "CONFIRMED", "CANCELED", "CHARGEBACKED", "PARTIALLY_REFUNDED", "DISPUTED"
    ]
    amount_minor: int = Field(gt=0, le=10**12)
    currency: Literal["RUB"]
    description: str | None = Field(default=None, repr=False)
    payload: str | None = Field(default=None, repr=False)
    payment_method: str | int | None = None


class CreatedSubscription(Evidence):
    id: UUID
    redirect: str | None = Field(default=None, repr=False)


class CreatedPayment(Evidence):
    id: UUID
    redirect: str | None = Field(default=None, repr=False)


class PlategaPort(Protocol):
    async def create_payment(
        self,
        operation_id: UUID,
        account_id: UUID,
        amount_minor: int,
        email: str,
        *,
        website_origin: str | None = None,
    ) -> CreatedPayment: ...
    async def create(
        self, operation_id: UUID, amount_minor: int, email: str, *, interval_months: int = 1
    ) -> CreatedSubscription: ...
    async def subscription(self, subscription_id: UUID) -> PlategaSubscription: ...
    async def payment(self, payment_id: UUID) -> PlategaPayment: ...
    async def cancel(self, subscription_id: UUID) -> None: ...
    async def recover(self, operation_id: UUID, since: datetime) -> list[PlategaSubscription]: ...
    async def recover_payments(
        self, operation_id: UUID, since: datetime
    ) -> list[PlategaPayment]: ...


def description_for(operation_id: UUID) -> str:
    return "PrettyLisaVPN Premium / " + str(operation_id)


class PlategaAPI:
    def __init__(
        self,
        merchant_id: UUID,
        secret: SecretStr,
        *,
        website_origin: str = "https://prettylisavpn.com",
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        if merchant_id.int == 0 or len(secret.get_secret_value()) < 16:
            raise ValueError("Platega merchant credentials are not configured")
        if website_origin not in ("https://prettylisavpn.com", "https://test.prettylisavpn.com"):
            raise ValueError("Platega return origin is not allowed")
        self.website_origin = website_origin
        self.merchant_id, self._secret, self._transport = merchant_id, secret, transport

    async def _call(
        self,
        method: str,
        path: str,
        *,
        body: dict[str, object] | None = None,
        params: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        request_id = str(uuid4())
        await capture(
            direction="outgoing",
            phase="request",
            request_id=request_id,
            method=method,
            api_origin=PLATEGA_API_ORIGIN,
            path=path,
            headers={"X-MerchantId": "[redacted]", "X-Secret": "[redacted]"},
            body=redact(body),
            params=redact(params),
        )
        try:
            # Fixed host, verified TLS, no redirects and no automatic retries, including POST.
            async with httpx.AsyncClient(
                transport=self._transport, timeout=8, follow_redirects=False
            ) as client:
                headers = {
                    "X-MerchantId": str(self.merchant_id),
                    "X-Secret": self._secret.get_secret_value(),
                }
                async with client.stream(
                    method,
                    PLATEGA_API_ORIGIN + path,
                    headers=headers,
                    json=body,
                    params=params,
                ) as response:
                    content = bytearray()
                    async for chunk in response.aiter_bytes():
                        content.extend(chunk)
                        if len(content) > 512_000:
                            await capture(
                                direction="outgoing",
                                phase="response",
                                request_id=request_id,
                                http_status=response.status_code,
                                body="[body exceeds limit]",
                            )
                            raise PlategaUnavailable
                    await capture(
                        direction="outgoing",
                        phase="response",
                        request_id=request_id,
                        http_status=response.status_code,
                        body=body_view(bytes(content)),
                    )
                    if response.status_code != 200:
                        log_http_failure(response.status_code, bytes(content))
                        if (
                            method == "POST"
                            and path == "/transaction/process"
                            and create_was_rejected(response.status_code, bytes(content))
                        ):
                            raise PlategaCreateRejected
                        raise PlategaUnavailable
            value = json.loads(content, parse_float=Decimal)
            if path == "/transaction/export/json" and isinstance(value, list):
                return {"items": value}
            if not isinstance(value, dict):
                raise PlategaUnavailable
            return value
        except httpx.HTTPError:
            await capture(
                direction="outgoing",
                phase="transport_error",
                request_id=request_id,
                http_status=None,
                body=None,
            )
            logger.warning("platega_transport_unavailable")
            raise PlategaUnavailable from None
        except (ValueError, InvalidOperation):
            raise PlategaUnavailable from None

    async def create(
        self, operation_id: UUID, amount_minor: int, email: str, *, interval_months: int = 1
    ) -> CreatedSubscription:
        # The subscription schema specifies integer RUB. Never round the DB quote.
        if not 0 < amount_minor <= 10**12 or amount_minor % 100:
            raise ValueError("Platega subscription requires whole RUB")
        value = await self._call(
            "POST",
            "/transaction/process",
            body={
                "paymentMethod": 6,
                "paymentDetails": {
                    "amount": amount_minor // 100,
                    "currency": "RUB",
                    "interval": 3,
                    "intervalCount": interval_months,
                },
                "description": description_for(operation_id),
                "metadata": {"user_email": email},
                # Hosted-form navigation only; callbacks/API verification own settlement.
                "return": f"{self.website_origin}/account/success/?operation={operation_id}",
                "failedUrl": f"{self.website_origin}/account/failure/?operation={operation_id}",
            },
        )
        try:
            identity = UUID(value["transactionId"])
            if (
                UUID(value["merchantId"]) != self.merchant_id
                or value["paymentMethod"] != "Subscription"
                or str(value["status"]).upper() != "PENDING"
            ):
                raise ValueError
            return CreatedSubscription(id=identity, redirect=self._checkout(value))
        except (ValueError, KeyError, TypeError):
            raise PlategaUnavailable from None

    @staticmethod
    def _subscription(value: dict[str, Any], identity: UUID) -> PlategaSubscription:
        try:
            if (
                UUID(value["id"]) != identity
                or value["intervalUnit"] != "Month"
                or type(value["intervalCount"]) is not int
                or value["intervalCount"] < 1
            ):
                raise ValueError
            return PlategaSubscription(
                interval_months=value["intervalCount"],
                id=identity,
                status=value["status"],
                amount_minor=minor_units(value["amount"]),
                currency=value["currencyCode"],
                next_charge_at=value.get("nextChargeAt"),
                last_charge_at=value.get("lastChargeAt"),
                description=value["description"],
                created_at=value["createdAt"],
                successful_charges=value["chargeMetrics"]["chargesSuccess"],
            )
        except (ValueError, KeyError, TypeError):
            raise PlategaUnavailable from None

    async def subscription(self, subscription_id: UUID) -> PlategaSubscription:
        return self._subscription(
            await self._call("GET", "/subscription/" + str(subscription_id)), subscription_id
        )

    async def payment(self, payment_id: UUID) -> PlategaPayment:
        value = await self._call("GET", "/transaction/" + str(payment_id))
        try:
            # The documented GET spells the merchant field `mechantId`.
            merchant = value.get("mechantId", value.get("merchantId"))
            if UUID(value["id"]) != payment_id or UUID(merchant) != self.merchant_id:
                raise ValueError
            if "merchantId" in value and UUID(value["merchantId"]) != self.merchant_id:
                raise ValueError
            details = value["paymentDetails"]
            return PlategaPayment(
                id=payment_id,
                status=value["status"],
                amount_minor=minor_units(details["amount"]),
                currency=details["currency"],
                description=value.get("description"),
                payload=value.get("payload"),
                payment_method=value.get("paymentMethod"),
            )
        except (ValueError, KeyError, TypeError):
            raise PlategaUnavailable from None

    async def create_payment(
        self,
        operation_id: UUID,
        account_id: UUID,
        amount_minor: int,
        email: str,
        *,
        website_origin: str | None = None,
    ) -> CreatedPayment:
        origin = website_origin or self.website_origin
        if origin not in ("https://prettylisavpn.com", "https://test.prettylisavpn.com"):
            raise ValueError("Platega return origin is not allowed")
        if not 0 < amount_minor <= 10**12 or amount_minor % 100:
            raise ValueError("Platega payment requires whole RUB")
        value = await self._call(
            "POST",
            "/transaction/process",
            body={
                "paymentMethod": 2,
                "paymentDetails": {"amount": amount_minor // 100, "currency": "RUB"},
                "description": description_for(operation_id),
                "payload": str(operation_id),
                "metadata": {"user_email": email, "userId": str(account_id)},
                "return": f"{origin}/account/success/?operation={operation_id}",
                "failedUrl": f"{origin}/account/failure/?operation={operation_id}",
            },
        )
        try:
            if (
                UUID(value["merchantId"]) != self.merchant_id
                or value["paymentMethod"] != "SBPQR"
                or value["status"] != "PENDING"
            ):
                raise ValueError
            identity = UUID(value["transactionId"])
        except (ValueError, KeyError, TypeError):
            raise PlategaUnavailable from None
        return CreatedPayment(id=identity, redirect=self._checkout(value))

    @staticmethod
    def _checkout(value: dict[str, Any]) -> str | None:
        # The documented POST redirect is opaque. GET success URLs are not checkout
        # URLs. Keep the payment identity even when checkout is missing or unsafe.
        raw = value.get("redirect")
        try:
            return safe_redirect(raw if isinstance(raw, str) else None, None)
        except ValueError:
            return None

    async def cancel(self, subscription_id: UUID) -> None:
        value = await self._call("POST", "/subscription/" + str(subscription_id) + "/cancel")
        try:
            if UUID(value["subscriptionId"]) != subscription_id or value["status"] != "cancelled":
                raise ValueError
        except (ValueError, KeyError, TypeError):
            raise PlategaUnavailable from None

    async def recover(self, operation_id: UUID, since: datetime) -> list[PlategaSubscription]:
        matches: list[PlategaSubscription] = []
        # Recovery searches the provider ledger; it NEVER submits another create.
        for page in range(1, 101):
            value = await self._call(
                "GET",
                "/subscription",
                params={"from": since.isoformat(), "page": str(page), "size": "100"},
            )
            try:
                items, total = value["items"], value["total"]
                if (
                    not isinstance(items, list)
                    or not isinstance(total, int)
                    or total < 0
                    or value["page"] != page
                    or value["size"] != 100
                ):
                    raise ValueError
                for item in items:
                    if item.get("description") == description_for(operation_id):
                        matches.append(await self.subscription(UUID(item["id"])))
                if page * 100 >= total:
                    return matches
                if not items:
                    raise ValueError
            except (ValueError, KeyError, TypeError, AttributeError):
                raise PlategaUnavailable from None
        raise PlategaUnavailable

    async def recover_payments(self, operation_id: UUID, since: datetime) -> list[PlategaPayment]:
        """Recover missed callbacks only when two provider reads bind the opaque order ID.

        The documented export returns JSON rows. File URLs and absent/inconsistent
        descriptions are not evidence and are never followed with credentials.
        """
        value = await self._call(
            "POST",
            "/transaction/export/json",
            body={
                "from": since.isoformat(),
                "to": datetime.now(UTC).isoformat(),
                "timeZoneId": "UTC",
            },
        )
        try:
            items = value["items"]
            if not isinstance(items, list) or len(items) > 5000:
                raise ValueError
            result = []
            for item in items:
                if item.get("description") != description_for(operation_id):
                    continue
                receipt = await self.payment(UUID(item["recordId"]))
                if (
                    receipt.description != description_for(operation_id)
                    or receipt.amount_minor != minor_units(item["amount"])
                    or item["currencyCode"] != receipt.currency
                ):
                    raise ValueError
                result.append(receipt)
            return result
        except (ValueError, KeyError, TypeError, AttributeError):
            raise PlategaUnavailable from None
