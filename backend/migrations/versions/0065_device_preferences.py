"""Per-installation routing preferences. Only compatible clients create a row."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0065_device_preferences"
down_revision = "0064_source_country"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "device_preferences",
        sa.Column(
            "device_id",
            sa.Uuid(),
            sa.ForeignKey("devices.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("snapshot", JSONB(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("device_preferences")
