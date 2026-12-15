
import json
from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.order import Order
from app.models.payment import Payment, Refund
from app.models.user import User
from app.routes.auth import get_current_user
from app.services.yoco import (
    YocoAPIError,
    YocoConfigurationError,
    create_checkout,
    get_yoco_mode,
    verify_webhook_signature,
)

router = APIRouter(prefix="/api/yoco", tags=["Yoco Payments"])

ZERO = Decimal("0.00")


def refresh_order_payment_status(db: Session, order: Order) -> None:
    db.flush()

    successful = db.scalar(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.order_id == order.id,
            Payment.status == "successful",
        )
    ) or ZERO

    pending = db.scalar(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.order_id == order.id,
            Payment.status == "pending",
        )
    ) or ZERO

    failed = db.scalar(
        select(func.count(Payment.id)).where(
            Payment.order_id == order.id,
            Payment.status == "failed",
        )
    ) or 0

    refunded = db.scalar(
        select(func.coalesce(func.sum(Refund.amount), 0))
        .join(Payment, Refund.payment_id == Payment.id)
        .where(
            Payment.order_id == order.id,
            Refund.status == "successful",
        )
    ) or ZERO

    successful = Decimal(successful)
    pending = Decimal(pending)
    refunded = Decimal(refunded)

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
    elif failed:
        order.payment_status = "failed"
    else:
        order.payment_status = "unpaid"


def append_payment_note(
    existing: str | None,
    addition: str,
) -> str:
    if not existing:
        return addition
    return f"{existing}\n{addition}"


@router.post("/checkout/{order_id}")
async def start_yoco_checkout(
    order_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "customer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only customer accounts can start online checkout.",
        )

    order = db.scalar(
        select(Order)
        .where(
            Order.id == order_id,
            Order.customer_user_id == current_user.id,
        )
        .with_for_update()
    )

    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Order not found.",
        )

    if order.source != "online":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Yoco checkout is only available for online orders.",
        )

    if order.status == "cancelled":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cancelled orders cannot be paid.",
        )

    if order.currency_code != "ZAR":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Yoco checkout requires ZAR currency.",
        )

    payment = db.scalar(
        select(Payment)
        .where(
            Payment.order_id == order.id,
            Payment.provider_name == "yoco",
            Payment.status == "pending",
        )
        .order_by(Payment.id.desc())
        .with_for_update()
    )

    if payment is None:
        successful = db.scalar(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.order_id == order.id,
                Payment.status == "successful",
            )
        ) or ZERO

        pending = db.scalar(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.order_id == order.id,
                Payment.status == "pending",
            )
        ) or ZERO

        if Decimal(pending) > ZERO:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Another payment is already pending for this order.",
            )

        outstanding = (
            Decimal(order.total_amount)
            - Decimal(successful)
        )

        if outstanding <= ZERO:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This order has no outstanding balance.",
            )

        if outstanding < Decimal("2.00"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Yoco checkout requires a minimum payment of R2.00.",
            )

        payment = Payment(
            order_id=order.id,
            payment_method="online",
            status="pending",
            amount=outstanding,
            currency_code="ZAR",
            provider_name="yoco",
            notes="Yoco hosted checkout initiated.",
        )

        db.add(payment)
        db.flush()

        payment_id = payment.id

        refresh_order_payment_status(db, order)
        db.commit()

    else:
        payment_id = payment.id

    try:
        checkout = await create_checkout(
            payment_id=payment_id,
            order_id=order.id,
            order_number=order.order_number,
            amount=payment.amount,
        )

    except YocoConfigurationError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Yoco configuration is incomplete.",
        ) from exc

    except YocoAPIError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Yoco could not create the checkout. You can retry.",
        ) from exc

    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    try:
        payment = db.scalar(
            select(Payment)
            .where(Payment.id == payment_id)
            .with_for_update()
        )

        if payment is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Payment record not found.",
            )

        checkout_id = checkout["id"]

        if (
            payment.transaction_reference
            and payment.transaction_reference != checkout_id
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Checkout reference does not match the existing payment.",
            )

        payment.transaction_reference = checkout_id
        db.commit()

    except Exception:
        db.rollback()
        raise

    return {
        "payment_id": payment_id,
        "order_id": order.id,
        "checkout_id": checkout_id,
        "redirect_url": checkout["redirectUrl"],
        "status": "pending",
        "message": "Yoco checkout created. Payment confirmation is pending.",
    }


