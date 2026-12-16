"""Billing commands and money-safe, provider-independent operation policies."""

import calendar
import hashlib
import json
from datetime import datetime
from typing import Literal, Self
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import AwareDatetime, Field, StrictBool, StrictInt, model_validator

from prettylisavpn.billing.checkout_context import CheckoutContext
from prettylisavpn.billing.commerce import Selection
from prettylisavpn.billing.domain import Currency as Currency
from prettylisavpn.billing.domain import PaymentRoute as PaymentRoute
from prettylisavpn.billing.domain import StrictModel

Action = Literal["SUBSCRIBE", "RENEW", "CHANGE_METHOD", "CANCEL"]
OperationStatus = Literal["PENDING", "SUCCEEDED", "FAILED", "CANCELED"]


class BillingCommand(StrictModel):
    selection: Selection | None = None
    checkout_context: CheckoutContext | None = None
    renewal_notice_id: UUID | None = None
    replace_operation_id: UUID | None = None
    action: Action
    payment_route: PaymentRoute | None
    request_id: UUID
    expected_revision: str = Field(min_length=1, max_length=128)
    offer_id: UUID | None
    currency: Currency

    @model_validator(mode="after")
    def valid_shape(self) -> Self:
        purchase = self.action in ("SUBSCRIBE", "RENEW")
        if self.selection and (not purchase or self.renewal_notice_id):
            raise ValueError("Invalid selection")
        if purchase != (self.offer_id is not None) or purchase != (self.payment_route is not None):
            raise ValueError("Invalid action fields")
        if self.replace_operation_id is not None and not purchase:
            raise ValueError("Only an explicit purchase can replace an unpaid operation")
        return self

    def fingerprint(self) -> str:
        return hashlib.sha256(
            json.dumps(
                self.model_dump(
                    mode="json",
                    exclude={
                        **(
                            {"selection": {"package", "source", "recurring_months"}}
                            if self.selection
                            and self.selection.package is None
                            and not self.selection.source
                            else {}
                        ),
                        **{
                            key: True
                            for key in (
                                "selection",
                                "checkout_context",
                                "renewal_notice_id",
                                "replace_operation_id",
                            )
                            if getattr(self, key) is None
                        },
                    },
                ),
                sort_keys=True,
                separators=(",", ":"),
            ).encode()
        ).hexdigest()


class BillingOperation(StrictModel):
    id: UUID
    status: OperationStatus
    redirect_url: str | None = None


class ProviderMandate(StrictModel):
    reference: str = Field(min_length=1, max_length=200, repr=False)
    label: str = Field(min_length=1, max_length=100)
    kind: Literal["CARD", "SBP", "UNKNOWN"] = "UNKNOWN"
    card_brand: Literal["visa", "mastercard", "mir", "unknown"] | None = None
    card_last4: str | None = Field(default=None, pattern=r"^[0-9]{4}$")
    next_charge_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def safe_summary(self) -> Self:
        if any(ord(c) < 32 or ord(c) == 127 for c in self.reference + self.label):
            raise ValueError("Invalid mandate summary")
        if sum(character.isdecimal() for character in self.label) > 4:
            raise ValueError("Only a masked payment summary may be retained")
        if self.kind == "CARD":
            if self.card_brand is None or self.card_last4 is None:
                raise ValueError("Incomplete card summary")
        elif self.card_brand is not None or self.card_last4 is not None:
            raise ValueError("Non-card mandate cannot claim card details")
        return self


class ProviderRequest(StrictModel):
    checkout_origin: (
        Literal["https://prettylisavpn.com", "https://test.prettylisavpn.com"] | None
    ) = None
    recurring_supported: StrictBool | None = None
    operation_id: UUID
    account_id: UUID
    action: Action
    payment_route: PaymentRoute | None
    amount_minor: StrictInt | None
    currency: Currency
    previous_mandate_reference: str | None = Field(default=None, repr=False)


class ProviderResult(StrictModel):
    operation_id: UUID
    status: OperationStatus
    amount_minor: StrictInt | None = Field(default=None, ge=0, le=1_000_000_000_000)
    currency: Currency | None = None
    mandate: ProviderMandate | None = Field(default=None, repr=False)
    previous_mandate_revoked: bool = False
    recurring_stopped: bool = False
    renewal_canceled: bool = False
    redirect_url: str | None = Field(default=None, max_length=2048, repr=False)


def safe_redirect(value: str | None, allowed_hosts: frozenset[str] | None) -> str | None:
    """Validate without rewriting. None trusts the authenticated provider's host."""
    if value is None:
        return None
    if len(value) > 2048 or "\\" in value or any(ord(c) <= 32 or ord(c) == 127 for c in value):
        raise ValueError("Unsafe redirect")
    parsed = urlsplit(value)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or (allowed_hosts is not None and parsed.hostname not in allowed_hosts)
        or parsed.port not in (None, 443)
        or parsed.username is not None
        or parsed.password is not None
        or parsed.fragment
    ):
        raise ValueError("Unsafe redirect")
    return value


def next_month(value: datetime, months: int = 1) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Timezone-aware time required")
    years, offset = divmod(value.month - 1 + months, 12)
    year, month = value.year + years, offset + 1
    return value.replace(
        year=year, month=month, day=min(value.day, calendar.monthrange(year, month)[1])
    )
