from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from jwt.exceptions import InvalidTokenError

from app.database import get_db
from app.models.user import User, CustomerProfile, DistributorProfile
from app.schemas.auth import (
    CustomerRegister,
    DistributorRegister,
    LoginRequest,
    RegistrationResponse,
    TokenResponse,
    UserResponse,
    CustomerProfileResponse,
    CustomerProfileUpdate,
)
from app.security import hash_password, verify_password
from app.token import (
    create_access_token,
    decode_access_token,
    ACCESS_TOKEN_EXPIRE_MINUTES,
)


router = APIRouter(prefix="/api/auth", tags=["Authentication"])

bearer_scheme = HTTPBearer(auto_error=False)


def normalize_email(email: str) -> str:
    return email.strip().lower()


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired authentication token.",
        headers={"WWW-Authenticate": "Bearer"},
    )

    if credentials is None:
        raise unauthorized

    try:
        payload = decode_access_token(credentials.credentials)
        user_id = int(payload["sub"])
    except (InvalidTokenError, ValueError, KeyError, TypeError):
        raise unauthorized

    user = db.get(User, user_id)

    if user is None or user.account_status != "active":
        raise unauthorized

    return user


def create_token_response(user: User) -> TokenResponse:
    return TokenResponse(
        access_token=create_access_token(user.id),
        token_type="bearer",
        expires_in=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=UserResponse.model_validate(user),
    )


@router.post(
    "/register/customer",
    response_model=RegistrationResponse,
    status_code=status.HTTP_201_CREATED,
)
def register_customer(
    data: CustomerRegister,
    db: Session = Depends(get_db),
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

    user = User(
        email=email,
        password_hash=hash_password(data.password),
        role="customer",
        account_status="active",
        is_email_verified=False,
    )

    user.customer_profile = CustomerProfile(
        first_name=data.first_name.strip(),
        last_name=data.last_name.strip(),
        phone_number=data.phone_number,
    )

    try:
        db.add(user)
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    return RegistrationResponse(
        message="Customer account registered successfully.",
        user=UserResponse.model_validate(user),
    )


@router.post(
    "/register/distributor",
    response_model=RegistrationResponse,
    status_code=status.HTTP_201_CREATED,
)
def register_distributor(
    data: DistributorRegister,
    db: Session = Depends(get_db),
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

    user = User(
        email=email,
        password_hash=hash_password(data.password),
        role="distributor",
        account_status="active",
        is_email_verified=False,
    )

    user.distributor_profile = DistributorProfile(
        business_name=data.business_name.strip(),
        contact_name=data.contact_name.strip(),
        contact_phone=data.contact_phone,
        approval_status="pending",
    )

    try:
        db.add(user)
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    return RegistrationResponse(
        message=(
            "Distributor account registered successfully. "
            "Your distributor application is awaiting approval."
        ),
        user=UserResponse.model_validate(user),
    )


@router.post("/login", response_model=TokenResponse)
def login(
    data: LoginRequest,
    db: Session = Depends(get_db),
):
    email = normalize_email(str(data.email))

    user = db.scalar(
        select(User).where(User.email == email)
    )

    if (
        user is None
        or not verify_password(data.password, user.password_hash)
        or user.account_status != "active"
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password, or account unavailable.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return create_token_response(user)


@router.get("/me", response_model=UserResponse)
def get_my_account(
    current_user: User = Depends(get_current_user),
):
    return UserResponse.model_validate(current_user)

@router.get(
    "/me/profile",
    response_model=CustomerProfileResponse,
)
def get_customer_profile(
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "customer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This endpoint is only available to customer accounts.",
        )

    profile = current_user.customer_profile

    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Customer profile not found.",
        )

    return CustomerProfileResponse(
        id=current_user.id,
        email=current_user.email,
        first_name=profile.first_name,
        last_name=profile.last_name,
        phone_number=profile.phone_number,
    )


@router.patch(
    "/me/profile",
    response_model=CustomerProfileResponse,
)
def update_customer_profile(
    data: CustomerProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role != "customer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This endpoint is only available to customer accounts.",
        )

    profile = current_user.customer_profile

    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Customer profile not found.",
        )

    updates = data.model_dump(exclude_unset=True)

    if not updates:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please provide at least one field to update.",
        )

    for field in ("first_name", "last_name"):
        if field in updates:
            value = updates[field]

            if value is None or not value.strip():
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=f"{field.replace('_', ' ').title()} cannot be empty.",
                )

            setattr(profile, field, value.strip())

    if "phone_number" in updates:
        phone = updates["phone_number"]
        profile.phone_number = phone.strip() if phone and phone.strip() else None

    try:
        db.commit()
        db.refresh(profile)
    except Exception:
        db.rollback()
        raise

    return CustomerProfileResponse(
        id=current_user.id,
        email=current_user.email,
        first_name=profile.first_name,
        last_name=profile.last_name,
        phone_number=profile.phone_number,
    )