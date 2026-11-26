"""Preserve DEMO quota across the Android private-signing transition."""

import sqlalchemy as sa
from alembic import op

revision = "0055_demo_identity_aliases"
down_revision = "0054_platega_one_time"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "demo_identity_aliases",
        sa.Column("identity_digest", sa.LargeBinary(32), primary_key=True),
        sa.Column("canonical_digest", sa.LargeBinary(32), nullable=False, unique=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["canonical_digest"], ["demo_devices.identity_digest"], ondelete="CASCADE"
        ),
    )


def downgrade() -> None:
    # Dropping a used alias would silently reset the reinstall-resistant budget.
    if (
        op.get_bind()
        .execute(sa.text("SELECT EXISTS (SELECT 1 FROM demo_identity_aliases)"))
        .scalar()
    ):
        raise RuntimeError("DEMO identity aliases require a compatible forward rollback")
    op.drop_table("demo_identity_aliases")
