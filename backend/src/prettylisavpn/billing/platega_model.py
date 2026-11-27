"""Durable Platega request fence and minimal authenticated payment evidence."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from prettylisavpn.database import Base


class PlategaAgreementRecord(Base):
    __tablename__ = "billing_platega_agreements"
    operation_id: Mapped[UUID] = mapped_column(
        ForeignKey("billing_operations.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    provider_id: Mapped[UUID | None] = mapped_column(unique=True)
    create_redirect_url: Mapped[str | None] = mapped_column(String(2048))
    create_started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    first_payment_id: Mapped[UUID | None] = mapped_column(unique=True)
    state: Mapped[str | None] = mapped_column(String(32))
    next_charge_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PlategaPaymentRecord(Base):
    __tablename__ = "billing_platega_payments"
    operation_id: Mapped[UUID] = mapped_column(
        ForeignKey("billing_operations.id", ondelete="CASCADE"), primary_key=True
    )
    provider_id: Mapped[UUID | None] = mapped_column(unique=True)
    create_started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    redirect_url: Mapped[str | None] = mapped_column(String(2048))
    # Only the authenticated POST response may populate this field. Legacy URLs
    # may have been reconstructed from GET payformSuccessUrl and cannot be reused.
    create_redirect_url: Mapped[str | None] = mapped_column(String(2048))
    state: Mapped[str | None] = mapped_column(String(32))
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_required: Mapped[bool] = mapped_column(nullable=False, default=False)


class PlategaChargeRecord(Base):
    __tablename__ = "billing_platega_charges"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    agreement_id: Mapped[UUID] = mapped_column(
        ForeignKey("billing_platega_agreements.operation_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    applied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_required: Mapped[bool] = mapped_column(nullable=False, default=False)
    __table_args__ = (
        CheckConstraint(
            "amount_minor > 0 AND amount_minor <= 1000000000000", name="ck_platega_charge_amount"
        ),
        CheckConstraint("currency = 'RUB'", name="ck_platega_charge_currency"),
        CheckConstraint(
            "status IN ('PENDING','CONFIRMED','CANCELED','CHARGEBACKED',"
            "'PARTIALLY_REFUNDED','DISPUTED')",
            name="ck_platega_charge_status",
        ),
    )


class BillingRenewalNoticeRecord(Base):
    """Payment-only bearer link; it cannot authenticate or read an account."""

    __tablename__ = "billing_renewal_notices"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    contract_id: Mapped[UUID] = mapped_column(ForeignKey("billing_contracts.id"), nullable=False)
    paid_until: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    stage: Mapped[str] = mapped_column(
        String(16), nullable=False, default="DAY", server_default="DAY"
    )
    token: Mapped[str] = mapped_column(String(43), unique=True, nullable=False)
    language: Mapped[str] = mapped_column(String(35), nullable=False)
    initial_country: Mapped[str | None] = mapped_column(String(2))
    website_origin: Mapped[str] = mapped_column(String(200), nullable=False)
    operation_id: Mapped[UUID | None] = mapped_column(ForeignKey("billing_operations.id"))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_attempt_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    claim_token: Mapped[UUID | None] = mapped_column()
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    __table_args__ = (
        Index("ix_billing_renewal_due", "next_attempt_at"),
        UniqueConstraint("contract_id", "paid_until", "stage", name="uq_billing_renewal_period"),
        CheckConstraint("stage IN ('DAY','SIX_HOURS','EXPIRED')", name="ck_billing_renewal_stage"),
        CheckConstraint("attempts >= 0", name="ck_billing_renewal_attempts"),
    )
