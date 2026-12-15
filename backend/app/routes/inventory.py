
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from uuid import uuid4

from app.database import get_db
from app.models.user import User
from app.models.catalog import (
    Product,
    InventoryLocation,
    InventoryLevel,
)
from app.models.inventory_movement import InventoryMovement
from app.routes.auth import get_current_user
from app.schemas.inventory import (
    InventoryLocationCreate,
    InventoryLocationResponse,
    InventoryLevelCreate,
    InventoryAdjustment,
    InventoryReservation,
    InventoryLevelResponse,
    InventoryMovementResponse,
    InventoryTransferCreate,
    InventoryTransferResponse,
)


router = APIRouter(
    prefix="/api/inventory",
    tags=["Inventory Management"],
)


# =====================================================
# PERMISSIONS
# =====================================================

def require_inventory_staff(
    current_user: User = Depends(get_current_user),
) -> User:
    allowed_roles = {
        "admin",
        "manager",
        "inventory_staff",
    }

    if current_user.role not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to manage inventory.",
        )

    return current_user


def require_inventory_viewer(
    current_user: User = Depends(get_current_user),
) -> User:
    allowed_roles = {
        "admin",
        "manager",
        "inventory_staff",
        "sales_staff",
    }

    if current_user.role not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to view inventory.",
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
# INVENTORY LOCATIONS
# =====================================================

@router.post(
    "/locations",
    response_model=InventoryLocationResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_inventory_location(
    data: InventoryLocationCreate,
    db: Session = Depends(get_db),
    staff: User = Depends(require_inventory_staff),
):
    location = InventoryLocation(
        code=data.code.strip().upper(),
        name=data.name.strip(),
        channel=data.channel,
    )

    try:
        db.add(location)
        db.commit()
        db.refresh(location)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An inventory location with this code already exists.",
        )

    return location


@router.get(
    "/locations",
    response_model=list[InventoryLocationResponse],
)
def list_inventory_locations(
    db: Session = Depends(get_db),
    viewer: User = Depends(require_inventory_viewer),
):
    statement = (
        select(InventoryLocation)
        .where(InventoryLocation.is_active.is_(True))
        .order_by(InventoryLocation.name)
    )

    return db.scalars(statement).all()


# =====================================================
# INVENTORY LEVELS
# =====================================================

@router.post(
    "/stock",
    response_model=InventoryLevelResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_inventory_level(
    data: InventoryLevelCreate,
    db: Session = Depends(get_db),
    staff: User = Depends(require_inventory_staff),
):
    product = db.get(Product, data.product_id)

    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found.",
        )

    location = db.get(InventoryLocation, data.location_id)

    if location is None or not location.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Inventory location not found or inactive.",
        )

    existing = db.scalar(
        select(InventoryLevel).where(
            InventoryLevel.product_id == data.product_id,
            InventoryLevel.location_id == data.location_id,
        )
    )

    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Stock has already been registered for this product "
                "and location. Use the adjustment endpoint instead."
            ),
        )

    inventory = InventoryLevel(
        product_id=data.product_id,
        location_id=data.location_id,
        quantity_on_hand=data.quantity_on_hand,
        reserved_quantity=0,
        reorder_level=data.reorder_level,
    )

    try:
        db.add(inventory)
        db.flush()

        movement = InventoryMovement(
            inventory_id=inventory.id,
            product_id=inventory.product_id,
            location_id=inventory.location_id,
            performed_by_user_id=staff.id,
            movement_type="initial_stock",
            quantity_change=data.quantity_on_hand,
            reserved_quantity_change=0,
            quantity_before=0,
            quantity_after=data.quantity_on_hand,
            reserved_before=0,
            reserved_after=0,
            reason=data.reason.strip(),
        )

        db.add(movement)
        db.commit()
        db.refresh(inventory)

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Stock record already exists or a database "
                "constraint was violated."
            ),
        )

    return inventory


@router.get(
    "/stock",
    response_model=list[InventoryLevelResponse],
)
def list_inventory(
    db: Session = Depends(get_db),
    viewer: User = Depends(require_inventory_viewer),
    product_id: int | None = Query(default=None, gt=0),
    location_id: int | None = Query(default=None, gt=0),
    low_stock_only: bool = False,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
):
    statement = select(InventoryLevel)

    if product_id is not None:
        statement = statement.where(
            InventoryLevel.product_id == product_id
        )

    if location_id is not None:
        statement = statement.where(
            InventoryLevel.location_id == location_id
        )

    if low_stock_only:
        statement = statement.where(
            InventoryLevel.quantity_on_hand
            - InventoryLevel.reserved_quantity
            <= InventoryLevel.reorder_level
        )

    statement = (
        statement
        .order_by(InventoryLevel.id)
        .offset(offset)
        .limit(limit)
    )

    return db.scalars(statement).all()


