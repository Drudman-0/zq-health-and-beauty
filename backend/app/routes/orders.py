
from collections import defaultdict
from decimal import Decimal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.catalog import InventoryLevel, InventoryLocation, Product
from app.models.inventory_movement import InventoryMovement
from app.models.order import Order, OrderItem
from app.models.user import User
from app.models.customer_address import CustomerAddress
from app.routes.auth import get_current_user
from app.schemas.order import (
    OrderCreate,
    OrderListResponse,
    OrderResponse,
    OrderStatusUpdate,
)


router = APIRouter(prefix="/api/orders", tags=["Orders"])

ZERO = Decimal("0.00")

# Roles allowed to view all sales orders.
ORDER_VIEW_ROLES = {
    "admin",
    "manager",
    "inventory_staff",
    "sales_staff",
    "employee",
}

# Roles allowed to create and manage sales orders.
ORDER_MANAGE_ROLES = {
    "admin",
    "manager",
    "sales_staff",
    "employee",
}


def require_customer(user: User) -> None:
    if user.role != "customer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="A customer account is required for this operation.",
        )


def require_order_viewer(user: User) -> None:
    if user.role not in ORDER_VIEW_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to view sales orders.",
        )


def require_order_manager(user: User) -> None:
    if user.role not in ORDER_MANAGE_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to manage sales orders.",
        )


def require_order_access(order: Order, user: User) -> None:
    if user.role in ORDER_VIEW_ROLES:
        return

    if user.role == "customer" and order.customer_user_id == user.id:
        return

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Order not found.",
    )


def require_order_cancellation_access(order: Order, user: User) -> None:
    if user.role in ORDER_MANAGE_ROLES:
        return

    if user.role == "customer" and order.customer_user_id == user.id:
        return

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Order not found.",
    )


def load_order(db: Session, order_id: int) -> Order:
    order = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order_id)
    )

    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found.",
        )

    return order


def create_order(
    data: OrderCreate,
    db: Session,
    current_user: User,
    source: str,
) -> Order:
    expected_channel = (
        "online_store" if source == "online" else "physical_store"
    )

    products: dict[int, Product] = {}
    locations: dict[int, InventoryLocation] = {}
    requested_quantities: dict[tuple[int, int], int] = defaultdict(int)

    # Validate products and locations before changing stock.
    for item in data.items:
        product = products.get(item.product_id)

        if product is None:
            product = db.get(Product, item.product_id)

        if product is None or not product.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Product {item.product_id} is unavailable.",
            )

        if not product.track_inventory:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Product '{product.name}' does not currently support "
                    "inventory-based ordering."
                ),
            )

        if product.currency_code != "ZAR":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Only ZAR-priced products can currently be ordered.",
            )

        location = locations.get(item.inventory_location_id)

        if location is None:
            location = db.get(
                InventoryLocation,
                item.inventory_location_id,
            )

        if (
            location is None
            or not location.is_active
            or location.channel != expected_channel
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Inventory location {item.inventory_location_id} "
                    "is not valid for this order source."
                ),
            )

        products[item.product_id] = product
        locations[item.inventory_location_id] = location

        key = (item.product_id, item.inventory_location_id)
        requested_quantities[key] += item.quantity

    # Lock inventory rows in a consistent order to reduce deadlocks.
    inventory_rows: dict[tuple[int, int], InventoryLevel] = {}

    for product_id, location_id in sorted(requested_quantities):
        inventory = db.scalar(
            select(InventoryLevel)
            .where(
                InventoryLevel.product_id == product_id,
                InventoryLevel.location_id == location_id,
            )
            .with_for_update()
        )

        if inventory is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"No inventory record exists for product {product_id} "
                    f"at location {location_id}."
                ),
            )

        requested = requested_quantities[(product_id, location_id)]

        if inventory.available_quantity < requested:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Insufficient stock for '{products[product_id].name}'. "
                    f"Available: {inventory.available_quantity}; "
                    f"requested: {requested}."
                ),
            )

        inventory_rows[(product_id, location_id)] = inventory

    # Calculate prices using database values, never client-supplied prices.
    subtotal = ZERO
    order_items: list[OrderItem] = []

    for item in data.items:
        product = products[item.product_id]
        unit_price = Decimal(product.price)
        line_total = unit_price * item.quantity
        subtotal += line_total

        order_items.append(
            OrderItem(
                product_id=product.id,
                inventory_location_id=item.inventory_location_id,
                product_name=product.name,
                product_sku=product.sku,
                quantity=item.quantity,
                unit_price=unit_price,
                line_total=line_total,
            )
        )

    discount_amount = ZERO
    delivery_fee = ZERO
    total_amount = subtotal - discount_amount + delivery_fee

    # Resolve and verify a customer's saved delivery address.
    resolved_delivery_address = data.delivery_address

    if data.delivery_address_id is not None:
        if source != "online":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Saved customer addresses are only available "
                    "for online orders."
                ),
            )

        address = db.scalar(
            select(CustomerAddress).where(
                CustomerAddress.id == data.delivery_address_id,
                CustomerAddress.user_id == current_user.id,
            )
        )

        if address is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="The selected delivery address was not found.",
            )

        address_parts = [
            address.recipient_name,
            address.phone_number,
            address.address_line1,
            address.address_line2,
            address.suburb,
            address.city,
            address.province,
            address.postal_code,
        ]

        resolved_delivery_address = ", ".join(
            str(part).strip()
            for part in address_parts
            if part and str(part).strip()
        )

        if address.delivery_instructions:
            resolved_delivery_address += (
                f". Delivery instructions: "
                f"{address.delivery_instructions.strip()}"
            )

    order = Order(
        order_number=f"ZQ-{uuid4().hex[:16].upper()}",
        customer_user_id=current_user.id if source == "online" else None,
        source=source,
        status="pending",
        payment_status="unpaid",
        fulfillment_method=data.fulfillment_method,
        customer_name=data.customer_name.strip(),
        customer_email=(
            str(data.customer_email).strip().lower()
            if data.customer_email
            else None
        ),
        customer_phone=data.customer_phone.strip(),
        delivery_address=(
            resolved_delivery_address.strip()
            if resolved_delivery_address
            else None
        ),
        subtotal=subtotal,
        discount_amount=discount_amount,
        delivery_fee=delivery_fee,
        total_amount=total_amount,
        currency_code="ZAR",
        notes=data.notes,
        items=order_items,
    )

    try:
        db.add(order)
        db.flush()

        # Reserve stock and record each reservation against this order.
        for key, quantity in requested_quantities.items():
            inventory = inventory_rows[key]

            quantity_before = inventory.quantity_on_hand
            reserved_before = inventory.reserved_quantity

            inventory.reserved_quantity += quantity

            db.add(
                InventoryMovement(
                    inventory_id=inventory.id,
                    product_id=inventory.product_id,
                    location_id=inventory.location_id,
                    order_id=order.id,
                    performed_by_user_id=current_user.id,
                    movement_type="reservation",
                    quantity_change=0,
                    reserved_quantity_change=quantity,
                    quantity_before=quantity_before,
                    quantity_after=inventory.quantity_on_hand,
                    reserved_before=reserved_before,
                    reserved_after=inventory.reserved_quantity,
                    reason=f"Stock reserved for order {order.order_number}",
                )
            )

        db.commit()

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "The order could not be saved because of a database conflict."
            ),
        )
    except Exception:
        db.rollback()
        raise

    return load_order(db, order.id)


