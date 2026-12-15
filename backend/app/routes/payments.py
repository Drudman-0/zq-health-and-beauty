
from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.order import Order
from app.models.payment import Payment, Refund
from app.models.user import User
from app.routes.auth import get_current_user
from app.schemas.payment import (
    PaymentCreate,
    PaymentHistoryResponse,
    PaymentResponse,
    PaymentVerification,
    RefundCreate,
    RefundResponse,
    RefundStatusUpdate,
)
from app.services.yoco import (
    YocoAPIError,
    YocoConfigurationError,
    create_yoco_refund,
    get_yoco_mode,
)

router = APIRouter(prefix="/api/payments", tags=["Payments"])

ZERO = Decimal("0.00")
STAFF_ROLES = ("admin", "employee")


def require_staff(user: User) -> None:
    if user.role not in STAFF_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only employees and administrators can perform this operation.",
        )


def require_order_access(order: Order, user: User) -> None:
    if user.role in STAFF_ROLES:
        return

    if user.role == "customer" and order.customer_user_id == user.id:
        return

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Order not found.",
    )


def load_locked_order(db: Session, order_id: int) -> Order:
    order = db.scalar(
        select(Order)
        .where(Order.id == order_id)
        .with_for_update()
    )

    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found.",
        )

    return order


def load_locked_payment(
    db: Session,
    payment_id: int,
) -> Payment:
    payment = db.scalar(
        select(Payment)
        .where(Payment.id == payment_id)
        .with_for_update()
    )

    if payment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Payment not found.",
        )

    return payment


def load_locked_refund(
    db: Session,
    refund_id: int,
) -> Refund:
    refund = db.scalar(
        select(Refund)
        .where(Refund.id == refund_id)
        .with_for_update()
    )

    if refund is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Refund not found.",
        )

    return refund


def append_note(
    existing: str | None,
    addition: str | None,
) -> str | None:
    if not addition or not addition.strip():
        return existing

    addition = addition.strip()

    if not existing:
        return addition

    return f"{existing}\n{addition}"


def payment_totals(
    db: Session,
    order_id: int,
) -> tuple[Decimal, Decimal, Decimal]:
    successful = db.scalar(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.order_id == order_id,
            Payment.status == "successful",
        )
    ) or ZERO

    pending = db.scalar(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.order_id == order_id,
            Payment.status == "pending",
        )
    ) or ZERO

    refunded = db.scalar(
        select(func.coalesce(func.sum(Refund.amount), 0))
        .join(Payment, Refund.payment_id == Payment.id)
        .where(
            Payment.order_id == order_id,
            Refund.status == "successful",
        )
    ) or ZERO

    return (
        Decimal(successful),
        Decimal(pending),
        Decimal(refunded),
    )


def refresh_order_payment_status(
    db: Session,
    order: Order,
) -> None:
    db.flush()

    successful, pending, refunded = payment_totals(
        db,
        order.id,
    )

    if refunded > ZERO:
        order.payment_status = (
            "refunded"
            if refunded >= successful
            else "partially_refunded"
        )
    elif successful >= Decimal(order.total_amount):
        order.payment_status = "paid"
    elif successful > ZERO:
        order.payment_status = "partially_paid"
    elif pending > ZERO:
        order.payment_status = "pending"
    else:
        failed_count = db.scalar(
            select(func.count()).select_from(Payment).where(
                Payment.order_id == order.id,
                Payment.status == "failed",
            )
        ) or 0

        order.payment_status = (
            "failed" if failed_count else "unpaid"
        )


def load_payment(db: Session, payment_id: int) -> Payment:
    payment = db.scalar(
        select(Payment)
        .where(Payment.id == payment_id)
        .options(selectinload(Payment.refunds))
    )

    if payment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Payment not found.",
        )

    return payment


