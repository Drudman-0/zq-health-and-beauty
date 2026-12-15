from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


AddressLabel = Literal["home", "work", "other"]


class CustomerAddressCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: AddressLabel = "home"
    recipient_name: str = Field(min_length=1, max_length=200)
    phone_number: str = Field(min_length=1, max_length=30)
    address_line1: str = Field(min_length=1, max_length=255)
    address_line2: str | None = Field(default=None, max_length=255)
    suburb: str = Field(min_length=1, max_length=150)
    city: str = Field(min_length=1, max_length=150)
    province: str = Field(min_length=1, max_length=100)
    postal_code: str = Field(min_length=1, max_length=20)
    delivery_instructions: str | None = None
    is_default: bool = False


class CustomerAddressUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: AddressLabel | None = None
    recipient_name: str | None = Field(default=None, min_length=1, max_length=200)
    phone_number: str | None = Field(default=None, min_length=1, max_length=30)
    address_line1: str | None = Field(default=None, min_length=1, max_length=255)
    address_line2: str | None = Field(default=None, max_length=255)
    suburb: str | None = Field(default=None, min_length=1, max_length=150)
    city: str | None = Field(default=None, min_length=1, max_length=150)
    province: str | None = Field(default=None, min_length=1, max_length=100)
    postal_code: str | None = Field(default=None, min_length=1, max_length=20)
    delivery_instructions: str | None = None
    is_default: bool | None = None


class CustomerAddressResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    label: str
    recipient_name: str
    phone_number: str
    address_line1: str
    address_line2: str | None
    suburb: str
    city: str
    province: str
    postal_code: str
    delivery_instructions: str | None
    is_default: bool
    created_at: datetime
    updated_at: datetime