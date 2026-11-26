"""Remember explicitly confirmed Android installation replacements."""

import sqlalchemy as sa
from alembic import op

revision = "0056_device_replacements"
down_revision = "0055_demo_identity_aliases"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "device_replacements",
        sa.Column("source_device_id", sa.Uuid(), primary_key=True),
        sa.Column("target_device_id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(["source_device_id"], ["devices.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["target_device_id"], ["devices.id"], ondelete="CASCADE"),
        sa.CheckConstraint(
            "source_device_id <> target_device_id", name="ck_device_replacement_distinct"
        ),
    )


def downgrade() -> None:
    if op.get_bind().execute(sa.text("SELECT EXISTS (SELECT 1 FROM device_replacements)")).scalar():
        raise RuntimeError("Device replacements require a compatible forward rollback")
    op.drop_table("device_replacements")
