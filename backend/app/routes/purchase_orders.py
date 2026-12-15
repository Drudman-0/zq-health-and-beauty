
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.user import User
from app.models.suppliers import Supplier, SupplierProduct
from app.models.catalog import (
    Product,
    InventoryLocation,
    InventoryLevel,
)
from app.models.inventory_movement import InventoryMovement
from app.models.purchase_order import (
    PurchaseOrder,
    PurchaseOrderItem,
    GoodsReceipt,
    GoodsReceiptItem,
)
from app.routes.auth import get_current_user
from app.schemas.purchase_orders import (
    PurchaseOrderCreate,
    PurchaseOrderUpdate,
    PurchaseOrderResponse,
    GoodsReceiptCreate,
    GoodsReceiptResponse,
)


router = APIRouter(
    prefix="/api/purchase-orders",
    tags=["Purchase Order Management"],
)


# ---------------------------------------------------------
# Permissions
# ---------------------------------------------------------

PURCHASE_ORDER_VIEW_ROLES = {
    "admin",
    "manager",
    "inventory_staff",
}

PURCHASE_ORDER_MANAGE_ROLES = {
    "admin",
    "manager",
    "inventory_staff",
}

PURCHASE_ORDER_CANCEL_ROLES = {
    "admin",
    "manager",
}


def require_purchase_order_viewer(
    current_user: User = Depends(get_current_user),
) -> User:
    if current_user.role not in PURCHASE_ORDER_VIEW_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to view purchase orders.",
        )

    return current_user


def require_purchase_order_manager(
    current_user: User = Depends(get_current_user),
) -> User:
    if current_user.role not in PURCHASE_ORDER_MANAGE_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to manage purchase orders.",
        )

    return current_user


def require_purchase_order_canceller(
    current_user: User = Depends(get_current_user),
) -> User:
    if current_user.role not in PURCHASE_ORDER_CANCEL_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only administrators and managers can cancel purchase orders.",
        )

    return current_user


# ---------------------------------------------------------
# Shared helpers
# ---------------------------------------------------------

def utc_now():
    return datetime.now(timezone.utc)


def money(value: Decimal) -> Decimal:
    return Decimal(value).quantize(
        Decimal("0.01"),
        rounding=ROUND_HALF_UP,
    )


def generate_order_number() -> str:
    date_part = utc_now().strftime("%Y%m%d")
    unique_part = uuid4().hex[:8].upper()

    return f"PO-{date_part}-{unique_part}"


def get_purchase_order(
    db: Session,
    purchase_order_id: int,
    lock: bool = False,
) -> PurchaseOrder:
    statement = (
        select(PurchaseOrder)
        .where(PurchaseOrder.id == purchase_order_id)
        .options(
            selectinload(PurchaseOrder.items),
            selectinload(PurchaseOrder.receipts).selectinload(
                GoodsReceipt.items
            ),
        )
    )

    if lock:
        statement = statement.with_for_update()

    purchase_order = db.scalar(statement)

    if purchase_order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Purchase order not found.",
        )

    return purchase_order


def validate_supplier_and_location(
    db: Session,
    supplier_id: int,
    location_id: int,
):
    supplier = db.scalar(
        select(Supplier).where(
            Supplier.id == supplier_id,
            Supplier.is_active.is_(True),
        )
    )

    if supplier is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active supplier not found.",
        )

    location = db.scalar(
        select(InventoryLocation).where(
            InventoryLocation.id == location_id,
            InventoryLocation.is_active.is_(True),
        )
    )

    if location is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Active inventory location not found.",
        )

    return supplier, location


