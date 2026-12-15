
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models.user import User
from app.models.catalog import (
    Category,
    Product,
    InventoryLocation,
    InventoryLevel,
)
from app.models.suppliers import Supplier, SupplierProduct
from app.models.purchase_order import (
    PurchaseOrder,
    GoodsReceipt,
)
from app.models.inventory_movement import InventoryMovement
from app.routes.auth import hash_password


TEST_PASSWORD = "SecureTestPass123!"


def create_user(
    test_session_factory,
    email="purchase-order-admin@example.com",
    role="admin",
):
    db = test_session_factory()

    try:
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

    finally:
        db.close()


def login_headers(client: TestClient, email: str):
    response = client.post(
        "/api/auth/login",
        json={
            "email": email,
            "password": TEST_PASSWORD,
        },
    )

    assert response.status_code == 200, response.text

    token = response.json()["access_token"]

    return {
        "Authorization": f"Bearer {token}",
    }


def create_purchase_order_context(
    client,
    test_session_factory,
    minimum_order_quantity=2,
    supplier_currency="ZAR",
    unit_cost=Decimal("45.50"),
):
    admin_email = "purchase-order-admin@example.com"

    create_user(
        test_session_factory,
        admin_email,
        "admin",
    )

    headers = login_headers(client, admin_email)

    with test_session_factory() as db:
        category = Category(
            name="Purchase Order Test Category",
            slug="purchase-order-test-category",
        )

        db.add(category)
        db.flush()

        product = Product(
            sku="PO-TEST-001",
            name="Purchase Order Test Product",
            slug="purchase-order-test-product",
            description="Product used for purchase order tests.",
            price=Decimal("100.00"),
            currency_code="ZAR",
            category_id=category.id,
            is_active=True,
            is_featured=False,
            track_inventory=True,
        )

        db.add(product)
        db.flush()

        supplier = Supplier(
            code="PO-SUP-TEST-001",
            name="Purchase Order Test Supplier",
            country_code="ZA",
            is_active=True,
        )

        db.add(supplier)
        db.flush()

        supplier_product = SupplierProduct(
            supplier_id=supplier.id,
            product_id=product.id,
            supplier_sku="PO-SUP-PRODUCT-001",
            unit_cost=unit_cost,
            currency_code=supplier_currency,
            minimum_order_quantity=minimum_order_quantity,
            lead_time_days=7,
            is_preferred=True,
        )

        location = InventoryLocation(
            code="PO-TEST-STORE",
            name="Purchase Order Test Store",
            channel="physical_store",
            is_active=True,
        )

        db.add_all([
            supplier_product,
            location,
        ])

        db.commit()

        context = {
            "supplier_id": supplier.id,
            "product_id": product.id,
            "location_id": location.id,
        }

    context["headers"] = headers

    return context


def create_purchase_order(
    client,
    context,
    quantity=5,
):
    response = client.post(
        "/api/purchase-orders",
        headers=context["headers"],
        json={
            "supplier_id": context["supplier_id"],
            "inventory_location_id": context["location_id"],
            "currency_code": "ZAR",
            "notes": "Automated purchase order test.",
            "items": [
                {
                    "product_id": context["product_id"],
                    "quantity_ordered": quantity,
                }
            ],
        },
    )

    return response


def test_customer_cannot_manage_purchase_orders(
    client,
    test_session_factory,
):
    context = create_purchase_order_context(
        client,
        test_session_factory,
    )

    customer_email = "purchase-order-customer@example.com"

    create_user(
        test_session_factory,
        customer_email,
        "customer",
    )

    customer_headers = login_headers(
        client,
        customer_email,
    )

    response = client.post(
        "/api/purchase-orders",
        headers=customer_headers,
        json={
            "supplier_id": context["supplier_id"],
            "inventory_location_id": context["location_id"],
            "currency_code": "ZAR",
            "items": [
                {
                    "product_id": context["product_id"],
                    "quantity_ordered": 5,
                }
            ],
        },
    )

    assert response.status_code == 403