def validate_webhook_mode(payload: dict) -> str:
    try:
        configured_mode = get_yoco_mode()
    except YocoConfigurationError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Yoco mode configuration is incomplete.",
        ) from exc

    payload_mode = payload.get("mode")

    if (
        payload_mode is not None
        and payload_mode != configured_mode
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Yoco event mode does not match the configured mode.",
        )

    return configured_mode


def get_checkout_id(payload: dict) -> str:
    metadata = payload.get("metadata")

    if not isinstance(metadata, dict):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Yoco event metadata is missing.",
        )

    checkout_id = metadata.get("checkoutId")

    if not isinstance(checkout_id, str) or not checkout_id.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Yoco checkout reference is missing.",
        )

    return checkout_id


def get_event_amount(payload: dict) -> Decimal:
    amount_cents = payload.get("amount")

    if (
        not isinstance(amount_cents, int)
        or isinstance(amount_cents, bool)
        or amount_cents <= 0
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Yoco event amount is invalid.",
        )

    if payload.get("currency") != "ZAR":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Yoco event currency is invalid.",
        )

    return Decimal(amount_cents) / Decimal("100")


@router.post("/webhook")
async def yoco_webhook(
    request: Request,
    db: Session = Depends(get_db),
):
    raw_body = await request.body()

    webhook_id = request.headers.get("webhook-id", "")
    webhook_timestamp = request.headers.get("webhook-timestamp", "")
    webhook_signature = request.headers.get("webhook-signature", "")

    try:
        valid_signature = verify_webhook_signature(
            webhook_id=webhook_id,
            webhook_timestamp=webhook_timestamp,
            webhook_signature=webhook_signature,
            raw_body=raw_body,
        )
    except YocoConfigurationError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Yoco webhook configuration is incomplete.",
        ) from exc

    if not valid_signature:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Yoco webhook signature.",
        )

    try:
        event = json.loads(raw_body)
    except (ValueError, TypeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid webhook JSON.",
        )

    if not isinstance(event, dict):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid Yoco webhook event.",
        )

    event_type = event.get("type")
    event_id = event.get("id")
    payload = event.get("payload")

    if not isinstance(payload, dict):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid Yoco webhook payload.",
        )

    supported_events = (
        "payment.succeeded",
        "payment.failed",
        "refund.succeeded",
        "refund.failed",
    )

    if event_type not in supported_events:
        return {
            "received": True,
            "ignored": True,
            "message": "Event type is not handled by this endpoint.",
        }

    checkout_id = get_checkout_id(payload)
    received_amount = get_event_amount(payload)
    validate_webhook_mode(payload)

    is_payment_event = event_type in (
        "payment.succeeded",
        "payment.failed",
    )

    if is_payment_event:
        return process_payment_event(
            db=db,
            payload=payload,
            event_type=event_type,
            event_id=event_id,
            webhook_id=webhook_id,
            checkout_id=checkout_id,
            received_amount=received_amount,
        )

    return process_refund_event(
        db=db,
        payload=payload,
        event_type=event_type,
        event_id=event_id,
        webhook_id=webhook_id,
        checkout_id=checkout_id,
        received_amount=received_amount,
    )


