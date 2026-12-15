
from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    Response,
    status,
)
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.user import User
from app.models.catalog import Product
from app.models.suppliers import Supplier, SupplierProduct
from app.routes.auth import get_current_user
from app.schemas.suppliers import (
    SupplierCreate,
    SupplierUpdate,
    SupplierResponse,
    SupplierDetailResponse,
    SupplierProductCreate,
    SupplierProductUpdate,
    SupplierProductResponse,
)


router = APIRouter(
    prefix="/api/suppliers",
    tags=["Supplier Management"],
)

SUPPLIER_VIEW_ROLES = {
    "admin",
    "manager",
    "inventory_staff",
}

SUPPLIER_MANAGE_ROLES = {
    "admin",
    "manager",
}


def require_supplier_viewer(
    current_user: User = Depends(get_current_user),
) -> User:
    if current_user.role not in SUPPLIER_VIEW_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to view suppliers.",
        )

    return current_user


def require_supplier_manager(
    current_user: User = Depends(get_current_user),
) -> User:
    if current_user.role not in SUPPLIER_MANAGE_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator or Manager access is required.",
        )

    return current_user


def normalize_supplier_code(value: str) -> str:
    return value.strip().upper()


def normalize_currency(value: str) -> str:
    return value.strip().upper()


# =====================================================
# SUPPLIER MANAGEMENT
# =====================================================

@router.post(
    "",
    response_model=SupplierResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_supplier(
    data: SupplierCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_supplier_manager),
):
    supplier = Supplier(
        code=normalize_supplier_code(data.code),
        name=data.name.strip(),
        contact_person=data.contact_person,
        email=data.email.strip().lower() if data.email else None,
        phone=data.phone,
        website=data.website,
        address_line1=data.address_line1,
        address_line2=data.address_line2,
        city=data.city,
        province=data.province,
        postal_code=data.postal_code,
        country_code=data.country_code.strip().upper(),
        tax_number=data.tax_number,
        notes=data.notes,
    )

    try:
        db.add(supplier)
        db.commit()
        db.refresh(supplier)

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A supplier with this code already exists.",
        )

    return supplier


@router.get(
    "",
    response_model=list[SupplierResponse],
)
def list_suppliers(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_supplier_viewer),
    search: str | None = Query(default=None, max_length=200),
    include_inactive: bool = False,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
):
    statement = select(Supplier)

    if not include_inactive:
        statement = statement.where(
            Supplier.is_active.is_(True)
        )

    if search and search.strip():
        term = f"%{search.strip()}%"

        statement = statement.where(
            or_(
                Supplier.code.ilike(term),
                Supplier.name.ilike(term),
                Supplier.contact_person.ilike(term),
                Supplier.email.ilike(term),
            )
        )

    statement = (
        statement
        .order_by(Supplier.name)
        .offset(offset)
        .limit(limit)
    )

    return db.scalars(statement).all()


@router.get(
    "/{supplier_id}",
    response_model=SupplierDetailResponse,
)
def get_supplier(
    supplier_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_supplier_viewer),
):
    supplier = db.scalar(
        select(Supplier)
        .options(
            selectinload(Supplier.supplier_products)
            .selectinload(SupplierProduct.product)
        )
        .where(Supplier.id == supplier_id)
    )

    if supplier is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found.",
        )

    result = SupplierDetailResponse.model_validate(supplier)

    result.products = [
        SupplierProductResponse.model_validate(item)
        for item in supplier.supplier_products
    ]

    return result


