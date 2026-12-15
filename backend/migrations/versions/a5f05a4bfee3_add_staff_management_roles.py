
"""add staff management roles

Revision ID: a5f05a4bfee3
Revises: f1dd91250d9e
Create Date: 2026-12-03 07:47:03.944436
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a5f05a4bfee3"
down_revision: Union[str, Sequence[str], None] = "f1dd91250d9e"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


ALLOWED_ROLES = (
    "'customer', "
    "'distributor', "
    "'employee', "
    "'admin', "
    "'manager', "
    "'inventory_staff', "
    "'sales_staff'"
)


def upgrade() -> None:
    """Allow additional staff roles."""

    op.drop_constraint(
        "ck_users_role",
        "users",
        type_="check",
    )

    op.create_check_constraint(
        "ck_users_role",
        "users",
        f"role IN ({ALLOWED_ROLES})",
    )


def downgrade() -> None:
    """Restore the original role constraint safely."""

    connection = op.get_bind()

    result = connection.execute(
        sa.text(
            """
            SELECT COUNT(*)
            FROM users
            WHERE role IN (
                'manager',
                'inventory_staff',
                'sales_staff'
            )
            """
        )
    )

    if result.scalar_one() > 0:
        raise RuntimeError(
            "Cannot downgrade while users have new staff roles. "
            "Reassign those accounts before downgrading."
        )

    op.drop_constraint(
        "ck_users_role",
        "users",
        type_="check",
    )

    op.create_check_constraint(
        "ck_users_role",
        "users",
        """
        role IN (
            'customer',
            'distributor',
            'employee',
            'admin'
        )
        """,
    )
