from app.routes import payments as payments_routes

from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models.catalog import (
    Category,
    Product,
    InventoryLocation,
    InventoryLevel,
)
from app.models.order import Order
from app.models.payment import Payment, Refund
from app.models.user import User
from app.routes.auth import hash_password


TEST_PASSWORD = "SecureTestPass123!"


def create_user(
    test_session_factory,
    email: str,
    role: str,
):
    with test_session_factory() as db:
        user = User(
            email=email,
            password_hash=hash_password(TEST_PASSWORD),
            role=role,
            account_status="active",
            is_email_verified=False,
        )

        db.add(user)
        db.commit()
        db.refresh(user)

        return user.id


def login_headers(client: TestClient, email: str):
    response = client.post(
        "/api/auth/login",
        json={
            "email": email,
            "password": TEST_PASSWORD,
        },
    )

    assert response.status_code == 200, response.text

    return {
        "Authorization": f"Bearer {response.json()['access_token']}"
    }


def create_payment_context(client, test_session_factory):
    admin_email = "payments-admin@example.com"
    customer_email = "payments-customer@example.com"

    create_user(test_session_factory, admin_email, "admin")
    customer_id = create_user(
        test_session_factory,
        customer_email,
        "customer",
    )

    admin_headers = login_headers(client, admin_email)
    customer_headers = login_headers(client, customer_email)

    with test_session_factory() as db:
        category = Category(
            name="Payment Test Category",
            slug="payment-test-category",
            is_active=True,
        )

        db.add(category)
        db.flush()

        product = Product(
            sku="PAY-TEST-001",
            name="Payment Test Product",
            slug="payment-test-product",
            description="Product for payment tests",
            price=Decimal("100.00"),
            compare_at_price=None,
            currency_code="ZAR",
            category_id=category.id,
            brand_id=None,
            is_active=True,
            is_featured=False,
            track_inventory=True,
        )

        online_location = InventoryLocation(
            code="PAY-ONLINE-TEST",
            name="Payment Online Test Location",
            channel="online_store",
            is_active=True,
        )

        store_location = InventoryLocation(
            code="PAY-STORE-TEST",
            name="Payment Physical Store Test Location",
            channel="physical_store",
            is_active=True,
        )

        db.add_all([
            product,
            online_location,
            store_location,
        ])

        db.flush()

        db.add_all([
            InventoryLevel(
                product_id=product.id,
                location_id=online_location.id,
                quantity_on_hand=50,
                reserved_quantity=0,
                reorder_level=5,
            ),
            InventoryLevel(
                product_id=product.id,
                location_id=store_location.id,
                quantity_on_hand=50,
                reserved_quantity=0,
                reorder_level=5,
            ),
        ])

        db.commit()

        context = {
            "product_id": product.id,
            "online_location_id": online_location.id,
            "store_location_id": store_location.id,
            "customer_id": customer_id,
            "admin_headers": admin_headers,
            "customer_headers": customer_headers,
        }

    return context


def create_order(
    client,
    context,
    source="online",
    quantity=1,
):
    is_online = source == "online"

    headers = (
        context["customer_headers"]
        if is_online
        else context["admin_headers"]
    )

    location_id = (
        context["online_location_id"]
        if is_online
        else context["store_location_id"]
    )

    payload = {
        "source": source,
        "fulfillment_method": "collection",
        "customer_name": "Payment Test Customer",
        "customer_email": "payments-customer@example.com",
        "customer_phone": "0712345678",
        "items": [
            {
                "product_id": context["product_id"],
                "inventory_location_id": location_id,
                "quantity": quantity,
            }
        ],
    }

    endpoint = (
        "/api/orders"
        if is_online
        else "/api/orders/store"
    )

    response = client.post(
        endpoint,
        headers=headers,
        json=payload,
    )

    assert response.status_code == 201, response.text

    return response.json()