def test_admin_can_create_purchase_order(
    client,
    test_session_factory,
):
    context = create_purchase_order_context(
        client,
        test_session_factory,
    )

    response = create_purchase_order(
        client,
        context,
        quantity=5,
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["status"] == "draft"
    assert data["order_number"].startswith("PO-")
    assert data["currency_code"] == "ZAR"
    assert Decimal(str(data["subtotal"])) == Decimal("227.50")
    assert Decimal(str(data["total_amount"])) == Decimal("227.50")
    assert len(data["items"]) == 1

    assert data["items"][0]["product_id"] == context["product_id"]
    assert data["items"][0]["quantity_ordered"] == 5
    assert data["items"][0]["quantity_received"] == 0


def test_purchase_order_rejects_quantity_below_supplier_minimum(
    client,
    test_session_factory,
):
    context = create_purchase_order_context(
        client,
        test_session_factory,
        minimum_order_quantity=5,
    )

    response = create_purchase_order(
        client,
        context,
        quantity=3,
    )

    assert response.status_code == 422
    assert "minimum order quantity" in response.json()["detail"].lower()


def test_purchase_order_rejects_supplier_currency_mismatch(
    client,
    test_session_factory,
):
    context = create_purchase_order_context(
        client,
        test_session_factory,
        supplier_currency="USD",
    )

    response = create_purchase_order(
        client,
        context,
        quantity=5,
    )

    assert response.status_code == 422
    assert "currency" in response.json()["detail"].lower()


def test_purchase_order_can_be_submitted_and_cancelled(
    client,
    test_session_factory,
):
    context = create_purchase_order_context(
        client,
        test_session_factory,
    )

    create_response = create_purchase_order(
        client,
        context,
        quantity=5,
    )

    assert create_response.status_code == 201, create_response.text

    purchase_order_id = create_response.json()["id"]

    update_response = client.patch(
        f"/api/purchase-orders/{purchase_order_id}",
        headers=context["headers"],
        json={
            "notes": "Updated test purchase order notes.",
        },
    )

    assert update_response.status_code == 200, update_response.text
    assert update_response.json()["notes"] == "Updated test purchase order notes."

    submit_response = client.post(
        f"/api/purchase-orders/{purchase_order_id}/submit",
        headers=context["headers"],
    )

    assert submit_response.status_code == 200, submit_response.text
    assert submit_response.json()["status"] == "submitted"
    assert submit_response.json()["ordered_at"] is not None

    edit_submitted_response = client.patch(
        f"/api/purchase-orders/{purchase_order_id}",
        headers=context["headers"],
        json={
            "notes": "This edit should be rejected.",
        },
    )

    assert edit_submitted_response.status_code == 409

    cancel_response = client.post(
        f"/api/purchase-orders/{purchase_order_id}/cancel",
        headers=context["headers"],
    )

    assert cancel_response.status_code == 200, cancel_response.text
    assert cancel_response.json()["status"] == "cancelled"


def test_purchase_order_receipts_update_inventory_and_record_movements(
    client,
    test_session_factory,
):
    context = create_purchase_order_context(
        client,
        test_session_factory,
    )

    create_response = create_purchase_order(
        client,
        context,
        quantity=5,
    )

    assert create_response.status_code == 201, create_response.text

    purchase_order = create_response.json()
    purchase_order_id = purchase_order["id"]
    purchase_order_item_id = purchase_order["items"][0]["id"]

    submit_response = client.post(
        f"/api/purchase-orders/{purchase_order_id}/submit",
        headers=context["headers"],
    )

    assert submit_response.status_code == 200
    assert submit_response.json()["status"] == "submitted"

    # First delivery: receive three of the five ordered units.
    first_receipt = client.post(
        f"/api/purchase-orders/{purchase_order_id}/receipts",
        headers=context["headers"],
        json={
            "receipt_number": "PO-TEST-RECEIPT-001",
            "delivery_reference": "DELIVERY-001",
            "notes": "First partial delivery.",
            "items": [
                {
                    "purchase_order_item_id": purchase_order_item_id,
                    "quantity_received": 3,
                }
            ],
        },
    )

    assert first_receipt.status_code == 201, first_receipt.text
    assert len(first_receipt.json()["items"]) == 1

    detail_response = client.get(
        f"/api/purchase-orders/{purchase_order_id}",
        headers=context["headers"],
    )

    assert detail_response.status_code == 200
    assert detail_response.json()["status"] == "partially_received"
    assert detail_response.json()["items"][0]["quantity_received"] == 3

    with test_session_factory() as db:
        inventory_level = db.scalar(
            select(InventoryLevel).where(
                InventoryLevel.product_id == context["product_id"],
                InventoryLevel.location_id == context["location_id"],
            )
        )

        assert inventory_level is not None
        assert inventory_level.quantity_on_hand == 3

    # Attempt to receive three more, although only two remain.
    over_receipt = client.post(
        f"/api/purchase-orders/{purchase_order_id}/receipts",
        headers=context["headers"],
        json={
            "receipt_number": "PO-TEST-RECEIPT-OVER",
            "items": [
                {
                    "purchase_order_item_id": purchase_order_item_id,
                    "quantity_received": 3,
                }
            ],
        },
    )

    assert over_receipt.status_code == 422

    # The rejected receipt must not change inventory.
    with test_session_factory() as db:
        inventory_level = db.scalar(
            select(InventoryLevel).where(
                InventoryLevel.product_id == context["product_id"],
                InventoryLevel.location_id == context["location_id"],
            )
        )

        assert inventory_level.quantity_on_hand == 3

    # Second delivery: receive the remaining two units.
    second_receipt = client.post(
        f"/api/purchase-orders/{purchase_order_id}/receipts",
        headers=context["headers"],
        json={
            "receipt_number": "PO-TEST-RECEIPT-002",
            "delivery_reference": "DELIVERY-002",
            "notes": "Final delivery.",
            "items": [
                {
                    "purchase_order_item_id": purchase_order_item_id,
                    "quantity_received": 2,
                }
            ],
        },
    )

    assert second_receipt.status_code == 201, second_receipt.text

    final_detail = client.get(
        f"/api/purchase-orders/{purchase_order_id}",
        headers=context["headers"],
    )

    assert final_detail.status_code == 200
    assert final_detail.json()["status"] == "received"
    assert final_detail.json()["items"][0]["quantity_received"] == 5

    with test_session_factory() as db:
        inventory_level = db.scalar(
            select(InventoryLevel).where(
                InventoryLevel.product_id == context["product_id"],
                InventoryLevel.location_id == context["location_id"],
            )
        )

        assert inventory_level.quantity_on_hand == 5

        movements = db.scalars(
            select(InventoryMovement).where(
                InventoryMovement.purchase_order_id == purchase_order_id,
            )
        ).all()

        assert len(movements) == 2

        assert all(
            movement.movement_type == "purchase_receipt"
            for movement in movements
        )

        assert all(
            movement.goods_receipt_id is not None
            for movement in movements
        )

        assert sum(
            movement.quantity_change
            for movement in movements
        ) == 5

        receipts = db.scalars(
            select(GoodsReceipt).where(
                GoodsReceipt.purchase_order_id == purchase_order_id,
            )
        ).all()

        assert len(receipts) == 2

    receipts_response = client.get(
        f"/api/purchase-orders/{purchase_order_id}/receipts",
        headers=context["headers"],
    )

    assert receipts_response.status_code == 200
    assert len(receipts_response.json()) == 2


def test_cancelled_purchase_order_cannot_receive_goods(
    client,
    test_session_factory,
):
    context = create_purchase_order_context(
        client,
        test_session_factory,
    )

    create_response = create_purchase_order(
        client,
        context,
        quantity=5,
    )

    assert create_response.status_code == 201

    purchase_order = create_response.json()
    purchase_order_id = purchase_order["id"]
    purchase_order_item_id = purchase_order["items"][0]["id"]

    cancel_response = client.post(
        f"/api/purchase-orders/{purchase_order_id}/cancel",
        headers=context["headers"],
    )

    assert cancel_response.status_code == 200
    assert cancel_response.json()["status"] == "cancelled"

    receipt_response = client.post(
        f"/api/purchase-orders/{purchase_order_id}/receipts",
        headers=context["headers"],
        json={
            "receipt_number": "PO-TEST-CANCELLED-RECEIPT",
            "items": [
                {
                    "purchase_order_item_id": purchase_order_item_id,
                    "quantity_received": 1,
                }
            ],
        },
    )

    assert receipt_response.status_code == 409


def test_purchase_order_list_filters_and_invalid_status(
    client,
    test_session_factory,
):
    context = create_purchase_order_context(
        client,
        test_session_factory,
    )

    create_response = create_purchase_order(
        client,
        context,
        quantity=5,
    )

    assert create_response.status_code == 201

    list_response = client.get(
        "/api/purchase-orders?status=draft",
        headers=context["headers"],
    )

    assert list_response.status_code == 200
    assert len(list_response.json()) == 1
    assert list_response.json()[0]["status"] == "draft"

    invalid_filter = client.get(
        "/api/purchase-orders?status=unknown",
        headers=context["headers"],
    )

    assert invalid_filter.status_code == 422
