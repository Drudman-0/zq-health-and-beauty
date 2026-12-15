
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utc_now():
    return datetime.now(timezone.utc)


class Supplier(Base):
    __tablename__ = "suppliers"

    __table_args__ = (
        Index("ix_suppliers_is_active", "is_active"),
        Index("ix_suppliers_name", "name"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    code: Mapped[str] = mapped_column(
        String(50),
        unique=True,
        nullable=False,
    )

    name: Mapped[str] = mapped_column(
        String(200),
        nullable=False,
    )

    contact_person: Mapped[str | None] = mapped_column(
        String(150),
        nullable=True,
    )

    email: Mapped[str | None] = mapped_column(
        String(254),
        nullable=True,
    )

    phone: Mapped[str | None] = mapped_column(
        String(30),
        nullable=True,
    )

    website: Mapped[str | None] = mapped_column(
        String(500),
        nullable=True,
    )

    address_line1: Mapped[str | None] = mapped_column(
        String(200),
        nullable=True,
    )

    address_line2: Mapped[str | None] = mapped_column(
        String(200),
        nullable=True,
    )

    city: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
    )

    province: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
    )

    postal_code: Mapped[str | None] = mapped_column(
        String(20),
        nullable=True,
    )

    country_code: Mapped[str] = mapped_column(
        String(2),
        default="ZA",
        nullable=False,
    )

    tax_number: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
    )

    notes: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
    )

    supplier_products: Mapped[list["SupplierProduct"]] = relationship(
        back_populates="supplier",
        cascade="all, delete-orphan",
    )


class SupplierProduct(Base):
    __tablename__ = "supplier_products"

    __table_args__ = (
        UniqueConstraint(
            "supplier_id",
            "product_id",
            name="uq_supplier_products_supplier_product",
        ),
        CheckConstraint(
            "unit_cost >= 0",
            name="ck_supplier_products_unit_cost_nonnegative",
        ),
        CheckConstraint(
            "minimum_order_quantity > 0",
            name="ck_supplier_products_minimum_quantity_positive",
        ),
        CheckConstraint(
            "lead_time_days IS NULL OR lead_time_days >= 0",
            name="ck_supplier_products_lead_time_nonnegative",
        ),
        Index("ix_supplier_products_supplier_id", "supplier_id"),
        Index("ix_supplier_products_product_id", "product_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    supplier_id: Mapped[int] = mapped_column(
        ForeignKey("suppliers.id", ondelete="CASCADE"),
        nullable=False,
    )

    product_id: Mapped[int] = mapped_column(
        ForeignKey("products.id", ondelete="RESTRICT"),
        nullable=False,
    )

    supplier_sku: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
    )

    unit_cost: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )

    currency_code: Mapped[str] = mapped_column(
        String(3),
        default="ZAR",
        nullable=False,
    )

    minimum_order_quantity: Mapped[int] = mapped_column(
        Integer,
        default=1,
        nullable=False,
    )

    lead_time_days: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
    )

    is_preferred: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
    )

    supplier: Mapped[Supplier] = relationship(
        back_populates="supplier_products",
    )

    # Product is linked here without requiring changes to catalog.py.
    from app.models.catalog import Product

    product: Mapped["Product"] = relationship()
