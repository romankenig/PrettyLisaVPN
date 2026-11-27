"""Retain only checkout URLs actually returned by payment creation."""

import sqlalchemy as sa
from alembic import op

revision = "0057_platega_redirect_source"
down_revision = "0056_device_replacements"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("billing_platega_payments", "billing_platega_agreements"):
        op.add_column(table, sa.Column("create_redirect_url", sa.String(2048), nullable=True))
    # Old checkout provenance cannot be reconstructed. Preserve operation IDs,
    # request fences and paid access; callbacks/GET can still settle these rows.
    op.execute(
        "UPDATE billing_operations SET redirect_url = NULL "
        "WHERE provider_name IN ('platega', 'platega_one_time') AND status = 'PENDING'"
    )


def downgrade() -> None:
    for table in ("billing_platega_payments", "billing_platega_agreements"):
        if op.get_bind().execute(sa.text(f"SELECT EXISTS (SELECT 1 FROM {table})")).scalar():
            raise RuntimeError("Checkout provenance requires a compatible forward rollback")
    for table in ("billing_platega_payments", "billing_platega_agreements"):
        op.drop_column(table, "create_redirect_url")
