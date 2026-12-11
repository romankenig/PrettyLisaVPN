"""Persist launch audience; existing campaigns intentionally remain unknown."""

import sqlalchemy as sa
from alembic import op

revision = "0063_campaign_audience"
down_revision = "0062_message_target_actions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("message_campaigns", sa.Column("audience_count", sa.Integer(), nullable=True))
    op.add_column(
        "message_campaigns",
        sa.Column("audience_captured_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "message_campaigns", sa.Column("audience_due_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.create_check_constraint(
        "ck_campaign_audience",
        "message_campaigns",
        "(audience_count IS NULL AND audience_captured_at IS NULL) OR "
        "(audience_count IS NOT NULL AND audience_count >= 0 "
        "AND audience_captured_at IS NOT NULL)",
    )
    op.create_index(
        "ix_campaign_audience_due",
        "message_campaigns",
        ["audience_due_at"],
        postgresql_where=sa.text("audience_due_at IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_campaign_audience_due", table_name="message_campaigns")
    op.drop_constraint("ck_campaign_audience", "message_campaigns")
    for name in ("audience_due_at", "audience_captured_at", "audience_count"):
        op.drop_column("message_campaigns", name)