def get_order_reservations(db: Session, order_id: int) -> dict[int, int]:
    rows = db.execute(
        select(
            InventoryMovement.inventory_id,
            func.sum(InventoryMovement.reserved_quantity_change),
        )
        .where(InventoryMovement.order_id == order_id)
        .group_by(InventoryMovement.inventory_id)
    ).all()

    return {
        inventory_id: int(quantity or 0)
        for inventory_id, quantity in rows
        if quantity and quantity > 0
    }


def release_order_reservations(
    db: Session,
    order: Order,
    user: User,
) -> None:
    outstanding = get_order_reservations(db, order.id)

    for inventory_id in sorted(outstanding):
        quantity = outstanding[inventory_id]

        inventory = db.scalar(
            select(InventoryLevel)
            .where(InventoryLevel.id == inventory_id)
            .with_for_update()
        )

        if inventory is None or inventory.reserved_quantity < quantity:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Inventory reservation could not be safely released.",
            )

        reserved_before = inventory.reserved_quantity
        inventory.reserved_quantity -= quantity

        db.add(
            InventoryMovement(
                inventory_id=inventory.id,
                product_id=inventory.product_id,
                location_id=inventory.location_id,
                order_id=order.id,
                performed_by_user_id=user.id,
                movement_type="reservation_release",
                quantity_change=0,
                reserved_quantity_change=-quantity,
                quantity_before=inventory.quantity_on_hand,
                quantity_after=inventory.quantity_on_hand,
                reserved_before=reserved_before,
                reserved_after=inventory.reserved_quantity,
                reason=(
                    f"Reservation released for cancelled order "
                    f"{order.order_number}"
                ),
            )
        )


