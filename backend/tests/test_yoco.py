import base64
import hashlib
import hmac

import app.services.yoco as yoco_service

from decimal import Decimal

from sqlalchemy import select

from app.models.order import Order
from app.models.payment import Payment
from app.routes import yoco as yoco_routes

from test_payments import create_payment_context, create_order


def prepare_yoco_checkout(
    client,
    test_session_factory,
    monkeypatch,
):
    context = create_payment_context(
        client,
        test_session_factory,
    )

    order = create_order(client, context)

    async def fake_create_checkout(
        *,
        payment_id,
        order_id,
        order_number,
        amount,
    ):
        return {
            "id": f"yoco_test_checkout_{payment_id}",
            "redirectUrl": "https://example.test/yoco-checkout",
            "amount": int(Decimal(amount) * 100),
            "currency": "ZAR",
        }

    monkeypatch.setattr(
        yoco_routes,
        "create_checkout",
        fake_create_checkout,
    )

    response = client.post(
        f"/api/yoco/checkout/{order['id']}",
        headers=context["customer_headers"],
    )

    assert response.status_code == 200, response.text

    return context, order, response.json()



def make_webhook_event(
    checkout,
    order,
    event_type="payment.succeeded",
    amount=10000,
):
    expected_status = (
        "succeeded"
        if event_type == "payment.succeeded"
        else "failed"
    )

    return {
        "id": "evt_test_001",
        "type": event_type,
        "payload": {
            "amount": amount,
            "currency": "ZAR",
            "status": expected_status,
            "metadata": {
                "checkoutId": checkout["checkout_id"],
            },
        },
    }



def send_webhook(client, event):
    return client.post(
        "/api/yoco/webhook",
        headers={
            "webhook-id": "webhook-test-001",
            "webhook-timestamp": "test-timestamp",
            "webhook-signature": "test-signature",
        },
        json=event,
    )


def test_customer_can_start_yoco_checkout(
    client,
    test_session_factory,
    monkeypatch,
):
    context, order, checkout = prepare_yoco_checkout(
        client,
        test_session_factory,
        monkeypatch,
    )

    assert checkout["order_id"] == order["id"]
    assert checkout["status"] == "pending"
    assert checkout["checkout_id"].startswith(
        "yoco_test_checkout_"
    )
    assert checkout["redirect_url"] == (
        "https://example.test/yoco-checkout"
    )

    with test_session_factory() as db:
        payment = db.scalar(
            select(Payment).where(
                Payment.order_id == order["id"],
                Payment.provider_name == "yoco",
            )
        )

        assert payment is not None
        assert payment.status == "pending"
        assert payment.payment_method == "online"
        assert payment.transaction_reference == (
            checkout["checkout_id"]
        )


def test_yoco_success_webhook_marks_order_paid(
    client,
    test_session_factory,
    monkeypatch,
):
    _, order, checkout = prepare_yoco_checkout(
        client,
        test_session_factory,
        monkeypatch,
    )

    monkeypatch.setattr(
        yoco_routes,
        "verify_webhook_signature",
        lambda **kwargs: True,
    )

    event = make_webhook_event(checkout, order)

    response = send_webhook(client, event)

    assert response.status_code == 200, response.text
    assert response.json()["processed"] is True
    assert response.json()["payment_status"] == "successful"
    assert response.json()["order_payment_status"] == "paid"

    with test_session_factory() as db:
        payment = db.get(Payment, checkout["payment_id"])
        saved_order = db.get(Order, order["id"])

        assert payment.status == "successful"
        assert payment.verified_at is not None
        assert saved_order.payment_status == "paid"


def test_yoco_failed_webhook_marks_order_failed(
    client,
    test_session_factory,
    monkeypatch,
):
    _, order, checkout = prepare_yoco_checkout(
        client,
        test_session_factory,
        monkeypatch,
    )

    monkeypatch.setattr(
        yoco_routes,
        "verify_webhook_signature",
        lambda **kwargs: True,
    )

    event = make_webhook_event(
        checkout,
        order,
        event_type="payment.failed",
    )

    response = send_webhook(client, event)

    assert response.status_code == 200, response.text
    assert response.json()["processed"] is True
    assert response.json()["payment_status"] == "failed"
    assert response.json()["order_payment_status"] == "failed"

    with test_session_factory() as db:
        payment = db.get(Payment, checkout["payment_id"])
        saved_order = db.get(Order, order["id"])

        assert payment.status == "failed"
        assert saved_order.payment_status == "failed"


def test_yoco_webhook_rejects_invalid_signature(
    client,
    test_session_factory,
    monkeypatch,
):
    _, order, checkout = prepare_yoco_checkout(
        client,
        test_session_factory,
        monkeypatch,
    )

    monkeypatch.setattr(
        yoco_routes,
        "verify_webhook_signature",
        lambda **kwargs: False,
    )

    event = make_webhook_event(checkout, order)

    response = send_webhook(client, event)

    assert response.status_code == 401

    with test_session_factory() as db:
        payment = db.get(Payment, checkout["payment_id"])
        assert payment.status == "pending"


