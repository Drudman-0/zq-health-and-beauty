
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


PaymentMethod = Literal["cash", "eft", "card", "online"]
PaymentFinalStatus = Literal["successful", "failed", "cancelled"]
RefundFinalStatus = Literal["successful", "failed", "cancelled"]


class PaymentCreate(BaseModel):
    payment_method: PaymentMethod
    amount: Decimal = Field(gt=Decimal("0"), max_digits=12, decimal_places=2)
    provider_name: str | None = Field(default=None, max_length=100)
    transaction_reference: str | None = Field(
        default=None,
        max_length=150,
    )
    notes: str | None = Field(default=None, max_length=2000)


class PaymentVerification(BaseModel):
    status: PaymentFinalStatus
    notes: str | None = Field(default=None, max_length=2000)


class PaymentResponse(BaseModel):
    id: int
    order_id: int
    payment_method: str
    status: str
    amount: Decimal
    currency_code: str
    provider_name: str | None
    transaction_reference: str | None
    recorded_by_user_id: int | None
    verified_by_user_id: int | None
    verified_at: datetime | None
    notes: str | None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class RefundCreate(BaseModel):
    amount: Decimal = Field(gt=Decimal("0"), max_digits=12, decimal_places=2)
    reason: str | None = Field(default=None, max_length=2000)


class RefundStatusUpdate(BaseModel):
    status: RefundFinalStatus
    provider_reference: str | None = Field(
        default=None,
        max_length=150,
    )


class RefundResponse(BaseModel):
    id: int
    payment_id: int
    amount: Decimal
    currency_code: str
    status: str
    reason: str | None
    provider_reference: str | None
    processed_by_user_id: int | None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class PaymentHistoryResponse(BaseModel):
    order_id: int
    order_number: str
    order_total: Decimal
    currency_code: str
    payment_status: str
    payments: list[PaymentResponse]
    refunds: list[RefundResponse]