# =====================================================
# STOCK ADJUSTMENTS
# =====================================================

@router.patch(
    "/stock/{inventory_id}/adjust",
    response_model=InventoryLevelResponse,
)
def adjust_inventory(
    inventory_id: int,
    data: InventoryAdjustment,
    db: Session = Depends(get_db),
    staff: User = Depends(require_inventory_staff),
):
    inventory = db.scalar(
        select(InventoryLevel)
        .where(InventoryLevel.id == inventory_id)
        .with_for_update()
    )

    if inventory is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Inventory record not found.",
        )

    quantity_before = inventory.quantity_on_hand
    reserved_before = inventory.reserved_quantity

    new_quantity = quantity_before + data.quantity_change

    if new_quantity < reserved_before:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "Stock adjustment cannot reduce quantity "
                "below reserved stock."
            ),
        )

    inventory.quantity_on_hand = new_quantity

    if data.reorder_level is not None:
        inventory.reorder_level = data.reorder_level

    movement = InventoryMovement(
        inventory_id=inventory.id,
        product_id=inventory.product_id,
        location_id=inventory.location_id,
        performed_by_user_id=staff.id,
        movement_type="stock_adjustment",
        quantity_change=data.quantity_change,
        reserved_quantity_change=0,
        quantity_before=quantity_before,
        quantity_after=new_quantity,
        reserved_before=reserved_before,
        reserved_after=reserved_before,
        reason=data.reason.strip(),
    )

    try:
        db.add(movement)
        db.commit()
        db.refresh(inventory)
    except Exception:
        db.rollback()
        raise

    return inventory


# =====================================================
# STOCK RESERVATIONS
# ADMINISTRATOR ONLY
# =====================================================

@router.post(
    "/stock/{inventory_id}/reserve",
    response_model=InventoryLevelResponse,
)
def reserve_inventory(
    inventory_id: int,
    data: InventoryReservation,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    inventory = db.scalar(
        select(InventoryLevel)
        .where(InventoryLevel.id == inventory_id)
        .with_for_update()
    )

    if inventory is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Inventory record not found.",
        )

    if data.quantity > inventory.available_quantity:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Insufficient available stock.",
        )

    quantity_before = inventory.quantity_on_hand
    reserved_before = inventory.reserved_quantity

    inventory.reserved_quantity += data.quantity

    movement = InventoryMovement(
        inventory_id=inventory.id,
        product_id=inventory.product_id,
        location_id=inventory.location_id,
        performed_by_user_id=admin.id,
        movement_type="reservation",
        quantity_change=0,
        reserved_quantity_change=data.quantity,
        quantity_before=quantity_before,
        quantity_after=quantity_before,
        reserved_before=reserved_before,
        reserved_after=inventory.reserved_quantity,
        reason=data.reason.strip(),
    )

    try:
        db.add(movement)
        db.commit()
        db.refresh(inventory)
    except Exception:
        db.rollback()
        raise

    return inventory


@router.post(
    "/stock/{inventory_id}/release",
    response_model=InventoryLevelResponse,
)
def release_inventory(
    inventory_id: int,
    data: InventoryReservation,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    inventory = db.scalar(
        select(InventoryLevel)
        .where(InventoryLevel.id == inventory_id)
        .with_for_update()
    )

    if inventory is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Inventory record not found.",
        )

    if data.quantity > inventory.reserved_quantity:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "Cannot release more stock than is currently reserved."
            ),
        )

    quantity_before = inventory.quantity_on_hand
    reserved_before = inventory.reserved_quantity

    inventory.reserved_quantity -= data.quantity

    movement = InventoryMovement(
        inventory_id=inventory.id,
        product_id=inventory.product_id,
        location_id=inventory.location_id,
        performed_by_user_id=admin.id,
        movement_type="reservation_release",
        quantity_change=0,
        reserved_quantity_change=-data.quantity,
        quantity_before=quantity_before,
        quantity_after=quantity_before,
        reserved_before=reserved_before,
        reserved_after=inventory.reserved_quantity,
        reason=data.reason.strip(),
    )

    try:
        db.add(movement)
        db.commit()
        db.refresh(inventory)
    except Exception:
        db.rollback()
        raise

    return inventory


# =====================================================
# STOCK TRANSFERS
# =====================================================

