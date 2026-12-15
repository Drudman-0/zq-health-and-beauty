
import pytest

from app.models.user import User
from app.security import hash_password


TEST_PASSWORD = "SecureTestPass123!"


def create_user(test_session_factory, email: str, role: str) -> int:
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

    assert response.status_code == 200, (
        f"Login failed for {email}: {response.status_code} "
        f"{response.text}"
    )

    token = response.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def staff_headers(client, test_session_factory):
    roles = [
        "admin",
        "manager",
        "inventory_staff",
        "sales_staff",
        "employee",
        "customer",
        "distributor",
    ]

    headers = {}

    for role in roles:
        email = f"{role}@order-permissions.example.com"
        create_user(test_session_factory, email, role)
        headers[role] = login_headers(client, email)

    return headers


def test_order_list_permissions(client, staff_headers):
    allowed_roles = [
        "admin",
        "manager",
        "inventory_staff",
        "sales_staff",
        "employee",
    ]

    denied_roles = [
        "customer",
        "distributor",
    ]

    for role in allowed_roles:
        response = client.get(
            "/api/orders",
            headers=staff_headers[role],
        )
        assert response.status_code == 200, (
            f"{role} should be allowed to view orders: {response.text}"
        )

    for role in denied_roles:
        response = client.get(
            "/api/orders",
            headers=staff_headers[role],
        )
        assert response.status_code == 403


def test_order_status_update_permissions(client, staff_headers):
    allowed_roles = [
        "admin",
        "manager",
        "sales_staff",
        "employee",
    ]

    denied_roles = [
        "inventory_staff",
        "customer",
        "distributor",
    ]

    for role in allowed_roles:
        response = client.patch(
            "/api/orders/999999/status",
            headers=staff_headers[role],
            json={"status": "confirmed"},
        )
        assert response.status_code == 404, (
            f"{role} should pass permission checks: {response.text}"
        )

    for role in denied_roles:
        response = client.patch(
            "/api/orders/999999/status",
            headers=staff_headers[role],
            json={"status": "confirmed"},
        )
        assert response.status_code == 403


def test_customer_order_history_permissions(client, staff_headers):
    response = client.get(
        "/api/orders/mine",
        headers=staff_headers["customer"],
    )
    assert response.status_code == 200

    non_customer_roles = [
        "admin",
        "manager",
        "inventory_staff",
        "sales_staff",
        "employee",
        "distributor",
    ]

    for role in non_customer_roles:
        response = client.get(
            "/api/orders/mine",
            headers=staff_headers[role],
        )
        assert response.status_code == 403


def test_order_endpoints_require_authentication(client):
    response = client.get("/api/orders")
    assert response.status_code in (401, 403)

    response = client.get("/api/orders/mine")
    assert response.status_code in (401, 403)

    response = client.patch(
        "/api/orders/999999/status",
        json={"status": "confirmed"},
    )
    assert response.status_code in (401, 403)