def fulfill_order(
    db: Session,
    order: Order,
    user: User,
) -> None:
    quantities: dict[tuple[int, int], int] = defaultdict(int)

    for item in order.items:
        quantities[(item.product_id, item.inventory_location_id)] += (
            item.quantity
        )

    outstanding = get_order_reservations(db, order.id)

    for product_id, location_id in sorted(quantities):
        inventory = db.scalar(
            select(InventoryLevel)
            .where(
                InventoryLevel.product_id == product_id,
                InventoryLevel.location_id == location_id,
            )
            .with_for_update()
        )

        quantity = quantities[(product_id, location_id)]

        if (
            inventory is None
            or outstanding.get(inventory.id, 0) < quantity
            or inventory.reserved_quantity < quantity
            or inventory.quantity_on_hand < quantity
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "The order cannot be fulfilled because its stock "
                    "reservation is inconsistent."
                ),
            )

        quantity_before = inventory.quantity_on_hand
        reserved_before = inventory.reserved_quantity

        inventory.quantity_on_hand -= quantity
        inventory.reserved_quantity -= quantity

        db.add(
            InventoryMovement(
                inventory_id=inventory.id,
                product_id=inventory.product_id,
                location_id=inventory.location_id,
                order_id=order.id,
                performed_by_user_id=user.id,
                movement_type="sale_fulfillment",
                quantity_change=-quantity,
                reserved_quantity_change=-quantity,
                quantity_before=quantity_before,
                quantity_after=inventory.quantity_on_hand,
                reserved_before=reserved_before,
                reserved_after=inventory.reserved_quantity,
                reason=f"Stock fulfilled for order {order.order_number}",
            )
        )


def cancel_order(db: Session, order: Order, user: User) -> None:
    if order.status in ("completed", "cancelled", "shipped"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This order can no longer be cancelled.",
        )

    if order.payment_status in (
        "pending",
        "partially_paid",
        "paid",
        "partially_refunded",
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "This order cannot be cancelled while payment is pending "
                "or has been received. Resolve the payment first."
            ),
        )

    release_order_reservations(db, order, user)
    order.status = "cancelled"


@router.post(
    "",
    response_model=OrderResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_online_order(
    data: OrderCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_customer(current_user)

    if data.source != "online":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Online customers can only create online orders.",
        )

    return create_order(data, db, current_user, "online")


@router.post(
    "/store",
    response_model=OrderResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_store_order(
    data: OrderCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_order_manager(current_user)

    if data.source != "physical_store":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This endpoint only creates physical-store orders.",
        )

    return create_order(data, db, current_user, "physical_store")


@router.get("/mine", response_model=OrderListResponse)
def list_my_orders(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_customer(current_user)

    base_query = select(Order).where(
        Order.customer_user_id == current_user.id
    )

    total = db.scalar(
        select(func.count()).select_from(base_query.subquery())
    ) or 0

    orders = db.scalars(
        base_query
        .options(selectinload(Order.items))
        .order_by(Order.created_at.desc(), Order.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return OrderListResponse(
        orders=orders,
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("", response_model=OrderListResponse)
def list_orders(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_order_viewer(current_user)

    base_query = select(Order)

    total = db.scalar(
        select(func.count()).select_from(base_query.subquery())
    ) or 0

    orders = db.scalars(
        base_query
        .options(selectinload(Order.items))
        .order_by(Order.created_at.desc(), Order.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return OrderListResponse(
        orders=orders,
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/{order_id}", response_model=OrderResponse)
def get_order(
    order_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    order = load_order(db, order_id)
    require_order_access(order, current_user)
    return order


@router.patch("/{order_id}/status", response_model=OrderResponse)
def update_order_status(
    order_id: int,
    data: OrderStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_order_manager(current_user)

    order = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order_id)
        .with_for_update()
    )

    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found.",
        )

    new_status = data.status
    current_status = order.status

    allowed_transitions = {
        "pending": {"confirmed", "cancelled"},
        "confirmed": {"processing", "cancelled"},
        "processing": {
            "ready_for_collection",
            "shipped",
            "completed",
            "cancelled",
        },
        "ready_for_collection": {"completed", "cancelled"},
        "shipped": {"completed"},
        "completed": set(),
        "cancelled": set(),
    }

    if new_status not in allowed_transitions.get(current_status, set()):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Order cannot move from '{current_status}' "
                f"to '{new_status}'."
            ),
        )

    if (
        new_status == "ready_for_collection"
        and order.fulfillment_method != "collection"
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only collection orders can be marked ready for collection.",
        )

    if (
        new_status == "shipped"
        and order.fulfillment_method != "delivery"
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only delivery orders can be marked as shipped.",
        )

    if new_status == "completed" and order.fulfillment_method == "delivery":
        if current_status != "shipped":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "A delivery order must be shipped before completion."
                ),
            )

    try:
        if new_status == "cancelled":
            cancel_order(db, order, current_user)

        elif new_status == "shipped":
            fulfill_order(db, order, current_user)
            order.status = "shipped"

        elif new_status == "completed":
            if order.fulfillment_method == "collection":
                fulfill_order(db, order, current_user)

            order.status = "completed"

        else:
            order.status = new_status

        db.commit()

    except Exception:
        db.rollback()
        raise

    return load_order(db, order.id)


@router.post("/{order_id}/cancel", response_model=OrderResponse)
def cancel_my_order(
    order_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    order = db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.id == order_id)
        .with_for_update()
    )

    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found.",
        )

    require_order_cancellation_access(order, current_user)

    try:
        cancel_order(db, order, current_user)
        db.commit()
    except Exception:
        db.rollback()
        raise

    return load_order(db, order.id)