@router.post(
    "/transfers",
    response_model=InventoryTransferResponse,
    status_code=status.HTTP_201_CREATED,
)
def transfer_inventory(
    data: InventoryTransferCreate,
    db: Session = Depends(get_db),
    staff: User = Depends(require_inventory_staff),
):
    if data.source_location_id == data.destination_location_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Source and destination locations must be different.",
        )

    product = db.get(Product, data.product_id)

    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Product not found.",
        )

    try:
        locked_locations = db.scalars(
            select(InventoryLocation)
            .where(
                InventoryLocation.id.in_([
                    data.source_location_id,
                    data.destination_location_id,
                ])
            )
            .order_by(InventoryLocation.id)
            .with_for_update()
        ).all()

        locations_by_id = {
            location.id: location
            for location in locked_locations
        }

        source_location = locations_by_id.get(
            data.source_location_id
        )
        destination_location = locations_by_id.get(
            data.destination_location_id
        )

        if (
            source_location is None
            or destination_location is None
            or not source_location.is_active
            or not destination_location.is_active
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Both inventory locations must exist and be active."
                ),
            )

        source_inventory = db.scalar(
            select(InventoryLevel)
            .where(
                InventoryLevel.product_id == data.product_id,
                InventoryLevel.location_id == data.source_location_id,
            )
            .with_for_update()
        )

        if source_inventory is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=(
                    "No stock record exists for this product "
                    "at the source location."
                ),
            )

        available = source_inventory.available_quantity

        if data.quantity > available:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"Insufficient available stock. "
                    f"Only {available} units are available to transfer."
                ),
            )

        destination_inventory = db.scalar(
            select(InventoryLevel)
            .where(
                InventoryLevel.product_id == data.product_id,
                InventoryLevel.location_id
                == data.destination_location_id,
            )
            .with_for_update()
        )

        if destination_inventory is None:
            destination_inventory = InventoryLevel(
                product_id=data.product_id,
                location_id=data.destination_location_id,
                quantity_on_hand=0,
                reserved_quantity=0,
                reorder_level=source_inventory.reorder_level,
            )
            db.add(destination_inventory)
            db.flush()

        source_before = source_inventory.quantity_on_hand
        source_reserved = source_inventory.reserved_quantity

        destination_before = destination_inventory.quantity_on_hand
        destination_reserved = destination_inventory.reserved_quantity

        source_inventory.quantity_on_hand -= data.quantity
        destination_inventory.quantity_on_hand += data.quantity

        transfer_reference = uuid4().hex[:12].upper()
        reason = data.reason.strip()

        source_movement = InventoryMovement(
            inventory_id=source_inventory.id,
            product_id=data.product_id,
            location_id=data.source_location_id,
            performed_by_user_id=staff.id,
            movement_type="transfer_out",
            quantity_change=-data.quantity,
            reserved_quantity_change=0,
            quantity_before=source_before,
            quantity_after=source_inventory.quantity_on_hand,
            reserved_before=source_reserved,
            reserved_after=source_reserved,
            reason=(
                f"Transfer {transfer_reference} | "
                f"OUT to {destination_location.name}: {reason}"
            )[:500],
        )

        destination_movement = InventoryMovement(
            inventory_id=destination_inventory.id,
            product_id=data.product_id,
            location_id=data.destination_location_id,
            performed_by_user_id=staff.id,
            movement_type="transfer_in",
            quantity_change=data.quantity,
            reserved_quantity_change=0,
            quantity_before=destination_before,
            quantity_after=destination_inventory.quantity_on_hand,
            reserved_before=destination_reserved,
            reserved_after=destination_reserved,
            reason=(
                f"Transfer {transfer_reference} | "
                f"IN from {source_location.name}: {reason}"
            )[:500],
        )

        db.add_all([
            source_movement,
            destination_movement,
        ])

        db.commit()

        db.refresh(source_inventory)
        db.refresh(destination_inventory)

        return InventoryTransferResponse(
            transfer_reference=transfer_reference,
            source_inventory=source_inventory,
            destination_inventory=destination_inventory,
        )

    except HTTPException:
        db.rollback()
        raise

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "The transfer could not be completed because an inventory "
                "record changed concurrently. Refresh the inventory and retry."
            ),
        )

    except Exception:
        db.rollback()
        raise


# =====================================================
# INVENTORY MOVEMENT HISTORY
# =====================================================

@router.get(
    "/movements",
    response_model=list[InventoryMovementResponse],
)
def list_inventory_movements(
    db: Session = Depends(get_db),
    staff: User = Depends(require_inventory_staff),
    inventory_id: int | None = Query(default=None, gt=0),
    product_id: int | None = Query(default=None, gt=0),
    location_id: int | None = Query(default=None, gt=0),
    movement_type: str | None = Query(default=None, max_length=30),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
):
    statement = select(InventoryMovement)

    if inventory_id is not None:
        statement = statement.where(
            InventoryMovement.inventory_id == inventory_id
        )

    if product_id is not None:
        statement = statement.where(
            InventoryMovement.product_id == product_id
        )

    if location_id is not None:
        statement = statement.where(
            InventoryMovement.location_id == location_id
        )

    if movement_type is not None:
        statement = statement.where(
            InventoryMovement.movement_type == movement_type
        )

    statement = (
        statement
        .order_by(
            InventoryMovement.created_at.desc(),
            InventoryMovement.id.desc(),
        )
        .offset(offset)
        .limit(limit)
    )

    return db.scalars(statement).all()
