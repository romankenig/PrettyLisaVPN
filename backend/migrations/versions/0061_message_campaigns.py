"""Persistent operator drafts and isolated test publications."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0061_message_campaigns"
down_revision = "0060_device_version_history"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index(
        "ix_message_receipts_message_revision",
        "account_message_receipts",
        ["message_id", "revision"],
    )
    op.create_table(
        "message_campaigns",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("payload", postgresql.JSONB(), nullable=False),
        sa.Column("published", sa.Boolean(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_table(
        "message_campaign_tests",
        sa.Column(
            "message_id",
            sa.Uuid(),
            sa.ForeignKey("account_messages.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "campaign_id",
            sa.Uuid(),
            sa.ForeignKey("message_campaigns.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("draft_version", sa.Integer(), nullable=False),
        sa.Column(
            "user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index(
        "ix_message_campaign_tests_campaign_id", "message_campaign_tests", ["campaign_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_message_receipts_message_revision", table_name="account_message_receipts")
    op.drop_table("message_campaign_tests")
    op.drop_table("message_campaigns")
