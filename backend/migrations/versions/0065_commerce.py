"""Empty by default. Each environment owns its own campaign schedule."""

from alembic import op

revision = "0065_commerce"
down_revision = "0064_source_country"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""CREATE TABLE commerce_campaigns (
        id uuid PRIMARY KEY, environment text NOT NULL, document jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz,
        stopped_at timestamptz)""")
    op.execute("""CREATE TABLE commerce_exposures (
        campaign_id uuid REFERENCES commerce_campaigns(id),
        user_id uuid REFERENCES users(id) ON DELETE CASCADE,
        variant integer NOT NULL, seen_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (campaign_id,user_id))""")
    op.execute("""CREATE INDEX ix_commerce_operation ON billing_operations
        ((quote->'commerce'->>'campaign')) WHERE quote ? 'commerce'""")


def downgrade() -> None:
    op.drop_index("ix_commerce_operation", table_name="billing_operations")
    op.drop_table("commerce_exposures")
    op.drop_table("commerce_campaigns")
