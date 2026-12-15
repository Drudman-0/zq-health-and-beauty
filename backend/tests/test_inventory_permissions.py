
from app.models.user import User
from app.models.catalog import (
    Category,
    Product,
    InventoryLocation,
)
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
            name="Inventory Test Category",
            slug="inventory-test-category",
            description="Inventory permission tests",
            is_active=True,
        )

        db.add(category)
        db.flush()

        product = Product(
            sku="INV-TEST-001",
            name="Inventory Test Product",
            slug="inventory-test-product",
            description="Inventory permission test product",
            price=100,
            currency_code="ZAR",
            category_id=category.id,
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


def create_location(client, headers, code):
    response = client.post(
        "/api/inventory/locations",
        json={
            "code": code,
            "name": f"Test Location {code}",
            "channel": "physical_store",
        },
        headers=headers,
    )

    assert response.status_code == 201

    return response.json()["id"]


def create_stock(client, headers, product_id, location_id):
    response = client.post(
        "/api/inventory/stock",
        json={
            "product_id": product_id,
            "location_id": location_id,
            "quantity_on_hand": 20,
            "reorder_level": 5,
            "reason": "Initial test stock",
        },
        headers=headers,
    )

    assert response.status_code == 201

    return response.json()["id"]


def test_unauthenticated_users_cannot_access_inventory(client):
    endpoints = [
        ("/api/inventory/locations", "get"),
        ("/api/inventory/stock", "get"),
        ("/api/inventory/movements", "get"),
    ]

    for endpoint, method in endpoints:
        response = getattr(client, method)(endpoint)
        assert response.status_code == 401


def test_admin_manager_and_inventory_staff_can_create_locations(
    client,
    test_session_factory,
):
    for role in ["admin", "manager", "inventory_staff"]:
        email = f"{role}-location@example.com"

        create_user(test_session_factory, email, role)
        headers = login_headers(client, email)

        response = client.post(
            "/api/inventory/locations",
            json={
                "code": f"{role.upper()}-LOC",
                "name": f"{role.title()} Test Location",
                "channel": "physical_store",
            },
            headers=headers,
        )

        assert response.status_code == 201


def test_sales_staff_can_view_inventory_but_cannot_create_locations(
    client,
    test_session_factory,
):
    create_user(
        test_session_factory,
        "sales-inventory@example.com",
        "sales_staff",
    )

    headers = login_headers(
        client,
        "sales-inventory@example.com",
    )

    locations_response = client.get(
        "/api/inventory/locations",
        headers=headers,
    )

    stock_response = client.get(
        "/api/inventory/stock",
        headers=headers,
    )

    create_response = client.post(
        "/api/inventory/locations",
        json={
            "code": "SALES-LOC",
            "name": "Sales Test Location",
            "channel": "physical_store",
        },
        headers=headers,
    )

    assert locations_response.status_code == 200
    assert stock_response.status_code == 200
    assert create_response.status_code == 403


def test_customer_cannot_access_inventory_endpoints(
    client,
    test_session_factory,
):
    create_user(
        test_session_factory,
        "customer-inventory@example.com",
        "customer",
    )

    headers = login_headers(
        client,
        "customer-inventory@example.com",
    )

    endpoints = [
        ("/api/inventory/locations", "get"),
        ("/api/inventory/stock", "get"),
        ("/api/inventory/movements", "get"),
    ]

    for endpoint, method in endpoints:
        response = getattr(client, method)(
            endpoint,
            headers=headers,
        )

        assert response.status_code == 403


def test_inventory_staff_can_create_and_adjust_stock(
    client,
    test_session_factory,
):
    create_user(
        test_session_factory,
        "inventory-manager@example.com",
        "inventory_staff",
    )

    headers = login_headers(
        client,
        "inventory-manager@example.com",
    )

    product_id = create_product(test_session_factory)

    location_id = create_location(
        client,
        headers,
        "INV-STOCK-LOC",
    )

    inventory_id = create_stock(
        client,
        headers,
        product_id,
        location_id,
    )

    adjustment_response = client.patch(
        f"/api/inventory/stock/{inventory_id}/adjust",
        json={
            "quantity_change": 5,
            "reason": "Test stock adjustment",
        },
        headers=headers,
    )

    assert adjustment_response.status_code == 200
    assert adjustment_response.json()["quantity_on_hand"] == 25


def test_sales_staff_cannot_adjust_stock(
    client,
    test_session_factory,
):
    create_user(
        test_session_factory,
        "sales-adjust@example.com",
        "sales_staff",
    )

    create_user(
        test_session_factory,
        "admin-create-stock@example.com",
        "admin",
    )

    admin_headers = login_headers(
        client,
        "admin-create-stock@example.com",
    )

    product_id = create_product(test_session_factory)

    location_id = create_location(
        client,
        admin_headers,
        "ADMIN-STOCK-LOC",
    )

    inventory_id = create_stock(
        client,
        admin_headers,
        product_id,
        location_id,
    )

    sales_headers = login_headers(
        client,
        "sales-adjust@example.com",
    )

    response = client.patch(
        f"/api/inventory/stock/{inventory_id}/adjust",
        json={
            "quantity_change": 10,
            "reason": "Unauthorized adjustment",
        },
        headers=sales_headers,
    )

    assert response.status_code == 403


def test_only_admin_can_reserve_and_release_stock(
    client,
    test_session_factory,
):
    create_user(
        test_session_factory,
        "admin-reservation@example.com",
        "admin",
    )

    create_user(
        test_session_factory,
        "manager-reservation@example.com",
        "manager",
    )

    create_user(
        test_session_factory,
        "inventory-reservation@example.com",
        "inventory_staff",
    )

    create_user(
        test_session_factory,
        "sales-reservation@example.com",
        "sales_staff",
    )

    admin_headers = login_headers(
        client,
        "admin-reservation@example.com",
    )

    manager_headers = login_headers(
        client,
        "manager-reservation@example.com",
    )

    inventory_headers = login_headers(
        client,
        "inventory-reservation@example.com",
    )

    sales_headers = login_headers(
        client,
        "sales-reservation@example.com",
    )

    product_id = create_product(test_session_factory)

    location_id = create_location(
        client,
        admin_headers,
        "RESERVE-LOC",
    )

    inventory_id = create_stock(
        client,
        admin_headers,
        product_id,
        location_id,
    )

    payload = {
        "quantity": 3,
        "reason": "Permission reservation test",
    }

    reserve_response = client.post(
        f"/api/inventory/stock/{inventory_id}/reserve",
        json=payload,
        headers=admin_headers,
    )

    assert reserve_response.status_code == 200
    assert reserve_response.json()["reserved_quantity"] == 3

    for headers in [
        manager_headers,
        inventory_headers,
        sales_headers,
    ]:
        reserve_response = client.post(
            f"/api/inventory/stock/{inventory_id}/reserve",
            json=payload,
            headers=headers,
        )

        release_response = client.post(
            f"/api/inventory/stock/{inventory_id}/release",
            json=payload,
            headers=headers,
        )

        assert reserve_response.status_code == 403
        assert release_response.status_code == 403

    release_response = client.post(
        f"/api/inventory/stock/{inventory_id}/release",
        json=payload,
        headers=admin_headers,
    )

    assert release_response.status_code == 200
    assert release_response.json()["reserved_quantity"] == 0


def test_sales_staff_cannot_view_inventory_movements(
    client,
    test_session_factory,
):
    create_user(
        test_session_factory,
        "sales-movements@example.com",
        "sales_staff",
    )

    headers = login_headers(
        client,
        "sales-movements@example.com",
    )

    response = client.get(
        "/api/inventory/movements",
        headers=headers,
    )

    assert response.status_code == 403


def test_inventory_staff_can_view_inventory_movements(
    client,
    test_session_factory,
):
    create_user(
        test_session_factory,
        "inventory-movements@example.com",
        "inventory_staff",
    )

    headers = login_headers(
        client,
        "inventory-movements@example.com",
    )

    response = client.get(
        "/api/inventory/movements",
        headers=headers,
    )

    assert response.status_code == 200