def process_payment_event(
    *,
    db: Session,
    payload: dict,
    event_type: str,
    event_id: str | None,
    webhook_id: str,
    checkout_id: str,
    received_amount: Decimal,
):
    payload_status = payload.get("status")

    expected_status = (
        "succeeded"
        if event_type == "payment.succeeded"
        else "failed"
    )

    if payload_status != expected_status:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Yoco payment status does not match its event type.",
        )

    payment_order_id = db.scalar(
        select(Payment.order_id).where(
            Payment.provider_name == "yoco",
            Payment.payment_method == "online",
            Payment.transaction_reference == checkout_id,
        )
    )

    if payment_order_id is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Matching checkout is not ready yet.",
        )

    order = db.scalar(
        select(Order)
        .where(Order.id == payment_order_id)
        .with_for_update()
    )

    payment = db.scalar(
        select(Payment)
        .where(
            Payment.order_id == payment_order_id,
            Payment.provider_name == "yoco",
            Payment.payment_method == "online",
            Payment.transaction_reference == checkout_id,
        )
        .with_for_update()
    )

    if order is None or payment is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Matching order or payment is not ready yet.",
        )

    if received_amount != Decimal(payment.amount):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Yoco payment amount does not match the local payment.",
        )

    if payment.currency_code != "ZAR":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Local payment currency does not match Yoco.",
        )

    if payment.status != "pending":
        return {
            "received": True,
            "processed": False,
            "message": "Payment was already processed.",
        }

    payment.status = (
        "successful"
        if event_type == "payment.succeeded"
        else "failed"
    )

    payment.verified_at = datetime.now(timezone.utc)

    event_note = (
        "Automatically processed from verified Yoco webhook "
        f"{event_id or webhook_id}."
    )

    payment.notes = append_payment_note(
        payment.notes,
        event_note,
    )

    try:
        refresh_order_payment_status(db, order)
        db.commit()
        db.refresh(payment)
        db.refresh(order)
    except Exception:
        db.rollback()
        raise

    return {
        "received": True,
        "processed": True,
        "payment_id": payment.id,
        "payment_status": payment.status,
        "order_payment_status": order.payment_status,
    }


def process_refund_event(
    *,
    db: Session,
    payload: dict,
    event_type: str,
    event_id: str | None,
    webhook_id: str,
    checkout_id: str,
    received_amount: Decimal,
):
    expected_status = (
        "succeeded"
        if event_type == "refund.succeeded"
        else "failed"
    )

    if payload.get("status") != expected_status:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Yoco refund status does not match its event type.",
        )

    payment_order_id = db.scalar(
        select(Payment.order_id).where(
            Payment.provider_name == "yoco",
            Payment.payment_method == "online",
            Payment.transaction_reference == checkout_id,
        )
    )

    if payment_order_id is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Matching Yoco payment is not ready yet.",
        )

    # Lock the order first, followed by payment and refund.
    order = db.scalar(
        select(Order)
        .where(Order.id == payment_order_id)
        .with_for_update()
    )

    payment = db.scalar(
        select(Payment)
        .where(
            Payment.order_id == payment_order_id,
            Payment.provider_name == "yoco",
            Payment.payment_method == "online",
            Payment.transaction_reference == checkout_id,
        )
        .with_for_update()
    )

    if order is None or payment is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Matching Yoco order or payment is not ready yet.",
        )

    if payment.currency_code != "ZAR":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Local payment currency does not match Yoco.",
        )

    if received_amount > Decimal(payment.amount):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Yoco refund amount exceeds the original payment.",
        )

    # Find the pending local refund with the exact amount.
    refund = db.scalar(
        select(Refund)
        .where(
            Refund.payment_id == payment.id,
            Refund.amount == received_amount,
            Refund.currency_code == "ZAR",
            Refund.status == "pending",
        )
        .order_by(Refund.id.asc())
        .with_for_update()
    )

    if refund is None:
        # A matching terminal refund means this is a duplicate event.
        existing_refund = db.scalar(
            select(Refund)
            .where(
                Refund.payment_id == payment.id,
                Refund.amount == received_amount,
                Refund.currency_code == "ZAR",
                Refund.status.in_(
                    ("successful", "failed", "cancelled")
                ),
            )
            .order_by(Refund.id.desc())
        )

        if existing_refund is not None:
            return {
                "received": True,
                "processed": False,
                "message": "Refund event was already processed.",
            }

        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Matching pending local refund was not found.",
        )

    refund.status = (
        "successful"
        if event_type == "refund.succeeded"
        else "failed"
    )

    # Keep the local provider reference if it was already saved
    # from the original Yoco refund API response.
    if not refund.provider_reference:
        refund.provider_reference = (
            f"yoco-webhook-{webhook_id}"
        )

    try:
        refresh_order_payment_status(db, order)
        db.commit()
        db.refresh(refund)
        db.refresh(order)
    except Exception:
        db.rollback()
        raise

    return {
        "received": True,
        "processed": True,
        "refund_id": refund.id,
        "refund_status": refund.status,
        "order_payment_status": order.payment_status,
    }
