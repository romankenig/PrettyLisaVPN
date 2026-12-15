"""Per-installation routing preferences. NULL means no compatible client yet."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0065_device_preferences"
down_revision = "0064_source_country"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("devices", sa.Column("preferences", JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("devices", "preferences")
