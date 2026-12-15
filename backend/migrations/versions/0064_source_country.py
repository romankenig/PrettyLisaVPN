"""Source countries. NULL predates collection, ZZ means unresolved."""

import sqlalchemy as sa
from alembic import op

revision = "0064_source_country"
down_revision = "0063_campaign_audience"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("registration_country", sa.String(2), nullable=True))
    op.add_column(
        "client_wireguard_leases", sa.Column("source_country", sa.String(2), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("client_wireguard_leases", "source_country")
    op.drop_column("users", "registration_country")
