
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class SupplierCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(min_length=2, max_length=50)
    name: str = Field(min_length=2, max_length=200)

    contact_person: str | None = Field(default=None, max_length=150)
    email: str | None = Field(default=None, max_length=254)
    phone: str | None = Field(default=None, max_length=30)
    website: str | None = Field(default=None, max_length=500)

    address_line1: str | None = Field(default=None, max_length=200)
    address_line2: str | None = Field(default=None, max_length=200)
    city: str | None = Field(default=None, max_length=100)
    province: str | None = Field(default=None, max_length=100)
    postal_code: str | None = Field(default=None, max_length=20)

    country_code: str = Field(default="ZA", min_length=2, max_length=2)

    tax_number: str | None = Field(default=None, max_length=100)
    notes: str | None = None


class SupplierUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str | None = Field(default=None, min_length=2, max_length=50)
    name: str | None = Field(default=None, min_length=2, max_length=200)

    contact_person: str | None = Field(default=None, max_length=150)
    email: str | None = Field(default=None, max_length=254)
    phone: str | None = Field(default=None, max_length=30)
    website: str | None = Field(default=None, max_length=500)

    address_line1: str | None = Field(default=None, max_length=200)
    address_line2: str | None = Field(default=None, max_length=200)
    city: str | None = Field(default=None, max_length=100)
    province: str | None = Field(default=None, max_length=100)
    postal_code: str | None = Field(default=None, max_length=20)

    country_code: str | None = Field(default=None, min_length=2, max_length=2)

    tax_number: str | None = Field(default=None, max_length=100)
    notes: str | None = None

    is_active: bool | None = None


class SupplierResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str

    contact_person: str | None
    email: str | None
    phone: str | None
    website: str | None

    address_line1: str | None
    address_line2: str | None
    city: str | None
    province: str | None
    postal_code: str | None

    country_code: str
    tax_number: str | None
    notes: str | None

    is_active: bool
    created_at: object
    updated_at: object


class SupplierProductCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: int = Field(gt=0)

    supplier_sku: str | None = Field(default=None, max_length=100)

    unit_cost: Decimal = Field(ge=0, max_digits=12, decimal_places=2)

    currency_code: str = Field(
        default="ZAR",
        min_length=3,
        max_length=3,
    )

    minimum_order_quantity: int = Field(default=1, gt=0)

    lead_time_days: int | None = Field(default=None, ge=0)

    is_preferred: bool = False


class SupplierProductUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    supplier_sku: str | None = Field(default=None, max_length=100)

    unit_cost: Decimal | None = Field(
        default=None,
        ge=0,
        max_digits=12,
        decimal_places=2,
    )

    currency_code: str | None = Field(
        default=None,
        min_length=3,
        max_length=3,
    )

    minimum_order_quantity: int | None = Field(default=None, gt=0)

    lead_time_days: int | None = Field(default=None, ge=0)

    is_preferred: bool | None = None


class SupplierProductProductResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    sku: str
    name: str


class SupplierProductResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    supplier_id: int
    product_id: int

    product: SupplierProductProductResponse

    supplier_sku: str | None
    unit_cost: Decimal
    currency_code: str
    minimum_order_quantity: int
    lead_time_days: int | None
    is_preferred: bool

    created_at: object
    updated_at: object


class SupplierDetailResponse(SupplierResponse):
    products: list[SupplierProductResponse] = []
