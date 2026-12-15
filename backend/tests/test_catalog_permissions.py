from decimal import Decimal

from app.models.user import User
from app.models.catalog import Category, Brand, Product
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


def create_category(test_session_factory):
    db = test_session_factory()

    try:
        category = Category(
            name="Test Skincare",
            slug="test-skincare",
            description="Test category",
            is_active=True,
        )

        db.add(category)
        db.commit()
        db.refresh(category)

        return category.id
    finally:
        db.close()


def create_product(
    test_session_factory,
    category_id: int,
    sku: str,
    slug: str,
    is_active: bool,
):
    db = test_session_factory()

    try:
        product = Product(
            sku=sku,
            name=f"Test Product {sku}",
            slug=slug,
            description="Test product",
            price=Decimal("100.00"),
            compare_at_price=None,
            currency_code="ZAR",
            category_id=category_id,
            brand_id=None,
            is_active=is_active,
            is_featured=False,
            track_inventory=True,
        )

        db.add(product)
        db.commit()
        db.refresh(product)

        return product.id
    finally:
        db.close()


def manager_product_payload(category_id: int):
    return {
        "sku": "MGR-TEST-001",
        "name": "Manager Test Product",
        "slug": "manager-test-product",
        "description": "Created by a manager",
        "currency_code": "ZAR",
        "category_id": category_id,
        "is_featured": False,
        "track_inventory": True,
    }


def test_customer_inventory_and_sales_staff_cannot_create_products(
    client,
    test_session_factory,
):
    category_id = create_category(test_session_factory)

    roles = ["customer", "inventory_staff", "sales_staff"]

    for role in roles:
        email = f"{role}@example.com"

        create_user(test_session_factory, email, role)

        headers = login_headers(client, email)

        response = client.post(
            "/api/catalog/products",
            json=manager_product_payload(category_id),
            headers=headers,
        )

        assert response.status_code == 403


def test_manager_can_create_inactive_unpriced_product(
    client,
    test_session_factory,
):
    category_id = create_category(test_session_factory)

    create_user(
        test_session_factory,
        "manager@example.com",
        "manager",
    )

    headers = login_headers(client, "manager@example.com")

    response = client.post(
        "/api/catalog/products",
        json=manager_product_payload(category_id),
        headers=headers,
    )

    assert response.status_code == 201

    product = response.json()

    assert product["name"] == "Manager Test Product"
    assert product["is_active"] is False
    assert Decimal(str(product["price"])) == Decimal("0.00")
    assert product["compare_at_price"] is None

    product_id = product["id"]

    # Manager can update ordinary product information.
    update_response = client.patch(
        f"/api/catalog/products/{product_id}",
        json={"description": "Updated by manager"},
        headers=headers,
    )

    assert update_response.status_code == 200
    assert update_response.json()["description"] == "Updated by manager"

    # Manager cannot change the selling price.
    price_response = client.patch(
        f"/api/catalog/products/{product_id}",
        json={"price": "150.00"},
        headers=headers,
    )

    assert price_response.status_code == 403

    # Manager cannot activate the product.
    activation_response = client.patch(
        f"/api/catalog/products/{product_id}",
        json={"is_active": True},
        headers=headers,
    )

    assert activation_response.status_code == 403


def test_manager_cannot_submit_price_during_product_creation(
    client,
    test_session_factory,
):
    category_id = create_category(test_session_factory)

    create_user(
        test_session_factory,
        "manager-price@example.com",
        "manager",
    )

    headers = login_headers(client, "manager-price@example.com")

    payload = manager_product_payload(category_id)
    payload["price"] = "200.00"

    response = client.post(
        "/api/catalog/products",
        json=payload,
        headers=headers,
    )

    assert response.status_code == 403


def test_admin_can_create_and_update_product_price(
    client,
    test_session_factory,
):
    category_id = create_category(test_session_factory)

    create_user(
        test_session_factory,
        "admin@example.com",
        "admin",
    )

    headers = login_headers(client, "admin@example.com")

    payload = {
        "sku": "ADMIN-TEST-001",
        "name": "Administrator Test Product",
        "slug": "administrator-test-product",
        "description": "Created by administrator",
        "price": "100.00",
        "compare_at_price": "150.00",
        "currency_code": "ZAR",
        "category_id": category_id,
        "is_active": True,
        "is_featured": True,
        "track_inventory": True,
    }

    create_response = client.post(
        "/api/catalog/products",
        json=payload,
        headers=headers,
    )

    assert create_response.status_code == 201

    product_id = create_response.json()["id"]

    assert create_response.json()["is_active"] is True

    update_response = client.patch(
        f"/api/catalog/products/{product_id}",
        json={"price": "125.00"},
        headers=headers,
    )

    assert update_response.status_code == 200

    assert (
        Decimal(str(update_response.json()["price"]))
        == Decimal("125.00")
    )


def test_public_users_only_see_active_products(
    client,
    test_session_factory,
):
    category_id = create_category(test_session_factory)

    active_id = create_product(
        test_session_factory,
        category_id,
        "PUBLIC-ACTIVE-001",
        "public-active-product",
        True,
    )

    inactive_id = create_product(
        test_session_factory,
        category_id,
        "PUBLIC-INACTIVE-001",
        "public-inactive-product",
        False,
    )

    list_response = client.get("/api/catalog/products")

    assert list_response.status_code == 200

    product_ids = [
        product["id"]
        for product in list_response.json()
    ]

    assert active_id in product_ids
    assert inactive_id not in product_ids

    active_detail = client.get(
        f"/api/catalog/products/{active_id}"
    )

    assert active_detail.status_code == 200

    inactive_detail = client.get(
        f"/api/catalog/products/{inactive_id}"
    )

    assert inactive_detail.status_code == 404


def test_inactive_categories_and_brands_are_manager_only(
    client,
    test_session_factory,
):
    db = test_session_factory()

    try:
        inactive_category = Category(
            name="Inactive Test Category",
            slug="inactive-test-category",
            is_active=False,
        )

        inactive_brand = Brand(
            name="Inactive Test Brand",
            slug="inactive-test-brand",
            is_active=False,
        )

        db.add_all([inactive_category, inactive_brand])
        db.commit()

        category_id = inactive_category.id
        brand_id = inactive_brand.id
    finally:
        db.close()

    # Public category and brand lists exclude inactive records.
    public_categories = client.get("/api/catalog/categories")
    public_brands = client.get("/api/catalog/brands")

    assert public_categories.status_code == 200
    assert public_brands.status_code == 200

    assert category_id not in [
        item["id"] for item in public_categories.json()
    ]

    assert brand_id not in [
        item["id"] for item in public_brands.json()
    ]

    # Management endpoints require authentication.
    assert (
        client.get("/api/catalog/categories/manage").status_code
        == 401
    )

    assert (
        client.get("/api/catalog/brands/manage").status_code
        == 401
    )

    # Managers can view inactive records in management lists.
    create_user(
        test_session_factory,
        "catalog-manager@example.com",
        "manager",
    )

    headers = login_headers(client, "catalog-manager@example.com")

    manager_categories = client.get(
        "/api/catalog/categories/manage",
        headers=headers,
    )

    manager_brands = client.get(
        "/api/catalog/brands/manage",
        headers=headers,
    )

    assert manager_categories.status_code == 200
    assert manager_brands.status_code == 200

    assert category_id in [
        item["id"] for item in manager_categories.json()
    ]

    assert brand_id in [
        item["id"] for item in manager_brands.json()
    ]