@router.post(
    "/orders/{order_id}",
    response_model=PaymentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_payment(
    order_id: int,
    data: PaymentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    order = load_locked_order(db, order_id)
    require_order_access(order, current_user)

    is_staff = current_user.role in STAFF_ROLES

    if not is_staff and data.payment_method != "online":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Customers can only initiate online payments.",
        )

    if (
        data.payment_method == "cash"
        and order.source != "physical_store"
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cash payments are only available for physical-store orders.",
        )

    if (
        data.payment_method == "online"
        and order.source != "online"
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Online provider payments are only available for online orders.",
        )

    if order.status == "cancelled":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Payments cannot be added to a cancelled order.",
        )

    successful, pending, _ = payment_totals(db, order.id)
    outstanding = (
        Decimal(order.total_amount) - successful - pending
    )

    if outstanding <= ZERO:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="No outstanding payment balance remains.",
        )

    if data.amount > outstanding:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Payment exceeds the remaining order balance of "
                f"{outstanding:.2f} ZAR."
            ),
        )

    payment = Payment(
        order_id=order.id,
        payment_method=data.payment_method,
        status="pending",
        amount=data.amount,
        currency_code=order.currency_code,
        provider_name=(
            data.provider_name.strip()
            if data.provider_name and data.provider_name.strip()
            else None
        ),
        transaction_reference=(
            data.transaction_reference.strip()
            if data.transaction_reference
            and data.transaction_reference.strip()
            else None
        ),
        recorded_by_user_id=current_user.id,
        notes=data.notes.strip() if data.notes else None,
    )

    try:
        db.add(payment)
        db.flush()

        refresh_order_payment_status(db, order)
        db.commit()
        db.refresh(payment)

    except Exception:
        db.rollback()
        raise

    return payment


@router.get(
    "/orders/{order_id}",
    response_model=PaymentHistoryResponse,
)
def get_order_payment_history(
    order_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    order = db.scalar(
        select(Order)
        .where(Order.id == order_id)
        .options(
            selectinload(Order.payments).selectinload(Payment.refunds)
        )
    )

    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found.",
        )

    require_order_access(order, current_user)

    payments = sorted(order.payments, key=lambda item: item.id)
    refunds = sorted(
        [
            refund
            for payment in payments
            for refund in payment.refunds
        ],
        key=lambda item: item.id,
    )

    return PaymentHistoryResponse(
        order_id=order.id,
        order_number=order.order_number,
        order_total=order.total_amount,
        currency_code=order.currency_code,
        payment_status=order.payment_status,
        payments=payments,
        refunds=refunds,
    )


@router.get(
    "/{payment_id}",
    response_model=PaymentResponse,
)
def get_payment(
    payment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    payment = load_payment(db, payment_id)
    order = db.get(Order, payment.order_id)

    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found.",
        )

    require_order_access(order, current_user)
    return payment


@router.post(
    "/{payment_id}/verify",
    response_model=PaymentResponse,
)
def verify_payment(
    payment_id: int,
    data: PaymentVerification,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_staff(current_user)

    payment_reference = db.scalar(
        select(Payment.order_id).where(
            Payment.id == payment_id
        )
    )

    if payment_reference is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Payment not found.",
        )

    order = load_locked_order(db, payment_reference)
    payment = load_locked_payment(db, payment_id)

    if payment.order_id != order.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Payment order changed during verification.",
        )

    if payment.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only pending payments can be verified.",
        )

    if data.status == "successful":
        successful, _, _ = payment_totals(db, order.id)

        if successful + payment.amount > Decimal(order.total_amount):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This payment would exceed the order total.",
            )

    payment.status = data.status
    payment.verified_by_user_id = current_user.id
    payment.verified_at = datetime.now(timezone.utc)
    payment.notes = append_note(payment.notes, data.notes)

    try:
        refresh_order_payment_status(db, order)
        db.commit()

    except Exception:
        db.rollback()
        raise

    return load_payment(db, payment.id)


