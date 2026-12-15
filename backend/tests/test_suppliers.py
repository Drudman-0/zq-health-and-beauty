
from decimal import Decimal

from app.models.user import User
from app.models.catalog import Category, Product
from app.security import hash_password


TEST_PASSWORD = "SecureTestPass123!"


def create_user(test_session_factory, email: str, role: str):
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


def login_headers(client, email: str):
    response = client.post(
        "/api/auth/login",
        json={
            "email": email,
            "password": TEST_PASSWORD,
        },
    )

    assert response.status_code == 200

    token = response.json()["access_token"]

    return {"Authorization": f"Bearer {token}"}


def create_product(test_session_factory):
    db = test_session_factory()

    try:
        category = Category(
            name="Supplier Test Category",
            slug="supplier-test-category",
            is_active=True,
        )

        db.add(category)
        db.flush()

        product = Product(
            sku="SUPPLIER-TEST-001",
            name="Supplier Test Product",
            slug="supplier-test-product",
            description="Supplier relationship test",
            price=Decimal("100.00"),
            compare_at_price=None,
            currency_code="ZAR",
            category_id=category.id,
            brand_id=None,
            is_active=True,
            is_featured=False,
            track_inventory=True,
        )

        db.add(product)
        db.commit()
        db.refresh(product)

        return product.id

    finally:
        db.close()


def supplier_payload():
    return {
        "code": "SUP-TEST-001",
        "name": "Test Beauty Supplier",
        "contact_person": "Test Contact",
        "email": "supplier@example.com",
        "phone": "0123456789",
        "country_code": "ZA",
    }


def test_customer_cannot_create_supplier(
    client,
    test_session_factory,
):
    create_user(
        test_session_factory,
        "supplier-customer@example.com",
        "customer",
    )

    headers = login_headers(
        client,
        "supplier-customer@example.com",
    )

    response = client.post(
        "/api/suppliers",
        json=supplier_payload(),
        headers=headers,
    )

    assert response.status_code == 403


def test_admin_can_create_supplier(
    client,
    test_session_factory,
):
    create_user(
        test_session_factory,
        "supplier-admin@example.com",
        "admin",
    )

    headers = login_headers(
        client,
        "supplier-admin@example.com",
    )

    response = client.post(
        "/api/suppliers",
        json=supplier_payload(),
        headers=headers,
    )

    assert response.status_code == 201
    assert response.json()["code"] == "SUP-TEST-001"
    assert response.json()["name"] == "Test Beauty Supplier"
    assert response.json()["is_active"] is True


def test_admin_can_link_product_to_supplier(
    client,
    test_session_factory,
):
    create_user(
        test_session_factory,
        "supplier-link-admin@example.com",
        "admin",
    )

    headers = login_headers(
        client,
        "supplier-link-admin@example.com",
    )

    supplier_response = client.post(
        "/api/suppliers",
        json=supplier_payload(),
        headers=headers,
    )

    assert supplier_response.status_code == 201

    supplier_id = supplier_response.json()["id"]
    product_id = create_product(test_session_factory)

    link_response = client.post(
        f"/api/suppliers/{supplier_id}/products",
        json={
            "product_id": product_id,
            "supplier_sku": "SUP-PROD-001",
            "unit_cost": "45.50",
            "currency_code": "ZAR",
            "minimum_order_quantity": 5,
            "lead_time_days": 7,
            "is_preferred": True,
        },
        headers=headers,
    )

    assert link_response.status_code == 201
    assert link_response.json()["product_id"] == product_id
    assert link_response.json()["product"]["sku"] == "SUPPLIER-TEST-001"
    assert Decimal(str(link_response.json()["unit_cost"])) == Decimal("45.50")


def test_duplicate_supplier_product_link_is_rejected(
    client,
    test_session_factory,
):
    create_user(
        test_session_factory,
        "supplier-duplicate-admin@example.com",
        "admin",
    )

    headers = login_headers(
        client,
        "supplier-duplicate-admin@example.com",
    )

    supplier_response = client.post(
        "/api/suppliers",
        json=supplier_payload(),
        headers=headers,
    )

    supplier_id = supplier_response.json()["id"]
    product_id = create_product(test_session_factory)

    payload = {
        "product_id": product_id,
        "unit_cost": "45.50",
        "currency_code": "ZAR",
    }

    first_response = client.post(
        f"/api/suppliers/{supplier_id}/products",
        json=payload,
        headers=headers,
    )

    second_response = client.post(
        f"/api/suppliers/{supplier_id}/products",
        json=payload,
        headers=headers,
    )

    assert first_response.status_code == 201
    assert second_response.status_code == 409