def create_payment(
    client,
    order_id,
    headers,
    amount="100.00",
    method="online",
):
    return client.post(
        f"/api/payments/orders/{order_id}",
        headers=headers,
        json={
            "payment_method": method,
            "amount": amount,
            "provider_name": "Test Provider" if method == "online" else None,
            "transaction_reference": None,
            "notes": "Automated payment test.",
        },
    )


def verify_payment(
    client,
    payment_id,
    headers,
    payment_status="successful",
):
    return client.post(
        f"/api/payments/{payment_id}/verify",
        headers=headers,
        json={
            "status": payment_status,
            "notes": "Payment independently checked for test.",
        },
    )


def test_customer_can_create_online_payment(
    client,
    test_session_factory,
):
    context = create_payment_context(client, test_session_factory)
    order = create_order(client, context)

    response = create_payment(
        client,
        order["id"],
        context["customer_headers"],
    )

    assert response.status_code == 201, response.text

    payment = response.json()

    assert payment["order_id"] == order["id"]
    assert payment["payment_method"] == "online"
    assert payment["status"] == "pending"
    assert Decimal(str(payment["amount"])) == Decimal("100.00")
    assert payment["recorded_by_user_id"] == context["customer_id"]

    with test_session_factory() as db:
        saved_order = db.get(Order, order["id"])
        assert saved_order.payment_status == "pending"


def test_payment_verification_requires_staff(
    client,
    test_session_factory,
):
    context = create_payment_context(client, test_session_factory)
    order = create_order(client, context)

    payment_response = create_payment(
        client,
        order["id"],
        context["customer_headers"],
    )

    assert payment_response.status_code == 201

    payment_id = payment_response.json()["id"]

    customer_attempt = verify_payment(
        client,
        payment_id,
        context["customer_headers"],
    )

    assert customer_attempt.status_code == 403

    admin_response = verify_payment(
        client,
        payment_id,
        context["admin_headers"],
    )

    assert admin_response.status_code == 200, admin_response.text

    verified = admin_response.json()

    assert verified["status"] == "successful"
    assert verified["verified_by_user_id"] is not None
    assert verified["verified_at"] is not None

    with test_session_factory() as db:
        saved_order = db.get(Order, order["id"])
        assert saved_order.payment_status == "paid"


def test_partial_payments_update_order_balance_correctly(
    client,
    test_session_factory,
):
    context = create_payment_context(client, test_session_factory)
    order = create_order(client, context)

    first_payment = create_payment(
        client,
        order["id"],
        context["customer_headers"],
        amount="40.00",
    )

    assert first_payment.status_code == 201, first_payment.text

    first_verification = verify_payment(
        client,
        first_payment.json()["id"],
        context["admin_headers"],
    )

    assert first_verification.status_code == 200

    with test_session_factory() as db:
        saved_order = db.get(Order, order["id"])
        assert saved_order.payment_status == "partially_paid"

    second_payment = create_payment(
        client,
        order["id"],
        context["customer_headers"],
        amount="60.00",
    )

    assert second_payment.status_code == 201, second_payment.text

    second_verification = verify_payment(
        client,
        second_payment.json()["id"],
        context["admin_headers"],
    )

    assert second_verification.status_code == 200

    with test_session_factory() as db:
        saved_order = db.get(Order, order["id"])
        assert saved_order.payment_status == "paid"


def test_payment_system_rejects_overpayment(
    client,
    test_session_factory,
):
    context = create_payment_context(client, test_session_factory)
    order = create_order(client, context)

    first_payment = create_payment(
        client,
        order["id"],
        context["customer_headers"],
        amount="70.00",
    )

    assert first_payment.status_code == 201

    excessive_payment = create_payment(
        client,
        order["id"],
        context["customer_headers"],
        amount="40.00",
    )

    assert excessive_payment.status_code == 409

    with test_session_factory() as db:
        payments = db.scalars(
            select(Payment).where(
                Payment.order_id == order["id"]
            )
        ).all()

        assert len(payments) == 1
        assert Decimal(str(payments[0].amount)) == Decimal("70.00")