def build_purchase_order_items(
    db: Session,
    supplier_id: int,
    currency_code: str,
    requested_items,
):
    if not requested_items:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A purchase order must contain at least one product.",
        )

    product_ids = [item.product_id for item in requested_items]

    if len(product_ids) != len(set(product_ids)):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A product can only appear once in a purchase order.",
        )

    new_items = []
    subtotal = Decimal("0.00")

    for requested_item in requested_items:
        supplier_product = db.scalar(
            select(SupplierProduct)
            .where(
                SupplierProduct.supplier_id == supplier_id,
                SupplierProduct.product_id == requested_item.product_id,
            )
            .options(selectinload(SupplierProduct.product))
        )

        if supplier_product is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"Product {requested_item.product_id} "
                    "is not registered with this supplier."
                ),
            )

        product = supplier_product.product

        if product is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="A supplier product could not be found.",
            )

        if requested_item.quantity_ordered < supplier_product.minimum_order_quantity:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"{product.name} requires a minimum order quantity "
                    f"of {supplier_product.minimum_order_quantity}."
                ),
            )

        supplier_currency = supplier_product.currency_code.upper()

        if supplier_currency != currency_code:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"{product.name} is priced in {supplier_currency}, "
                    f"but this purchase order uses {currency_code}. "
                    "All products on one purchase order must use "
                    "the same currency."
                ),
            )

        unit_cost = (
            requested_item.unit_cost
            if requested_item.unit_cost is not None
            else supplier_product.unit_cost
        )

        unit_cost = money(unit_cost)

        line_total = money(
            unit_cost * requested_item.quantity_ordered
        )

        new_items.append(
            PurchaseOrderItem(
                product_id=product.id,
                product_name=product.name,
                product_sku=product.sku,
                quantity_ordered=requested_item.quantity_ordered,
                quantity_received=0,
                unit_cost=unit_cost,
                line_total=line_total,
            )
        )

        subtotal += line_total

    subtotal = money(subtotal)

    return new_items, subtotal


# ---------------------------------------------------------
# Create purchase order
# ---------------------------------------------------------

@router.post(
    "",
    response_model=PurchaseOrderResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_purchase_order(
    data: PurchaseOrderCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_purchase_order_manager),
):
    currency_code = data.currency_code.strip().upper()

    validate_supplier_and_location(
        db,
        data.supplier_id,
        data.inventory_location_id,
    )

    if len(currency_code) != 3:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Currency code must contain three characters.",
        )

    items, subtotal = build_purchase_order_items(
        db,
        data.supplier_id,
        currency_code,
        data.items,
    )

    purchase_order = PurchaseOrder(
        order_number=generate_order_number(),
        supplier_id=data.supplier_id,
        inventory_location_id=data.inventory_location_id,
        status="draft",
        currency_code=currency_code,
        subtotal=subtotal,
        total_amount=subtotal,
        expected_delivery_at=data.expected_delivery_at,
        notes=data.notes,
        created_by_user_id=current_user.id,
        items=items,
    )

    try:
        db.add(purchase_order)
        db.commit()

    except IntegrityError:
        db.rollback()

        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The purchase order could not be created.",
        )

    return get_purchase_order(
        db,
        purchase_order.id,
    )


# ---------------------------------------------------------
# List purchase orders
# ---------------------------------------------------------

@router.get(
    "",
    response_model=list[PurchaseOrderResponse],
)
def list_purchase_orders(
    purchase_order_status: str | None = Query(
        default=None,
        alias="status",
        max_length=30,
    ),
    supplier_id: int | None = Query(default=None, gt=0),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_purchase_order_viewer),
):
    statement = (
        select(PurchaseOrder)
        .options(
            selectinload(PurchaseOrder.items),
            selectinload(PurchaseOrder.receipts).selectinload(
                GoodsReceipt.items
            ),
        )
        .order_by(PurchaseOrder.created_at.desc())
        .offset(offset)
        .limit(limit)
    )

    if purchase_order_status:
        allowed_statuses = {
            "draft",
            "submitted",
            "partially_received",
            "received",
            "cancelled",
        }

        if purchase_order_status not in allowed_statuses:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Invalid purchase order status.",
            )

        statement = statement.where(
            PurchaseOrder.status == purchase_order_status
        )

    if supplier_id is not None:
        statement = statement.where(
            PurchaseOrder.supplier_id == supplier_id
        )

    return db.scalars(statement).all()


# ---------------------------------------------------------
# Get one purchase order
# ---------------------------------------------------------

@router.get(
    "/{purchase_order_id}",
    response_model=PurchaseOrderResponse,
)
def get_purchase_order_detail(
    purchase_order_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_purchase_order_viewer),
):
    return get_purchase_order(
        db,
        purchase_order_id,
    )


# ---------------------------------------------------------
# Update a draft purchase order
# ---------------------------------------------------------

