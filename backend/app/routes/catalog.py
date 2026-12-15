
import re
from decimal import Decimal

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.models.catalog import Category, Brand, Product
from app.routes.auth import get_current_user
from app.schemas.catalog import (
    CategoryCreate,
    CategoryUpdate,
    CategoryResponse,
    BrandCreate,
    BrandUpdate,
    BrandResponse,
    ProductCreate,
    ProductUpdate,
    ManagerProductCreate,
    ManagerProductUpdate,
    ProductResponse,
)
from app.services.product_images import (
    UPLOAD_DIR,
    save_product_image,
    delete_product_image,
)


router = APIRouter(
    prefix="/api/catalog",
    tags=["Product Catalogue"],
)

uploads_router = APIRouter(
    prefix="/api/uploads",
    tags=["Product Images"],
)


# =====================================================
# PERMISSIONS
# =====================================================

def require_catalog_manager(
    current_user: User = Depends(get_current_user),
) -> User:
    if current_user.role not in {"admin", "manager"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Manager or administrator access is required.",
        )

    return current_user


def require_admin(
    current_user: User = Depends(get_current_user),
) -> User:
    if current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator access is required.",
        )

    return current_user


# =====================================================
# SHARED VALIDATION
# =====================================================

def validate_category(db: Session, category_id: int) -> None:
    category = db.get(Category, category_id)

    if category is None or not category.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The selected category does not exist or is inactive.",
        )


def validate_brand(db: Session, brand_id: int | None) -> None:
    if brand_id is None:
        return

    brand = db.get(Brand, brand_id)

    if brand is None or not brand.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The selected brand does not exist or is inactive.",
        )


def normalize_product_text(changes: dict) -> dict:
    normalized = {}

    for field, value in changes.items():
        if isinstance(value, str):
            value = value.strip()

            if field == "sku":
                value = value.upper()
            elif field == "slug":
                value = value.lower()
            elif field == "currency_code":
                value = value.upper()

        normalized[field] = value

    return normalized


# =====================================================
# CATEGORIES
# =====================================================

@router.post(
    "/categories",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_category(
    data: CategoryCreate,
    db: Session = Depends(get_db),
    manager: User = Depends(require_catalog_manager),
):
    category = Category(
        name=data.name.strip(),
        slug=data.slug.strip().lower(),
        description=data.description,
    )

    try:
        db.add(category)
        db.commit()
        db.refresh(category)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A category with this name or slug already exists.",
        )

    return category


@router.get(
    "/categories",
    response_model=list[CategoryResponse],
)
def list_categories(db: Session = Depends(get_db)):
    statement = (
        select(Category)
        .where(Category.is_active.is_(True))
        .order_by(Category.name)
    )

    return db.scalars(statement).all()


@router.get(
    "/categories/manage",
    response_model=list[CategoryResponse],
)
def list_categories_for_management(
    db: Session = Depends(get_db),
    manager: User = Depends(require_catalog_manager),
):
    statement = select(Category).order_by(Category.name)
    return db.scalars(statement).all()


@router.patch(
    "/categories/{category_id}",
    response_model=CategoryResponse,
)
def update_category(
    category_id: int,
    data: CategoryUpdate,
    db: Session = Depends(get_db),
    manager: User = Depends(require_catalog_manager),
):
    category = db.get(Category, category_id)

    if category is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Category not found.",
        )

    changes = data.model_dump(exclude_unset=True)

    for field, value in changes.items():
        if isinstance(value, str) and field in {"name", "slug"}:
            value = value.strip()

            if field == "slug":
                value = value.lower()

        setattr(category, field, value)

    try:
        db.commit()
        db.refresh(category)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A category with this name or slug already exists.",
        )

    return category


# =====================================================
# BRANDS
# =====================================================

@router.post(
    "/brands",
    response_model=BrandResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_brand(
    data: BrandCreate,
    db: Session = Depends(get_db),
    manager: User = Depends(require_catalog_manager),
):
    brand = Brand(
        name=data.name.strip(),
        slug=data.slug.strip().lower(),
        description=data.description,
        logo_url=data.logo_url,
    )

    try:
        db.add(brand)
        db.commit()
        db.refresh(brand)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A brand with this name or slug already exists.",
        )

    return brand