def test_payment_history_is_available_to_order_owner(
    client,
    test_session_factory,
):
    context = create_payment_context(client, test_session_factory)
    order = create_order(client, context)

    payment_response = create_payment(
        client,
        order["id"],
        context["customer_headers"],
    )

    assert payment_response.status_code == 201

    history = client.get(
        f"/api/payments/orders/{order['id']}",
        headers=context["customer_headers"],
    )

    assert history.status_code == 200, history.text

    data = history.json()

    assert data["order_id"] == order["id"]
    assert data["payment_status"] == "pending"
    assert len(data["payments"]) == 1
    assert data["refunds"] == []


def test_customer_cannot_access_another_customers_payment_history(
    client,
    test_session_factory,
):
    context = create_payment_context(client, test_session_factory)
    order = create_order(client, context)

    payment_response = create_payment(
        client,
        order["id"],
        context["customer_headers"],
    )

    assert payment_response.status_code == 201

    other_email = "another-payment-customer@example.com"

    create_user(
        test_session_factory,
        other_email,
        "customer",
    )

    other_headers = login_headers(client, other_email)

    history = client.get(
        f"/api/payments/orders/{order['id']}",
        headers=other_headers,
    )

    assert history.status_code == 404


def test_cash_payment_is_available_for_physical_store_orders(
    client,
    test_session_factory,
):
    context = create_payment_context(client, test_session_factory)

    order = create_order(
        client,
        context,
        source="physical_store",
    )

    response = create_payment(
        client,
        order["id"],
        context["admin_headers"],
        method="cash",
    )

    assert response.status_code == 201, response.text
    assert response.json()["payment_method"] == "cash"
    assert response.json()["status"] == "pending"


def test_customer_cannot_create_cash_payment(
    client,
    test_session_factory,
):
    context = create_payment_context(client, test_session_factory)
    order = create_order(client, context)

    response = create_payment(
        client,
        order["id"],
        context["customer_headers"],
        method="cash",
    )

    assert response.status_code == 403


def test_refunds_cannot_exceed_successful_payment(
    client,
    test_session_factory,
):
    context = create_payment_context(client, test_session_factory)
    order = create_order(client, context)

    payment_response = create_payment(
        client,
        order["id"],
        context["customer_headers"],
    )

    assert payment_response.status_code == 201

    payment_id = payment_response.json()["id"]

    verification = verify_payment(
        client,
        payment_id,
        context["admin_headers"],
    )

    assert verification.status_code == 200

    excessive_refund = client.post(
        f"/api/payments/{payment_id}/refunds",
        headers=context["admin_headers"],
        json={
            "amount": "110.00",
            "reason": "Excessive refund test",
        },
    )

    assert excessive_refund.status_code == 409

    valid_refund = client.post(
        f"/api/payments/{payment_id}/refunds",
        headers=context["admin_headers"],
        json={
            "amount": "40.00",
            "reason": "Partial refund test",
        },
    )

    assert valid_refund.status_code == 201, valid_refund.text

    refund = valid_refund.json()

    assert refund["status"] == "pending"
    assert Decimal(str(refund["amount"])) == Decimal("40.00")

    processed = client.post(
        f"/api/payments/refunds/{refund['id']}/process",
        headers=context["admin_headers"],
        json={
            "status": "successful",
            "provider_reference": "REFUND-TEST-001",
        },
    )

    assert processed.status_code == 200, processed.text
    assert processed.json()["status"] == "successful"

    with test_session_factory() as db:
        saved_order = db.get(Order, order["id"])
        assert saved_order.payment_status == "partially_refunded"


