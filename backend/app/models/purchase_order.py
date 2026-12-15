
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import (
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


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"

    __table_args__ = (
        CheckConstraint(
            "status IN ('draft', 'submitted', 'partially_received', "
            "'received', 'cancelled')",
            name="ck_purchase_orders_status",
        ),
        CheckConstraint(
            "subtotal >= 0 AND total_amount >= 0",
            name="ck_purchase_orders_nonnegative_amounts",
        ),
                Index("ix_purchase_orders_supplier_id", "supplier_id"),
        Index("ix_purchase_orders_ordered_at", "ordered_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    order_number: Mapped[str] = mapped_column(
        String(50),
        unique=True,
        nullable=False,
        index=True,
    )

    supplier_id: Mapped[int] = mapped_column(
        ForeignKey("suppliers.id", ondelete="RESTRICT"),
        nullable=False,
    )

    inventory_location_id: Mapped[int] = mapped_column(
        ForeignKey("inventory_locations.id", ondelete="RESTRICT"),
        nullable=False,
    )

    status: Mapped[str] = mapped_column(
        String(30),
        default="draft",
        nullable=False,
        index=True,
    )

    currency_code: Mapped[str] = mapped_column(
        String(3),
        default="ZAR",
        nullable=False,
    )

    subtotal: Mapped[Decimal] = mapped_column(
        Numeric(14, 2),
        default=Decimal("0.00"),
        nullable=False,
    )

    total_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2),
        default=Decimal("0.00"),
        nullable=False,
    )

    ordered_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    expected_delivery_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    notes: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    created_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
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

    supplier = relationship("Supplier")
    inventory_location = relationship("InventoryLocation")

    items: Mapped[list["PurchaseOrderItem"]] = relationship(
        back_populates="purchase_order",
        cascade="all, delete-orphan",
        order_by="PurchaseOrderItem.id",
    )

    receipts: Mapped[list["GoodsReceipt"]] = relationship(
        back_populates="purchase_order",
        order_by="GoodsReceipt.id",
    )


class PurchaseOrderItem(Base):
    __tablename__ = "purchase_order_items"

    __table_args__ = (
        CheckConstraint(
            "quantity_ordered > 0",
            name="ck_purchase_order_items_positive_quantity",
        ),
        CheckConstraint(
            "quantity_received >= 0 "
            "AND quantity_received <= quantity_ordered",
            name="ck_purchase_order_items_received_quantity",
        ),
        CheckConstraint(
            "unit_cost >= 0 AND line_total >= 0",
            name="ck_purchase_order_items_nonnegative_cost",
        ),
        UniqueConstraint(
            "purchase_order_id",
            "product_id",
            name="uq_purchase_order_items_order_product",
        ),
        Index(
            "ix_purchase_order_items_product_id",
            "product_id",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    purchase_order_id: Mapped[int] = mapped_column(
        ForeignKey("purchase_orders.id", ondelete="CASCADE"),
        nullable=False,
    )

    product_id: Mapped[int] = mapped_column(
        ForeignKey("products.id", ondelete="RESTRICT"),
        nullable=False,
    )

    product_name: Mapped[str] = mapped_column(
        String(200),
        nullable=False,
    )

    product_sku: Mapped[str] = mapped_column(
        String(80),
        nullable=False,
    )

    quantity_ordered: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    quantity_received: Mapped[int] = mapped_column(
        Integer,
        default=0,
        nullable=False,
    )

    unit_cost: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )

    line_total: Mapped[Decimal] = mapped_column(
        Numeric(14, 2),
        nullable=False,
    )

    purchase_order: Mapped["PurchaseOrder"] = relationship(
        back_populates="items",
    )

    product = relationship("Product")


class GoodsReceipt(Base):
    __tablename__ = "goods_receipts"

    __table_args__ = (
        UniqueConstraint(
            "purchase_order_id",
            "receipt_number",
            name="uq_goods_receipts_order_number",
        ),
        Index(
            "ix_goods_receipts_purchase_order_id",
            "purchase_order_id",
        ),
        Index("ix_goods_receipts_received_at", "received_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    purchase_order_id: Mapped[int] = mapped_column(
        ForeignKey("purchase_orders.id", ondelete="RESTRICT"),
        nullable=False,
    )

    receipt_number: Mapped[str] = mapped_column(
        String(80),
        nullable=False,
    )

    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )

    received_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )

    delivery_reference: Mapped[str | None] = mapped_column(
        String(150),
        nullable=True,
    )

    notes: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    purchase_order: Mapped["PurchaseOrder"] = relationship(
        back_populates="receipts",
    )

    items: Mapped[list["GoodsReceiptItem"]] = relationship(
        back_populates="goods_receipt",
        cascade="all, delete-orphan",
        order_by="GoodsReceiptItem.id",
    )


class GoodsReceiptItem(Base):
    __tablename__ = "goods_receipt_items"

    __table_args__ = (
        CheckConstraint(
            "quantity_received > 0",
            name="ck_goods_receipt_items_positive_quantity",
        ),
        UniqueConstraint(
            "goods_receipt_id",
            "purchase_order_item_id",
            name="uq_goods_receipt_items_receipt_order_item",
        ),
        Index(
            "ix_goods_receipt_items_purchase_order_item_id",
            "purchase_order_item_id",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    goods_receipt_id: Mapped[int] = mapped_column(
        ForeignKey("goods_receipts.id", ondelete="RESTRICT"),
        nullable=False,
    )

    purchase_order_item_id: Mapped[int] = mapped_column(
        ForeignKey("purchase_order_items.id", ondelete="RESTRICT"),
        nullable=False,
    )

    quantity_received: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    goods_receipt: Mapped["GoodsReceipt"] = relationship(
        back_populates="items",
    )

    purchase_order_item = relationship("PurchaseOrderItem")
