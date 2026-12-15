
from datetime import datetime
from decimal import Decimal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    model_validator,
)


class OrderItemCreate(BaseModel):
    product_id: int = Field(gt=0)
    inventory_location_id: int = Field(gt=0)
    quantity: int = Field(gt=0, le=1000)


class OrderCreate(BaseModel):
    source: str = Field(pattern="^(online|physical_store)$")
    fulfillment_method: str = Field(
        pattern="^(delivery|collection)$"
    )

    customer_name: str = Field(min_length=2, max_length=200)
    customer_email: EmailStr | None = None
    customer_phone: str = Field(min_length=7, max_length=30)

    delivery_address: str | None = Field(
        default=None,
        max_length=2000,
    )

    delivery_address_id: int | None = Field(
        default=None,
        gt=0,
    )

    notes: str | None = Field(default=None, max_length=5000)

    items: list[OrderItemCreate] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def validate_fulfillment(self):
        if self.fulfillment_method == "delivery":
            if not self.delivery_address and not self.delivery_address_id:
                raise ValueError(
                    "A saved delivery address is required for delivery orders."
                )

        if self.fulfillment_method == "collection":
            if self.delivery_address or self.delivery_address_id:
                raise ValueError(
                    "Collection orders must not include a delivery address."
                )

        return self


class OrderItemResponse(BaseModel):
    id: int
    product_id: int
    inventory_location_id: int
    product_name: str
    product_sku: str
    quantity: int
    unit_price: Decimal
    line_total: Decimal

    model_config = ConfigDict(from_attributes=True)


class OrderResponse(BaseModel):
    id: int
    order_number: str
    customer_user_id: int | None

    source: str
    status: str
    payment_status: str
    fulfillment_method: str

    customer_name: str
    customer_email: EmailStr | None
    customer_phone: str
    delivery_address: str | None

    subtotal: Decimal
    discount_amount: Decimal
    delivery_fee: Decimal
    total_amount: Decimal
    currency_code: str

    notes: str | None

    created_at: datetime
    updated_at: datetime

    items: list[OrderItemResponse]

    model_config = ConfigDict(from_attributes=True)


class OrderStatusUpdate(BaseModel):
    status: str = Field(
        pattern=(
            "^(confirmed|processing|ready_for_collection|"
            "shipped|completed|cancelled)$"
        )
    )


class OrderListResponse(BaseModel):
    orders: list[OrderResponse]
    total: int
    page: int
    page_size: int
