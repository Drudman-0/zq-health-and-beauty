
"""link inventory movements to purchase receipts

Revision ID: fd8f65c42451
Revises: 270db57f33df
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "fd8f65c42451"
down_revision: Union[str, Sequence[str], None] = "270db57f33df"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "inventory_movements",
        sa.Column("purchase_order_id", sa.Integer(), nullable=True),
    )

    op.add_column(
        "inventory_movements",
        sa.Column("goods_receipt_id", sa.Integer(), nullable=True),
    )

    op.create_index(
        "ix_inventory_movements_purchase_order_id",
        "inventory_movements",
        ["purchase_order_id"],
        unique=False,
    )

    op.create_index(
        "ix_inventory_movements_goods_receipt_id",
        "inventory_movements",
        ["goods_receipt_id"],
        unique=False,
    )

    op.create_foreign_key(
        "fk_inventory_movements_purchase_order_id_purchase_orders",
        "inventory_movements",
        "purchase_orders",
        ["purchase_order_id"],
        ["id"],
        ondelete="RESTRICT",
    )

    op.create_foreign_key(
        "fk_inventory_movements_goods_receipt_id_goods_receipts",
        "inventory_movements",
        "goods_receipts",
        ["goods_receipt_id"],
        ["id"],
        ondelete="RESTRICT",
    )


def downgrade() -> None:
    op.drop_constraint(
        "fk_inventory_movements_goods_receipt_id_goods_receipts",
        "inventory_movements",
        type_="foreignkey",
    )

    op.drop_constraint(
        "fk_inventory_movements_purchase_order_id_purchase_orders",
        "inventory_movements",
        type_="foreignkey",
    )

    op.drop_index(
        "ix_inventory_movements_goods_receipt_id",
        table_name="inventory_movements",
    )

    op.drop_index(
        "ix_inventory_movements_purchase_order_id",
        table_name="inventory_movements",
    )

    op.drop_column("inventory_movements", "goods_receipt_id")
    op.drop_column("inventory_movements", "purchase_order_id")
