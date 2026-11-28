"""Durable per-device version intervals from new authenticated observations."""

import sqlalchemy as sa
from alembic import op

revision = "0060_device_version_history"
down_revision = "0059_renewal_stages"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "device_app_version_history",
        sa.Column(
            "device_id",
            sa.Uuid(),
            sa.ForeignKey("devices.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("valid_from_dt", sa.DateTime(timezone=True), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("platform", sa.String(32), nullable=False),
        sa.Column("app_version", sa.String(100), nullable=False),
        sa.Column("valid_to_dt", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_observed_dt", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "valid_to_dt IS NULL OR valid_to_dt > valid_from_dt",
            name="ck_device_app_version_period",
        ),
        sa.CheckConstraint(
            "last_observed_dt >= valid_from_dt AND "
            "(valid_to_dt IS NULL OR last_observed_dt < valid_to_dt)",
            name="ck_device_app_version_observation",
        ),
    )
    op.create_index(
        "uq_device_app_version_current",
        "device_app_version_history",
        ["device_id"],
        unique=True,
        postgresql_where=sa.text("valid_to_dt IS NULL"),
    )
    op.create_index(
        "ix_device_app_version_user",
        "device_app_version_history",
        ["user_id", "platform", "app_version"],
    )
    # Daily snapshots have already overwritten intra-day changes: no invented backfill.


def downgrade() -> None:
    if (
        op.get_bind()
        .execute(sa.text("SELECT EXISTS (SELECT 1 FROM device_app_version_history)"))
        .scalar()
    ):
        raise RuntimeError("Recorded device versions require a compatible forward rollback")
    op.drop_table("device_app_version_history")
