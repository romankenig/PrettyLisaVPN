"""Three durable reminders per paid period; legacy notices are the 24-hour stage."""

import sqlalchemy as sa
from alembic import op

revision = "0059_renewal_stages"
down_revision = "0058_payment_replacement"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "billing_renewal_notices",
        sa.Column("stage", sa.String(16), nullable=False, server_default="DAY"),
    )
    op.drop_constraint("uq_billing_renewal_period", "billing_renewal_notices", type_="unique")
    op.create_unique_constraint(
        "uq_billing_renewal_period",
        "billing_renewal_notices",
        ["contract_id", "paid_until", "stage"],
    )
    op.create_check_constraint(
        "ck_billing_renewal_stage",
        "billing_renewal_notices",
        "stage IN ('DAY','SIX_HOURS','EXPIRED')",
    )


def downgrade() -> None:
    if (
        op.get_bind()
        .execute(
            sa.text("SELECT EXISTS (SELECT 1 FROM billing_renewal_notices WHERE stage <> 'DAY')")
        )
        .scalar()
    ):
        raise RuntimeError("Scheduled reminders require a compatible forward rollback")
    op.drop_constraint("ck_billing_renewal_stage", "billing_renewal_notices", type_="check")
    op.drop_constraint("uq_billing_renewal_period", "billing_renewal_notices", type_="unique")
    op.create_unique_constraint(
        "uq_billing_renewal_period", "billing_renewal_notices", ["contract_id", "paid_until"]
    )
    op.drop_column("billing_renewal_notices", "stage")
