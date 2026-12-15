
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class PurchaseOrderBase(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PurchaseOrderItemCreate(PurchaseOrderBase):
    product_id: int = Field(gt=0)
    quantity_ordered: int = Field(gt=0)
    unit_cost: Decimal | None = Field(
        default=None,
        ge=0,
        max_digits=12,
        decimal_places=2,
    )


class PurchaseOrderItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    purchase_order_id: int
    product_id: int
    product_name: str
    product_sku: str
    quantity_ordered: int
    quantity_received: int
    unit_cost: Decimal
    line_total: Decimal


class PurchaseOrderCreate(PurchaseOrderBase):
    supplier_id: int = Field(gt=0)
    inventory_location_id: int = Field(gt=0)
    currency_code: str = Field(default="ZAR", min_length=3, max_length=3)
    expected_delivery_at: datetime | None = None
    notes: str | None = None
    items: list[PurchaseOrderItemCreate] = Field(min_length=1)


class PurchaseOrderUpdate(PurchaseOrderBase):
    supplier_id: int | None = Field(default=None, gt=0)
    inventory_location_id: int | None = Field(default=None, gt=0)
    currency_code: str | None = Field(default=None, min_length=3, max_length=3)
    expected_delivery_at: datetime | None = None
    notes: str | None = None
    items: list[PurchaseOrderItemCreate] | None = Field(
        default=None,
        min_length=1,
    )


class GoodsReceiptItemCreate(PurchaseOrderBase):
    purchase_order_item_id: int = Field(gt=0)
    quantity_received: int = Field(gt=0)


class GoodsReceiptItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    goods_receipt_id: int
    purchase_order_item_id: int
    quantity_received: int


class GoodsReceiptCreate(PurchaseOrderBase):
    receipt_number: str = Field(min_length=1, max_length=80)
    delivery_reference: str | None = Field(default=None, max_length=150)
    notes: str | None = None
    items: list[GoodsReceiptItemCreate] = Field(min_length=1)


class GoodsReceiptResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    purchase_order_id: int
    receipt_number: str
    received_at: datetime
    received_by_user_id: int
    delivery_reference: str | None
    notes: str | None
    items: list[GoodsReceiptItemResponse] = Field(default_factory=list)


class PurchaseOrderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    order_number: str
    supplier_id: int
    inventory_location_id: int
    status: str
    currency_code: str
    subtotal: Decimal
    total_amount: Decimal
    ordered_at: datetime | None
    expected_delivery_at: datetime | None
    notes: str | None
    created_by_user_id: int
    created_at: datetime
    updated_at: datetime
    items: list[PurchaseOrderItemResponse] = Field(default_factory=list)
    receipts: list[GoodsReceiptResponse] = Field(default_factory=list)