def test_yoco_webhook_rejects_incorrect_amount(
    client,
    test_session_factory,
    monkeypatch,
):
    _, order, checkout = prepare_yoco_checkout(
        client,
        test_session_factory,
        monkeypatch,
    )

    monkeypatch.setattr(
        yoco_routes,
        "verify_webhook_signature",
        lambda **kwargs: True,
    )

    event = make_webhook_event(
        checkout,
        order,
        amount=5000,
    )

    response = send_webhook(client, event)

    assert response.status_code == 400

    with test_session_factory() as db:
        payment = db.get(Payment, checkout["payment_id"])
        assert payment.status == "pending"


def test_yoco_webhook_rejects_wrong_checkout_reference(
    client,
    test_session_factory,
    monkeypatch,
):
    _, order, checkout = prepare_yoco_checkout(
        client,
        test_session_factory,
        monkeypatch,
    )

    monkeypatch.setattr(
        yoco_routes,
        "verify_webhook_signature",
        lambda **kwargs: True,
    )

    event = make_webhook_event(checkout, order)
    event["payload"]["metadata"]["checkoutId"] = (
        "different_checkout"
    )

    response = send_webhook(client, event)

    assert response.status_code == 503

    with test_session_factory() as db:
        payment = db.get(Payment, checkout["payment_id"])
        assert payment.status == "pending"


def test_duplicate_yoco_webhook_is_not_processed_twice(
    client,
    test_session_factory,
    monkeypatch,
):
    _, order, checkout = prepare_yoco_checkout(
        client,
        test_session_factory,
        monkeypatch,
    )

    monkeypatch.setattr(
        yoco_routes,
        "verify_webhook_signature",
        lambda **kwargs: True,
    )

    event = make_webhook_event(checkout, order)

    first = send_webhook(client, event)
    second = send_webhook(client, event)

    assert first.status_code == 200
    assert first.json()["processed"] is True

    assert second.status_code == 200
    assert second.json()["processed"] is False

    with test_session_factory() as db:
        payment = db.get(Payment, checkout["payment_id"])
        saved_order = db.get(Order, order["id"])

        assert payment.status == "successful"
        assert saved_order.payment_status == "paid"


def test_yoco_signature_verification_accepts_valid_signature(
    monkeypatch,
):
    secret_bytes = b"zq-yoco-test-secret"
    secret = "whsec_" + base64.b64encode(
        secret_bytes
    ).decode("utf-8")

    monkeypatch.setenv("YOCO_WEBHOOK_SECRET", secret)
    monkeypatch.setattr(
        yoco_service.time,
        "time",
        lambda: 1800000000,
    )

    webhook_id = "webhook-valid-test"
    timestamp = "1800000000"
    raw_body = b'{"type":"payment.succeeded"}'

    signed_content = (
        webhook_id.encode()
        + b"."
        + timestamp.encode()
        + b"."
        + raw_body
    )

    digest = hmac.new(
        secret_bytes,
        signed_content,
        hashlib.sha256,
    ).digest()

    signature = base64.b64encode(
        digest
    ).decode("utf-8")

    result = yoco_service.verify_webhook_signature(
        webhook_id=webhook_id,
        webhook_timestamp=timestamp,
        webhook_signature=f"v1,{signature}",
        raw_body=raw_body,
    )

    assert result is True

def test_yoco_signature_verification_rejects_tampered_body(
    monkeypatch,
):
    secret_bytes = b"zq-yoco-test-secret"
    secret = "whsec_" + base64.b64encode(
        secret_bytes
    ).decode("utf-8")

    monkeypatch.setenv("YOCO_WEBHOOK_SECRET", secret)
    monkeypatch.setattr(
        yoco_service.time,
        "time",
        lambda: 1800000000,
    )

    webhook_id = "webhook-tamper-test"
    timestamp = "1800000000"

    original_body = b'{"amount":10000}'
    tampered_body = b'{"amount":90000}'

    signed_content = (
        webhook_id.encode()
        + b"."
        + timestamp.encode()
        + b"."
        + original_body
    )

    digest = hmac.new(
        secret_bytes,
        signed_content,
        hashlib.sha256,
    ).digest()

    signature = base64.b64encode(
        digest
    ).decode("utf-8")

    result = yoco_service.verify_webhook_signature(
        webhook_id=webhook_id,
        webhook_timestamp=timestamp,
        webhook_signature=f"v1,{signature}",
        raw_body=tampered_body,
    )

    assert result is False

def test_yoco_signature_verification_rejects_old_timestamp(
    monkeypatch,
):
    secret_bytes = b"zq-yoco-test-secret"
    secret = "whsec_" + base64.b64encode(
        secret_bytes
    ).decode("utf-8")

    monkeypatch.setenv("YOCO_WEBHOOK_SECRET", secret)
    monkeypatch.setattr(
        yoco_service.time,
        "time",
        lambda: 1800000000,
    )

    result = yoco_service.verify_webhook_signature(
        webhook_id="webhook-old-test",
        webhook_timestamp="1799999000",
        webhook_signature="v1,invalid",
        raw_body=b'{"type":"payment.succeeded"}',
    )

    assert result is False

def test_yoco_amount_conversion():
    assert yoco_service.amount_to_cents(
        Decimal("100.00")
    ) == 10000

    assert yoco_service.amount_to_cents(
        Decimal("25.50")
    ) == 2550

def test_yoco_rejects_amount_below_minimum():
    import pytest

    with pytest.raises(ValueError):
        yoco_service.amount_to_cents(
            Decimal("1.99")
        )