@router.get(
    "/brands",
    response_model=list[BrandResponse],
)
def list_brands(db: Session = Depends(get_db)):
    statement = (
        select(Brand)
        .where(Brand.is_active.is_(True))
        .order_by(Brand.name)
    )

    return db.scalars(statement).all()


@router.get(
    "/brands/manage",
    response_model=list[BrandResponse],
)
def list_brands_for_management(
    db: Session = Depends(get_db),
    manager: User = Depends(require_catalog_manager),
):
    statement = select(Brand).order_by(Brand.name)
    return db.scalars(statement).all()


@router.patch(
    "/brands/{brand_id}",
    response_model=BrandResponse,
)
def update_brand(
    brand_id: int,
    data: BrandUpdate,
    db: Session = Depends(get_db),
    manager: User = Depends(require_catalog_manager),
):
    brand = db.get(Brand, brand_id)

    if brand is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Brand not found.",
        )

    changes = data.model_dump(exclude_unset=True)

    for field, value in changes.items():
        if isinstance(value, str) and field in {"name", "slug"}:
            value = value.strip()

            if field == "slug":
                value = value.lower()

        setattr(brand, field, value)

    try:
        db.commit()
        db.refresh(brand)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A brand with this name or slug already exists.",
        )

    return brand


# =====================================================
# PRODUCTS — CREATE
# =====================================================

@router.post(
    "/products",
    response_model=ProductResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_product(
    data: ProductCreate | ManagerProductCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_catalog_manager),
):
    validate_category(db, data.category_id)
    validate_brand(db, data.brand_id)

    if current_user.role == "manager":
        submitted_fields = data.model_fields_set

        if {"price", "compare_at_price", "is_active"} & submitted_fields:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    "Managers cannot set product prices or activate products. "
                    "An administrator must review and activate new products."
                ),
            )

        price = Decimal("0.00")
        compare_at_price = None
        is_active = False

    else:
        if not isinstance(data, ProductCreate):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Complete product pricing information is required.",
            )

        if (
            data.compare_at_price is not None
            and data.compare_at_price < data.price
        ):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Compare-at price cannot be lower than the selling price.",
            )

        price = data.price
        compare_at_price = data.compare_at_price
        is_active = data.is_active

    product = Product(
        sku=data.sku.strip().upper(),
        name=data.name.strip(),
        slug=data.slug.strip().lower(),
        description=data.description,
        price=price,
        compare_at_price=compare_at_price,
        currency_code=data.currency_code.upper(),
        image_url=data.image_url,
        category_id=data.category_id,
        brand_id=data.brand_id,
        is_active=is_active,
        is_featured=data.is_featured,
        track_inventory=data.track_inventory,
    )

    try:
        db.add(product)
        db.commit()
        db.refresh(product)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A product with this SKU or slug already exists.",
        )

    return product


# =====================================================
# PRODUCTS — IMAGE UPLOAD
# =====================================================

@router.post(
    "/products/{product_id}/image",
    response_model=ProductResponse,
)
async def upload_product_image(
    product_id: int,
    image: UploadFile = File(...),
    db: Session = Depends(get_db),
    administrator: User = Depends(require_admin),
):
    product = db.get(Product, product_id)

    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found.",
        )

    new_image_url = await save_product_image(image)
    old_image_url = product.image_url

    product.image_url = new_image_url

    try:
        db.commit()
        db.refresh(product)

    except IntegrityError:
        db.rollback()
        delete_product_image(new_image_url)

        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The product image could not be attached.",
        )

    except Exception:
        db.rollback()
        delete_product_image(new_image_url)
        raise

    finally:
        await image.close()

    if old_image_url and old_image_url != new_image_url:
        delete_product_image(old_image_url)

    return product


# =====================================================
# PRODUCTS — PUBLIC LIST
# =====================================================

