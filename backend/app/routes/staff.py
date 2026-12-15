
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.routes.auth import get_current_user
from app.schemas.staff import (
    StaffCreate,
    StaffUpdate,
    StaffResponse,
)
from app.security import hash_password


router = APIRouter(
    prefix="/api/staff",
    tags=["Staff Management"],
)


STAFF_ROLES = {
    "manager",
    "inventory_staff",
    "sales_staff",
}

STAFF_STATUSES = {
    "active",
    "suspended",
    "disabled",
}


def require_owner(
    current_user: User = Depends(get_current_user),
) -> User:
    """Only the owner/admin can manage staff accounts."""

    if current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the owner can manage staff accounts.",
        )

    return current_user


def normalize_email(email: str) -> str:
    return email.strip().lower()


@router.post(
    "",
    response_model=StaffResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_staff(
    data: StaffCreate,
    db: Session = Depends(get_db),
    owner: User = Depends(require_owner),
):
    email = normalize_email(str(data.email))

    existing_user = db.scalar(
        select(User).where(User.email == email)
    )

    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    if data.role not in STAFF_ROLES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid staff role.",
        )

    staff_member = User(
        email=email,
        password_hash=hash_password(data.password),
        role=data.role,
        account_status="active",
        is_email_verified=False,
    )

    try:
        db.add(staff_member)
        db.commit()
        db.refresh(staff_member)

    except IntegrityError:
        db.rollback()

        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    return staff_member


@router.get(
    "",
    response_model=list[StaffResponse],
)
def list_staff(
    db: Session = Depends(get_db),
    owner: User = Depends(require_owner),
):
    staff_members = db.scalars(
        select(User)
        .where(User.role.in_(STAFF_ROLES))
        .order_by(User.created_at.desc())
    ).all()

    return staff_members


@router.patch(
    "/{staff_id}",
    response_model=StaffResponse,
)
def update_staff(
    staff_id: int,
    data: StaffUpdate,
    db: Session = Depends(get_db),
    owner: User = Depends(require_owner),
):
    staff_member = db.scalar(
        select(User)
        .where(
            User.id == staff_id,
            User.role.in_(STAFF_ROLES),
        )
        .with_for_update()
    )

    if staff_member is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Staff account not found.",
        )

    updates = data.model_dump(exclude_unset=True)

    if not updates:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide at least one field to update.",
        )

    for field, value in updates.items():
        if value is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"{field} cannot be null.",
            )

        if field == "role" and value not in STAFF_ROLES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid staff role.",
            )

        if field == "account_status" and value not in STAFF_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid account status.",
            )

    for field, value in updates.items():
        setattr(staff_member, field, value)

    try:
        db.commit()
        db.refresh(staff_member)

    except IntegrityError:
        db.rollback()

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The staff account could not be updated.",
        )

    return staff_member
