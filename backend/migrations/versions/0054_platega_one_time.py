"""Durable one-time SBP payments and monthly renewal email outbox."""

import sqlalchemy as sa
from alembic import op

revision = "0054_platega_one_time"
down_revision = "0053_analytics_plans"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "billing_platega_payments",
        sa.Column(
            "operation_id",
            sa.Uuid(),
            sa.ForeignKey("billing_operations.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("provider_id", sa.Uuid(), unique=True),
        sa.Column("create_started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("redirect_url", sa.String(2048)),
        sa.Column("state", sa.String(32)),
        sa.Column("checked_at", sa.DateTime(timezone=True)),
        sa.Column("review_required", sa.Boolean(), nullable=False),
    )
    op.create_table(
        "billing_renewal_notices",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("contract_id", sa.Uuid(), sa.ForeignKey("billing_contracts.id"), nullable=False),
        sa.Column("paid_until", sa.DateTime(timezone=True), nullable=False),
        sa.Column("token", sa.String(43), unique=True, nullable=False),
        sa.Column("language", sa.String(35), nullable=False),
        sa.Column("initial_country", sa.String(2)),
        sa.Column("website_origin", sa.String(200), nullable=False),
        sa.Column("operation_id", sa.Uuid(), sa.ForeignKey("billing_operations.id")),
        sa.Column("sent_at", sa.DateTime(timezone=True)),
        sa.Column("next_attempt_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("lease_until", sa.DateTime(timezone=True)),
        sa.Column("claim_token", sa.Uuid()),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.UniqueConstraint("contract_id", "paid_until", name="uq_billing_renewal_period"),
        sa.CheckConstraint("attempts >= 0", name="ck_billing_renewal_attempts"),
    )
    op.create_index("ix_billing_renewal_due", "billing_renewal_notices", ["next_attempt_at"])


def downgrade() -> None:
    op.drop_table("billing_renewal_notices")
    op.drop_table("billing_platega_payments")
