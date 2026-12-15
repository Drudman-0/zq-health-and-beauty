
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


# =====================================================
# CATEGORY SCHEMAS
# =====================================================

class CategoryCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=120)
    slug: str = Field(min_length=2, max_length=140)
    description: str | None = None


class CategoryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=2, max_length=120)
    slug: str | None = Field(default=None, min_length=2, max_length=140)
    description: str | None = None
    is_active: bool | None = None


class CategoryResponse(BaseModel):
    id: int
    name: str
    slug: str
    description: str | None
    is_active: bool

    model_config = ConfigDict(from_attributes=True)


# =====================================================
# BRAND SCHEMAS
# =====================================================

class BrandCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=120)
    slug: str = Field(min_length=2, max_length=140)
    description: str | None = None
    logo_url: str | None = Field(default=None, max_length=1000)


class BrandUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=2, max_length=120)
    slug: str | None = Field(default=None, min_length=2, max_length=140)
    description: str | None = None
    logo_url: str | None = Field(default=None, max_length=1000)
    is_active: bool | None = None


class BrandResponse(BaseModel):
    id: int
    name: str
    slug: str
    description: str | None
    logo_url: str | None
    is_active: bool

    model_config = ConfigDict(from_attributes=True)


# =====================================================
# OWNER / ADMIN PRODUCT SCHEMAS
# =====================================================

class ProductCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sku: str = Field(min_length=2, max_length=80)
    name: str = Field(min_length=2, max_length=200)
    slug: str = Field(min_length=2, max_length=220)
    description: str | None = None

    price: Decimal = Field(
        ge=0,
        max_digits=12,
        decimal_places=2,
    )

    compare_at_price: Decimal | None = Field(
        default=None,
        ge=0,
        max_digits=12,
        decimal_places=2,
    )

    currency_code: str = Field(default="ZAR", min_length=3, max_length=3)
    image_url: str | None = Field(default=None, max_length=1000)

    category_id: int = Field(gt=0)
    brand_id: int | None = Field(default=None, gt=0)

    is_active: bool = True
    is_featured: bool = False
    track_inventory: bool = True


class ProductUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sku: str | None = Field(default=None, min_length=2, max_length=80)
    name: str | None = Field(default=None, min_length=2, max_length=200)
    slug: str | None = Field(default=None, min_length=2, max_length=220)
    description: str | None = None

    price: Decimal | None = Field(
        default=None,
        ge=0,
        max_digits=12,
        decimal_places=2,
    )

    compare_at_price: Decimal | None = Field(
        default=None,
        ge=0,
        max_digits=12,
        decimal_places=2,
    )

    currency_code: str | None = Field(default=None, min_length=3, max_length=3)
    image_url: str | None = Field(default=None, max_length=1000)

    category_id: int | None = Field(default=None, gt=0)
    brand_id: int | None = Field(default=None, gt=0)

    is_active: bool | None = None
    is_featured: bool | None = None
    track_inventory: bool | None = None


# =====================================================
# MANAGER PRODUCT SCHEMAS
# =====================================================

class ManagerProductCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sku: str = Field(min_length=2, max_length=80)
    name: str = Field(min_length=2, max_length=200)
    slug: str = Field(min_length=2, max_length=220)
    description: str | None = None

    currency_code: str = Field(default="ZAR", min_length=3, max_length=3)
    image_url: str | None = Field(default=None, max_length=1000)

    category_id: int = Field(gt=0)
    brand_id: int | None = Field(default=None, gt=0)

    is_featured: bool = False
    track_inventory: bool = True


class ManagerProductUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sku: str | None = Field(default=None, min_length=2, max_length=80)
    name: str | None = Field(default=None, min_length=2, max_length=200)
    slug: str | None = Field(default=None, min_length=2, max_length=220)
    description: str | None = None

    currency_code: str | None = Field(default=None, min_length=3, max_length=3)
    image_url: str | None = Field(default=None, max_length=1000)

    category_id: int | None = Field(default=None, gt=0)
    brand_id: int | None = Field(default=None, gt=0)

    is_active: bool | None = None
    is_featured: bool | None = None
    track_inventory: bool | None = None


# =====================================================
# PRODUCT RESPONSE
# =====================================================

class ProductResponse(BaseModel):
    id: int
    sku: str
    name: str
    slug: str
    description: str | None

    price: Decimal
    compare_at_price: Decimal | None
    currency_code: str

    image_url: str | None
    category_id: int
    brand_id: int | None

    is_active: bool
    is_featured: bool
    track_inventory: bool

    model_config = ConfigDict(from_attributes=True)