@router.get(
    "/products",
    response_model=list[ProductResponse],
)
def list_products(
    db: Session = Depends(get_db),
    category_id: int | None = Query(default=None, gt=0),
    brand_id: int | None = Query(default=None, gt=0),
    search: str | None = Query(default=None, min_length=1, max_length=100),
    featured_only: bool = False,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
):
    statement = select(Product).where(Product.is_active.is_(True))

    if category_id is not None:
        statement = statement.where(Product.category_id == category_id)

    if brand_id is not None:
        statement = statement.where(Product.brand_id == brand_id)

    if search:
        statement = statement.where(
            Product.name.ilike(f"%{search.strip()}%")
        )

    if featured_only:
        statement = statement.where(Product.is_featured.is_(True))

    statement = (
        statement
        .order_by(Product.name)
        .offset(offset)
        .limit(limit)
    )

    return db.scalars(statement).all()


# =====================================================
# PRODUCTS — MANAGEMENT LIST
# =====================================================

@router.get(
    "/products/manage",
    response_model=list[ProductResponse],
)
def list_products_for_management(
    db: Session = Depends(get_db),
    manager: User = Depends(require_catalog_manager),
    category_id: int | None = Query(default=None, gt=0),
    brand_id: int | None = Query(default=None, gt=0),
    search: str | None = Query(default=None, min_length=1, max_length=100),
    is_active: bool | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
):
    statement = select(Product)

    if category_id is not None:
        statement = statement.where(Product.category_id == category_id)

    if brand_id is not None:
        statement = statement.where(Product.brand_id == brand_id)

    if search:
        search_term = f"%{search.strip()}%"
        statement = statement.where(
            Product.name.ilike(search_term)
            | Product.sku.ilike(search_term)
        )

    if is_active is not None:
        statement = statement.where(Product.is_active.is_(is_active))

    statement = (
        statement
        .order_by(Product.name)
        .offset(offset)
        .limit(limit)
    )

    return db.scalars(statement).all()


# =====================================================
# PRODUCTS — PUBLIC DETAIL
# =====================================================

@router.get(
    "/products/{product_id}",
    response_model=ProductResponse,
)
def get_product(
    product_id: int,
    db: Session = Depends(get_db),
):
    product = db.get(Product, product_id)

    if product is None or not product.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found.",
        )

    return product


# =====================================================
# PRODUCTS — UPDATE
# =====================================================

@router.patch(
    "/products/{product_id}",
    response_model=ProductResponse,
)
def update_product(
    product_id: int,
    data: ProductUpdate | ManagerProductUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_catalog_manager),
):
    product = db.get(Product, product_id)

    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found.",
        )

    changes = data.model_dump(exclude_unset=True)
    submitted_fields = data.model_fields_set

    if current_user.role == "manager":
        if {"price", "compare_at_price"} & submitted_fields:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Managers are not permitted to change product prices.",
            )

        if changes.get("is_active") is True:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only an administrator can activate a product.",
            )

    if "category_id" in changes and changes["category_id"] is not None:
        validate_category(db, changes["category_id"])

    if "brand_id" in changes:
        validate_brand(db, changes["brand_id"])

    if "price" in changes and changes["price"] is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Product price cannot be null.",
        )

    new_price = changes.get("price", product.price)
    new_compare_price = changes.get(
        "compare_at_price",
        product.compare_at_price,
    )

    if (
        new_compare_price is not None
        and new_compare_price < new_price
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Compare-at price cannot be lower than the selling price.",
        )

    normalized_changes = normalize_product_text(changes)

    for field, value in normalized_changes.items():
        setattr(product, field, value)

    try:
        db.commit()
        db.refresh(product)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A product with this SKU or slug already exists.",
        )

    return product


# =====================================================
# PRODUCT IMAGE SERVING
# =====================================================

@uploads_router.get("/products/{filename}")
def get_product_image(filename: str):
    if not re.fullmatch(r"[0-9a-f]{32}\.webp", filename):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Image not found.",
        )

    image_path = UPLOAD_DIR / filename

    if not image_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Image not found.",
        )

    return FileResponse(
        path=image_path,
        media_type="image/webp",
        headers={
            "Cache-Control": "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
        },
    )