@router.patch(
    "/{purchase_order_id}",
    response_model=PurchaseOrderResponse,
)
def update_purchase_order(
    purchase_order_id: int,
    data: PurchaseOrderUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_purchase_order_manager),
):
    purchase_order = get_purchase_order(
        db,
        purchase_order_id,
        lock=True,
    )

    if purchase_order.status != "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only draft purchase orders can be edited.",
        )

    supplied_fields = data.model_fields_set

    new_supplier_id = (
        data.supplier_id
        if "supplier_id" in supplied_fields
        else purchase_order.supplier_id
    )

    new_location_id = (
        data.inventory_location_id
        if "inventory_location_id" in supplied_fields
        else purchase_order.inventory_location_id
    )

    new_currency = (
        data.currency_code.strip().upper()
        if data.currency_code is not None
        else purchase_order.currency_code
    )

    validate_supplier_and_location(
        db,
        new_supplier_id,
        new_location_id,
    )

    supplier_or_currency_changed = (
        new_supplier_id != purchase_order.supplier_id
        or new_currency != purchase_order.currency_code
    )

    if supplier_or_currency_changed and data.items is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "Include the complete items list when changing "
                "the supplier or currency."
            ),
        )

    if data.items is not None:
        new_items, subtotal = build_purchase_order_items(
            db,
            new_supplier_id,
            new_currency,
            data.items,
        )

        purchase_order.items.clear()
        purchase_order.items.extend(new_items)

        purchase_order.subtotal = subtotal
        purchase_order.total_amount = subtotal

    purchase_order.supplier_id = new_supplier_id
    purchase_order.inventory_location_id = new_location_id
    purchase_order.currency_code = new_currency

    if "expected_delivery_at" in supplied_fields:
        purchase_order.expected_delivery_at = data.expected_delivery_at

    if "notes" in supplied_fields:
        purchase_order.notes = data.notes

    try:
        db.commit()

    except IntegrityError:
        db.rollback()

        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The purchase order could not be updated.",
        )

    return get_purchase_order(
        db,
        purchase_order_id,
    )


# ---------------------------------------------------------
# Submit purchase order
# ---------------------------------------------------------

@router.post(
    "/{purchase_order_id}/submit",
    response_model=PurchaseOrderResponse,
)
def submit_purchase_order(
    purchase_order_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_purchase_order_manager),
):
    purchase_order = get_purchase_order(
        db,
        purchase_order_id,
        lock=True,
    )

    if purchase_order.status != "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only draft purchase orders can be submitted.",
        )

    if not purchase_order.items:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Add at least one product before submitting.",
        )

    purchase_order.status = "submitted"
    purchase_order.ordered_at = utc_now()

    db.commit()

    return get_purchase_order(
        db,
        purchase_order_id,
    )


# ---------------------------------------------------------
# Cancel purchase order
# Admin and Manager only
# ---------------------------------------------------------

@router.post(
    "/{purchase_order_id}/cancel",
    response_model=PurchaseOrderResponse,
)
def cancel_purchase_order(
    purchase_order_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_purchase_order_canceller),
):
    purchase_order = get_purchase_order(
        db,
        purchase_order_id,
        lock=True,
    )

    if purchase_order.status not in {"draft", "submitted"}:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Only draft or submitted purchase orders "
                "without received goods can be cancelled."
            ),
        )

    if any(item.quantity_received > 0 for item in purchase_order.items):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A purchase order with received goods cannot be cancelled.",
        )

    purchase_order.status = "cancelled"

    db.commit()

    return get_purchase_order(
        db,
        purchase_order_id,
    )


# ---------------------------------------------------------
# Record goods receipt
# Admin, Manager and Inventory Staff
# ---------------------------------------------------------