@router.patch(
    "/{supplier_id}",
    response_model=SupplierResponse,
)
def update_supplier(
    supplier_id: int,
    data: SupplierUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_supplier_manager),
):
    supplier = db.get(Supplier, supplier_id)

    if supplier is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found.",
        )

    changes = data.model_dump(exclude_unset=True)

    if not changes:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="At least one field must be provided.",
        )

    if "code" in changes:
        if changes["code"] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Supplier code cannot be empty.",
            )

        changes["code"] = normalize_supplier_code(changes["code"])

    if "name" in changes:
        if changes["name"] is None or not changes["name"].strip():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Supplier name cannot be empty.",
            )

        changes["name"] = changes["name"].strip()

    if "email" in changes and changes["email"]:
        changes["email"] = changes["email"].strip().lower()

    if "country_code" in changes and changes["country_code"]:
        changes["country_code"] = changes["country_code"].strip().upper()

    for field, value in changes.items():
        setattr(supplier, field, value)

    try:
        db.commit()
        db.refresh(supplier)

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The supplier code is already in use.",
        )

    return supplier


# =====================================================
# SUPPLIER PRODUCT RELATIONSHIPS
# =====================================================

@router.post(
    "/{supplier_id}/products",
    response_model=SupplierProductResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_supplier_product(
    supplier_id: int,
    data: SupplierProductCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_supplier_manager),
):
    supplier = db.get(Supplier, supplier_id)

    if supplier is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found.",
        )

    if not supplier.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Products cannot be linked to an inactive supplier.",
        )

    product = db.get(Product, data.product_id)

    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found.",
        )

    existing = db.scalar(
        select(SupplierProduct).where(
            SupplierProduct.supplier_id == supplier_id,
            SupplierProduct.product_id == data.product_id,
        )
    )

    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This product is already linked to this supplier.",
        )

    supplier_product = SupplierProduct(
        supplier_id=supplier_id,
        product_id=data.product_id,
        supplier_sku=data.supplier_sku,
        unit_cost=data.unit_cost,
        currency_code=normalize_currency(data.currency_code),
        minimum_order_quantity=data.minimum_order_quantity,
        lead_time_days=data.lead_time_days,
        is_preferred=data.is_preferred,
    )

    try:
        db.add(supplier_product)
        db.commit()
        db.refresh(supplier_product)

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The supplier-product relationship could not be created.",
        )

    return supplier_product


@router.get(
    "/{supplier_id}/products",
    response_model=list[SupplierProductResponse],
)
def list_supplier_products(
    supplier_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_supplier_viewer),
):
    supplier = db.get(Supplier, supplier_id)

    if supplier is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found.",
        )

    statement = (
        select(SupplierProduct)
        .options(selectinload(SupplierProduct.product))
        .where(SupplierProduct.supplier_id == supplier_id)
        .order_by(SupplierProduct.id)
    )

    return db.scalars(statement).all()


@router.patch(
    "/{supplier_id}/products/{product_id}",
    response_model=SupplierProductResponse,
)
def update_supplier_product(
    supplier_id: int,
    product_id: int,
    data: SupplierProductUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_supplier_manager),
):
    supplier_product = db.scalar(
        select(SupplierProduct)
        .options(selectinload(SupplierProduct.product))
        .where(
            SupplierProduct.supplier_id == supplier_id,
            SupplierProduct.product_id == product_id,
        )
    )

    if supplier_product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier-product relationship not found.",
        )

    changes = data.model_dump(exclude_unset=True)

    if not changes:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="At least one field must be provided.",
        )

    if "currency_code" in changes and changes["currency_code"]:
        changes["currency_code"] = normalize_currency(
            changes["currency_code"]
        )

    for field, value in changes.items():
        setattr(supplier_product, field, value)

    try:
        db.commit()
        db.refresh(supplier_product)

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The supplier-product update violates a database constraint.",
        )

    return supplier_product


@router.delete(
    "/{supplier_id}/products/{product_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def remove_supplier_product(
    supplier_id: int,
    product_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_supplier_manager),
):
    supplier_product = db.scalar(
        select(SupplierProduct).where(
            SupplierProduct.supplier_id == supplier_id,
            SupplierProduct.product_id == product_id,
        )
    )

    if supplier_product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier-product relationship not found.",
        )

    db.delete(supplier_product)
    db.commit()

    return Response(status_code=status.HTTP_204_NO_CONTENT)