@router.post(
    "/{payment_id}/refunds",
    response_model=RefundResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_refund(
    payment_id: int,
    data: RefundCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_staff(current_user)

    payment_reference = db.scalar(
        select(Payment.order_id).where(
            Payment.id == payment_id
        )
    )

    if payment_reference is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Payment not found.",
        )

    order = load_locked_order(db, payment_reference)
    payment = load_locked_payment(db, payment_id)

    if payment.order_id != order.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Payment order changed during refund creation.",
        )

    if payment.status != "successful":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only successful payments can be refunded.",
        )

    is_yoco = (
        payment.provider_name is not None
        and payment.provider_name.strip().lower() == "yoco"
    )

    if is_yoco:
        if payment.payment_method != "online":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Yoco refunds require an online payment.",
            )

        if not payment.transaction_reference:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The Yoco checkout reference is missing.",
            )

        if payment.currency_code != "ZAR":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Yoco refunds are only supported for ZAR payments.",
            )

        # Yoco checkout refunds must not be attempted in test mode.
        try:
            yoco_mode = get_yoco_mode()
        except YocoConfigurationError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Yoco mode is not configured correctly.",
            ) from exc

        if yoco_mode != "live":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "Yoco refund submission is disabled in test mode. "
                    "No refund request was sent."
                ),
            )

        # Only one pending Yoco refund per payment is allowed.
        pending_yoco_refund = db.scalar(
            select(Refund.id).where(
                Refund.payment_id == payment.id,
                Refund.status == "pending",
            ).limit(1)
        )

        if pending_yoco_refund is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "A refund is already pending for this Yoco payment. "
                    "Check its status before creating another refund."
                ),
            )

    existing_refunds = db.scalar(
        select(func.coalesce(func.sum(Refund.amount), 0)).where(
            Refund.payment_id == payment.id,
            Refund.status.in_(("pending", "successful")),
        )
    ) or ZERO

    available = Decimal(payment.amount) - Decimal(existing_refunds)

    if data.amount > available:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Refund exceeds the refundable balance of "
                f"{available:.2f} {payment.currency_code}."
            ),
        )

    refund = Refund(
        payment_id=payment.id,
        amount=data.amount,
        currency_code=payment.currency_code,
        status="pending",
        reason=data.reason.strip() if data.reason else None,
        processed_by_user_id=current_user.id,
    )

    try:
        db.add(refund)
        db.flush()

        if is_yoco:
            # Persist the local refund ID first. It is used in the
            # Yoco Idempotency-Key, so it must remain stable.
            db.commit()
            db.refresh(refund)

            try:
                yoco_result = await create_yoco_refund(
                    checkout_id=payment.transaction_reference,
                    refund_id=refund.id,
                    amount=refund.amount,
                )

            except (YocoAPIError, YocoConfigurationError, ValueError) as exc:
                # Do not automatically mark this failed. A network
                # interruption may occur after Yoco receives the request.
                # Keep it pending for owner review.

                db.commit()

                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=(
                        "The Yoco refund outcome could not be confirmed. "
                        "The local refund remains pending. Do not submit "
                        "another refund until the owner has checked Yoco."
                    ),
                ) from exc

            refund.provider_reference = yoco_result["refundId"]

            # Even if the API acknowledges the request, only the
            # verified webhook may change the refund's final status.
            db.commit()
            db.refresh(refund)

            return refund

        refresh_order_payment_status(db, order)
        db.commit()
        db.refresh(refund)

    except HTTPException:
        raise

    except Exception:
        db.rollback()
        raise

    return refund


@router.post(
    "/refunds/{refund_id}/process",
    response_model=RefundResponse,
)
def process_refund(
    refund_id: int,
    data: RefundStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_staff(current_user)

    refund_reference = db.execute(
        select(
            Refund.payment_id,
            Payment.order_id,
        )
        .join(Payment, Refund.payment_id == Payment.id)
        .where(Refund.id == refund_id)
    ).one_or_none()

    if refund_reference is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Refund not found.",
        )

    payment_id, order_id = refund_reference

    order = load_locked_order(db, order_id)
    payment = load_locked_payment(db, payment_id)
    refund = load_locked_refund(db, refund_id)

    if payment.order_id != order.id or refund.payment_id != payment.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Refund relationship changed during processing.",
        )

    if payment.provider_name == "yoco":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Yoco refunds are processed through verified "
                "Yoco webhook events and cannot be updated manually."
            ),
        )

    if refund.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only pending refunds can be processed.",
        )

    if data.status == "successful":
        other_refunds = db.scalar(
            select(func.coalesce(func.sum(Refund.amount), 0)).where(
                Refund.payment_id == payment.id,
                Refund.id != refund.id,
                Refund.status.in_(("pending", "successful")),
            )
        ) or ZERO

        if Decimal(other_refunds) + refund.amount > payment.amount:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This refund would exceed the payment amount.",
            )

    refund.status = data.status
    refund.provider_reference = (
        data.provider_reference.strip()
        if data.provider_reference
        and data.provider_reference.strip()
        else refund.provider_reference
    )
    refund.processed_by_user_id = current_user.id

    try:
        refresh_order_payment_status(db, order)
        db.commit()
        db.refresh(refund)

    except Exception:
        db.rollback()
        raise

    return refund
