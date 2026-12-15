from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.customer_address import CustomerAddress
from app.models.user import User
from app.routes.auth import get_current_user
from app.schemas.customer_address import (
    CustomerAddressCreate,
    CustomerAddressUpdate,
    CustomerAddressResponse,
)


router = APIRouter(
    prefix="/api/customer/addresses",
    tags=["Customer Addresses"],
)


def require_customer(user: User = Depends(get_current_user)) -> User:
    if user.role != "customer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only customer accounts can manage delivery addresses.",
        )
    return user


def get_owned_address(
    address_id: int,
    user: User,
    db: Session,
) -> CustomerAddress:
    address = db.scalar(
        select(CustomerAddress).where(
            CustomerAddress.id == address_id,
            CustomerAddress.user_id == user.id,
        )
    )

    if address is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Delivery address not found.",
        )

    return address


def clear_default_addresses(user_id: int, db: Session) -> None:
    db.execute(
        update(CustomerAddress)
        .where(CustomerAddress.user_id == user_id)
        .values(is_default=False)
    )


@router.get(
    "",
    response_model=list[CustomerAddressResponse],
)
def list_addresses(
    db: Session = Depends(get_db),
    user: User = Depends(require_customer),
):
    return db.scalars(
        select(CustomerAddress)
        .where(CustomerAddress.user_id == user.id)
        .order_by(
            CustomerAddress.is_default.desc(),
            CustomerAddress.created_at.desc(),
        )
    ).all()


@router.post(
    "",
    response_model=CustomerAddressResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_address(
    data: CustomerAddressCreate,
    db: Session = Depends(get_db),
    user: User = Depends(require_customer),
):
    existing_count = db.scalar(
        select(CustomerAddress.id)
        .where(CustomerAddress.user_id == user.id)
        .limit(1)
    )

    address_data = data.model_dump()

    if address_data["is_default"] or existing_count is None:
        clear_default_addresses(user.id, db)
        address_data["is_default"] = True

    address = CustomerAddress(
        user_id=user.id,
        **address_data,
    )

    db.add(address)
    db.commit()
    db.refresh(address)

    return address


@router.patch(
    "/{address_id}",
    response_model=CustomerAddressResponse,
)
def update_address(
    address_id: int,
    data: CustomerAddressUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(require_customer),
):
    address = get_owned_address(address_id, user, db)

    changes = data.model_dump(exclude_unset=True)

    if changes.get("is_default") is True:
        clear_default_addresses(user.id, db)

    for field, value in changes.items():
        setattr(address, field, value)

    db.commit()
    db.refresh(address)

    return address


@router.put(
    "/{address_id}/default",
    response_model=CustomerAddressResponse,
)
def set_default_address(
    address_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_customer),
):
    address = get_owned_address(address_id, user, db)

    clear_default_addresses(user.id, db)
    address.is_default = True

    db.commit()
    db.refresh(address)

    return address


@router.delete(
    "/{address_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_address(
    address_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_customer),
):
    address = get_owned_address(address_id, user, db)
    was_default = address.is_default

    db.delete(address)
    db.flush()

    if was_default:
        replacement = db.scalar(
            select(CustomerAddress)
            .where(CustomerAddress.user_id == user.id)
            .order_by(CustomerAddress.created_at.desc())
            .limit(1)
        )

        if replacement is not None:
            replacement.is_default = True

    db.commit()
    return None