@router.post(
    "/{purchase_order_id}/receipts",
    response_model=GoodsReceiptResponse,
    status_code=status.HTTP_201_CREATED,
)
def receive_purchase_order_goods(
    purchase_order_id: int,
    data: GoodsReceiptCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_purchase_order_manager),
):
    purchase_order = get_purchase_order(
        db,
        purchase_order_id,
        lock=True,
    )

    if purchase_order.status not in {
        "submitted",
        "partially_received",
    }:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Goods can only be received against submitted "
                "or partially received purchase orders."
            ),
        )

    if not data.items:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="At least one receipt item is required.",
        )

    requested_item_ids = [
        item.purchase_order_item_id
        for item in data.items
    ]

    if len(requested_item_ids) != len(set(requested_item_ids)):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A purchase order item can only appear once per receipt.",
        )

    purchase_items = {
        item.id: item
        for item in purchase_order.items
    }

    validated_receipt_items = []

    # Validate every line before changing inventory.
    for requested_item in data.items:
        purchase_item = purchase_items.get(
            requested_item.purchase_order_item_id
        )

        if purchase_item is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"Purchase order item "
                    f"{requested_item.purchase_order_item_id} "
                    "does not belong to this purchase order."
                ),
            )

        outstanding_quantity = (
            purchase_item.quantity_ordered
            - purchase_item.quantity_received
        )

        if requested_item.quantity_received > outstanding_quantity:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"Cannot receive {requested_item.quantity_received} "
                    f"units of {purchase_item.product_name}. "
                    f"Only {outstanding_quantity} remain outstanding."
                ),
            )

        validated_receipt_items.append(
            (purchase_item, requested_item.quantity_received)
        )

    receipt = GoodsReceipt(
        purchase_order_id=purchase_order.id,
        receipt_number=data.receipt_number.strip(),
        received_at=utc_now(),
        received_by_user_id=current_user.id,
        delivery_reference=data.delivery_reference,
        notes=data.notes,
    )

    db.add(receipt)

    try:
        # Obtain receipt ID before creating inventory movements.
        db.flush()

        for purchase_item, received_quantity in validated_receipt_items:
            inventory_level = db.scalar(
                select(InventoryLevel)
                .where(
                    InventoryLevel.product_id == purchase_item.product_id,
                    InventoryLevel.location_id
                    == purchase_order.inventory_location_id,
                )
                .with_for_update()
            )

            if inventory_level is None:
                inventory_level = InventoryLevel(
                    product_id=purchase_item.product_id,
                    location_id=purchase_order.inventory_location_id,
                    quantity_on_hand=0,
                    reserved_quantity=0,
                    reorder_level=5,
                )

                db.add(inventory_level)
                db.flush()

            quantity_before = inventory_level.quantity_on_hand
            reserved_before = inventory_level.reserved_quantity

            inventory_level.quantity_on_hand += received_quantity

            quantity_after = inventory_level.quantity_on_hand

            purchase_item.quantity_received += received_quantity

            receipt_item = GoodsReceiptItem(
                goods_receipt_id=receipt.id,
                purchase_order_item_id=purchase_item.id,
                quantity_received=received_quantity,
            )

            db.add(receipt_item)

            movement = InventoryMovement(
                inventory_id=inventory_level.id,
                product_id=purchase_item.product_id,
                location_id=purchase_order.inventory_location_id,
                order_id=None,
                purchase_order_id=purchase_order.id,
                goods_receipt_id=receipt.id,
                performed_by_user_id=current_user.id,
                movement_type="purchase_receipt",
                quantity_change=received_quantity,
                reserved_quantity_change=0,
                quantity_before=quantity_before,
                quantity_after=quantity_after,
                reserved_before=reserved_before,
                reserved_after=reserved_before,
                reason=(
                    f"Supplier delivery {receipt.receipt_number} "
                    f"for purchase order {purchase_order.order_number}"
                ),
            )

            db.add(movement)

        all_items_received = all(
            item.quantity_received == item.quantity_ordered
            for item in purchase_order.items
        )

        purchase_order.status = (
            "received"
            if all_items_received
            else "partially_received"
        )

        db.commit()

    except IntegrityError:
        db.rollback()

        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "The goods receipt could not be saved. "
                "Check the receipt number and inventory records."
            ),
        )

    receipt = db.scalar(
        select(GoodsReceipt)
        .where(GoodsReceipt.id == receipt.id)
        .options(selectinload(GoodsReceipt.items))
    )

    return receipt


# ---------------------------------------------------------
# List receipts for a purchase order
# Admin, Manager and Inventory Staff
# ---------------------------------------------------------

@router.get(
    "/{purchase_order_id}/receipts",
    response_model=list[GoodsReceiptResponse],
)
def list_purchase_order_receipts(
    purchase_order_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_purchase_order_viewer),
):
    purchase_order = db.get(
        PurchaseOrder,
        purchase_order_id,
    )

    if purchase_order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Purchase order not found.",
        )

    statement = (
        select(GoodsReceipt)
        .where(GoodsReceipt.purchase_order_id == purchase_order_id)
        .options(selectinload(GoodsReceipt.items))
        .order_by(GoodsReceipt.received_at.desc())
    )

    return db.scalars(statement).all()
