
"""add payment verification audit fields

Revision ID: 6abce3691743
Revises: c7d54f0d8bc1
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "6abce3691743"
down_revision: Union[str, Sequence[str], None] = "c7d54f0d8bc1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

def upgrade() -> None:
    op.add_column(
        "payments",
        sa.Column("verified_by_user_id", sa.Integer(), nullable=True),
    )
    op.add_column(
        "payments",
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_index(
        op.f("ix_payments_verified_by_user_id"),
        "payments",
        ["verified_by_user_id"],
        unique=False,
    )

    op.create_foreign_key(
        "fk_payments_verified_by_user_id_users",
        "payments",
        "users",
        ["verified_by_user_id"],
        ["id"],
        ondelete="RESTRICT",
    )

    # Allow orders to have multiple successful payments.
    op.drop_constraint(
        "ck_order_payment_status",
        "orders",
        type_="check",
    )

    op.create_check_constraint(
        "ck_order_payment_status",
        "orders",
        "payment_status IN ('unpaid', 'pending', 'partially_paid', "
        "'paid', 'failed', 'partially_refunded', 'refunded')",
    )

def downgrade() -> None:
    # Restore the original order payment statuses.
    op.drop_constraint(
        "ck_order_payment_status",
        "orders",
        type_="check",
    )

    op.create_check_constraint(
        "ck_order_payment_status",
        "orders",
        "payment_status IN ('unpaid', 'pending', 'paid', "
        "'failed', 'partially_refunded', 'refunded')",
    )

    op.drop_constraint(
        "fk_payments_verified_by_user_id_users",
        "payments",
        type_="foreignkey",
    )

    op.drop_index(
        op.f("ix_payments_verified_by_user_id"),
        table_name="payments",
    )

    op.drop_column("payments", "verified_at")
    op.drop_column("payments", "verified_by_user_id")