def test_full_refund_updates_order_payment_status(
    client,
    test_session_factory,
):
    context = create_payment_context(client, test_session_factory)
    order = create_order(client, context)

    payment_response = create_payment(
        client,
        order["id"],
        context["customer_headers"],
    )

    assert payment_response.status_code == 201

    payment_id = payment_response.json()["id"]

    verification = verify_payment(
        client,
        payment_id,
        context["admin_headers"],
    )

    assert verification.status_code == 200

    refund_response = client.post(
        f"/api/payments/{payment_id}/refunds",
        headers=context["admin_headers"],
        json={
            "amount": "100.00",
            "reason": "Full refund test",
        },
    )

    assert refund_response.status_code == 201

    refund_id = refund_response.json()["id"]

    process_response = client.post(
        f"/api/payments/refunds/{refund_id}/process",
        headers=context["admin_headers"],
        json={
            "status": "successful",
            "provider_reference": "REFUND-FULL-001",
        },
    )

    assert process_response.status_code == 200

    with test_session_factory() as db:
        saved_order = db.get(Order, order["id"])
        assert saved_order.payment_status == "refunded"

        saved_payment = db.get(Payment, payment_id)
        saved_refund = db.get(Refund, refund_id)

        assert saved_payment.status == "successful"
        assert saved_refund.status == "successful"


def test_payment_cannot_be_verified_twice(
    client,
    test_session_factory,
):
    context = create_payment_context(client, test_session_factory)
    order = create_order(client, context)

    payment_response = create_payment(
        client,
        order["id"],
        context["customer_headers"],
    )

    assert payment_response.status_code == 201

    payment_id = payment_response.json()["id"]

    first = verify_payment(
        client,
        payment_id,
        context["admin_headers"],
    )

    assert first.status_code == 200

    second = verify_payment(
        client,
        payment_id,
        context["admin_headers"],
    )

    assert second.status_code == 409



def test_yoco_refund_cannot_be_processed_manually(
    client,
    test_session_factory,
    monkeypatch,
):
    context = create_payment_context(client, test_session_factory)
    order = create_order(client, context)

    # Simulate live mode without using real Yoco credentials.
    monkeypatch.setattr(
        payments_routes,
        "get_yoco_mode",
        lambda: "live",
    )

    # Mock the Yoco API so no real refund request is sent.
    async def fake_create_yoco_refund(
        *,
        checkout_id,
        refund_id,
        amount,
    ):
        return {
            "id": checkout_id,
            "refundId": f"yoco-test-refund-{refund_id}",
            "status": "pending",
        }

    monkeypatch.setattr(
        payments_routes,
        "create_yoco_refund",
        fake_create_yoco_refund,
    )

    # Create a successful Yoco payment for this isolated test.
    with test_session_factory() as db:
        payment = Payment(
            order_id=order["id"],
            payment_method="online",
            status="successful",
            amount=Decimal("100.00"),
            currency_code="ZAR",
            provider_name="yoco",
            transaction_reference="yoco_test_checkout_refund",
        )

        db.add(payment)

        saved_order = db.get(Order, order["id"])
        saved_order.payment_status = "paid"

        db.commit()
        db.refresh(payment)
        payment_id = payment.id

    refund_response = client.post(
        f"/api/payments/{payment_id}/refunds",
        headers=context["admin_headers"],
        json={
            "amount": "40.00",
            "reason": "Yoco refund protection test",
        },
    )

    assert refund_response.status_code == 201, refund_response.text

    refund_id = refund_response.json()["id"]

    assert refund_response.json()["status"] == "pending"
    assert refund_response.json()["provider_reference"] == (
        f"yoco-test-refund-{refund_id}"
    )

    # Staff must not manually mark a Yoco refund successful.
    process_response = client.post(
        f"/api/payments/refunds/{refund_id}/process",
        headers=context["admin_headers"],
        json={
            "status": "successful",
            "provider_reference": "MANUAL-YOCO-REFUND-001",
        },
    )

    assert process_response.status_code == 409
    assert "verified Yoco webhook" in process_response.json()["detail"]

    # Confirm the refund remains pending.
    with test_session_factory() as db:
        saved_refund = db.get(Refund, refund_id)
        saved_order = db.get(Order, order["id"])

        assert saved_refund.status == "pending"
        assert saved_refund.provider_reference == (
            f"yoco-test-refund-{refund_id}"
        )
        assert saved_order.payment_status == "paid"
