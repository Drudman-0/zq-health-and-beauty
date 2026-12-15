
"""link inventory movements to orders

Revision ID: f1dd91250d9e
Revises: 7d1710eb2074
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f1dd91250d9e"
down_revision: Union[str, Sequence[str], None] = "7d1710eb2074"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "inventory_movements",
        sa.Column("order_id", sa.Integer(), nullable=True),
    )

    op.create_index(
        "ix_inventory_movements_order_id",
        "inventory_movements",
        ["order_id"],
        unique=False,
    )

    op.create_foreign_key(
        "fk_inventory_movements_order_id_orders",
        "inventory_movements",
        "orders",
        ["order_id"],
        ["id"],
        ondelete="RESTRICT",
    )


def downgrade() -> None:
    op.drop_constraint(
        "fk_inventory_movements_order_id_orders",
        "inventory_movements",
        type_="foreignkey",
    )

    op.drop_index(
        "ix_inventory_movements_order_id",
        table_name="inventory_movements",
    )

    op.drop_column(
        "inventory_movements",
        "order_id",
    )
