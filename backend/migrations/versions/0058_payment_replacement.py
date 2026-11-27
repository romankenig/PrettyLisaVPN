"""Keep replaced unpaid receipts reconcilable while admitting explicit retries."""

import sqlalchemy as sa
from alembic import op

revision = "0058_payment_replacement"
down_revision = "0057_platega_redirect_source"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for name in ("superseded_at", "applied_subscription_updated_at"):
        op.add_column("billing_operations", sa.Column(name, sa.DateTime(timezone=True)))
    op.drop_index("uq_billing_operations_user_pending", table_name="billing_operations")
    op.create_index(
        "uq_billing_operations_user_pending",
        "billing_operations",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("status = 'PENDING' AND superseded_at IS NULL"),
    )


def downgrade() -> None:
    if (
        op.get_bind()
        .execute(
            sa.text(
                "SELECT EXISTS (SELECT 1 FROM billing_operations WHERE superseded_at IS NOT NULL)"
            )
        )
        .scalar()
    ):
        raise RuntimeError("Replaced payments require a compatible forward rollback")
    op.drop_index("uq_billing_operations_user_pending", table_name="billing_operations")
    op.create_index(
        "uq_billing_operations_user_pending",
        "billing_operations",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("status = 'PENDING'"),
    )
    for name in ("applied_subscription_updated_at", "superseded_at"):
        op.drop_column("billing_operations", name)
