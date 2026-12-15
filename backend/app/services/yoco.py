
import base64
import hashlib
import hmac
import os
import time
from decimal import Decimal, ROUND_HALF_UP

import httpx


YOCO_API_URL = "https://payments.yoco.com/api"
YOCO_TIMEOUT = 20.0
WEBHOOK_TOLERANCE_SECONDS = 180


class YocoConfigurationError(Exception):
    pass


class YocoAPIError(Exception):
    pass


def get_yoco_mode() -> str:
    mode = os.getenv("YOCO_MODE", "test").strip().lower()

    if mode not in ("test", "live"):
        raise YocoConfigurationError(
            "YOCO_MODE must be either 'test' or 'live'."
        )

    return mode


def get_yoco_secret_key() -> str:
    mode = get_yoco_mode()

    if mode == "test":
        key = (
            os.getenv("YOCO_SECRET_KEY_TEST", "").strip()
            or os.getenv("YOCO_SECRET_KEY", "").strip()
        )
        expected_prefix = "sk_test_"
    else:
        key = os.getenv("YOCO_SECRET_KEY_LIVE", "").strip()
        expected_prefix = "sk_live_"

    if not key:
        raise YocoConfigurationError(
            f"Yoco {mode}-mode secret key is not configured."
        )

    if not key.startswith(expected_prefix):
        raise YocoConfigurationError(
            f"The configured Yoco secret key does not match {mode} mode."
        )

    return key


def get_webhook_secret() -> str:
    mode = get_yoco_mode()

    if mode == "test":
        secret = (
            os.getenv("YOCO_WEBHOOK_SECRET_TEST", "").strip()
            or os.getenv("YOCO_WEBHOOK_SECRET", "").strip()
        )
    else:
        secret = os.getenv(
            "YOCO_WEBHOOK_SECRET_LIVE", ""
        ).strip()

    if not secret.startswith("whsec_"):
        raise YocoConfigurationError(
            f"Yoco {mode}-mode webhook secret is not configured."
        )

    return secret


def amount_to_cents(amount: Decimal) -> int:
    cents = (
        Decimal(amount) * Decimal("100")
    ).quantize(
        Decimal("1"),
        rounding=ROUND_HALF_UP,
    )

    result = int(cents)

    if result < 200:
        raise ValueError(
            "Yoco checkout amount must be at least R2.00."
        )

    return result


def refund_amount_to_cents(amount: Decimal) -> int:
    amount = Decimal(amount)

    if amount <= Decimal("0"):
        raise ValueError(
            "Refund amount must be greater than zero."
        )

    if amount != amount.quantize(Decimal("0.01")):
        raise ValueError(
            "Refund amount cannot have more than two decimal places."
        )

    cents = (
        amount * Decimal("100")
    ).quantize(
        Decimal("1"),
        rounding=ROUND_HALF_UP,
    )

    return int(cents)


async def create_checkout(
    *,
    payment_id: int,
    order_id: int,
    order_number: str,
    amount: Decimal,
) -> dict:
    mode = get_yoco_mode()
    secret_key = get_yoco_secret_key()
    amount_cents = amount_to_cents(amount)

    frontend_url = os.getenv(
        "FRONTEND_BASE_URL",
        "http://localhost:5173",
    ).strip().rstrip("/")

    if not frontend_url:
        raise YocoConfigurationError(
            "FRONTEND_BASE_URL is not configured."
        )

    if mode == "live" and not frontend_url.startswith("https://"):
        raise YocoConfigurationError(
            "Live Yoco checkout requires an HTTPS frontend URL."
        )

    payload = {
        "amount": amount_cents,
        "currency": "ZAR",
        "successUrl": (
            f"{frontend_url}/payment-result"
            f"?status=success&order_id={order_id}"
        ),
        "cancelUrl": (
            f"{frontend_url}/payment-result"
            f"?status=cancelled&order_id={order_id}"
        ),
        "failureUrl": (
            f"{frontend_url}/payment-result"
            f"?status=failed&order_id={order_id}"
        ),
        "externalId": f"ZQ-PAY-{payment_id}",
        "metadata": {
            "paymentId": str(payment_id),
            "orderId": str(order_id),
            "orderNumber": order_number,
        },
    }

    headers = {
        "Authorization": f"Bearer {secret_key}",
        "Content-Type": "application/json",
        "Idempotency-Key": f"zq-payment-{payment_id}",
    }

    try:
        async with httpx.AsyncClient(
            timeout=YOCO_TIMEOUT
        ) as client:
            response = await client.post(
                f"{YOCO_API_URL}/checkouts",
                json=payload,
                headers=headers,
            )

        response.raise_for_status()
        result = response.json()

    except httpx.HTTPStatusError as exc:
        raise YocoAPIError(
            f"Yoco rejected the checkout request "
            f"(HTTP {exc.response.status_code})."
        ) from exc

    except (httpx.RequestError, ValueError) as exc:
        raise YocoAPIError(
            "Could not communicate with Yoco."
        ) from exc

    checkout_id = result.get("id")
    redirect_url = result.get("redirectUrl")

    if not checkout_id or not redirect_url:
        raise YocoAPIError(
            "Yoco returned an incomplete checkout response."
        )

    if (
        result.get("amount") != amount_cents
        or result.get("currency") != "ZAR"
    ):
        raise YocoAPIError(
            "Yoco checkout amount or currency did not match."
        )

    return result


async def create_yoco_refund(
    *,
    checkout_id: str,
    refund_id: int,
    amount: Decimal,
) -> dict:
    if not isinstance(checkout_id, str) or not checkout_id.strip():
        raise ValueError(
            "A valid Yoco checkout reference is required."
        )

    secret_key = get_yoco_secret_key()
    amount_cents = refund_amount_to_cents(amount)

    payload = {
        "amount": amount_cents,
    }

    headers = {
        "Authorization": f"Bearer {secret_key}",
        "Content-Type": "application/json",
        "Idempotency-Key": f"zq-refund-{refund_id}",
    }

    try:
        async with httpx.AsyncClient(
            timeout=YOCO_TIMEOUT
        ) as client:
            response = await client.post(
                f"{YOCO_API_URL}/checkouts/"
                f"{checkout_id}/refund",
                json=payload,
                headers=headers,
            )

        response.raise_for_status()
        result = response.json()

    except httpx.HTTPStatusError as exc:
        raise YocoAPIError(
            "Yoco rejected the refund request "
            f"(HTTP {exc.response.status_code})."
        ) from exc

    except (httpx.RequestError, ValueError) as exc:
        raise YocoAPIError(
            "Could not communicate with Yoco for the refund request."
        ) from exc

    returned_checkout_id = result.get("id")
    returned_refund_id = result.get("refundId")
    refund_status = result.get("status")

    if returned_checkout_id != checkout_id:
        raise YocoAPIError(
            "Yoco returned a checkout reference that did not match."
        )

    if (
        not isinstance(returned_refund_id, str)
        or not returned_refund_id.strip()
    ):
        raise YocoAPIError(
            "Yoco did not return a valid refund reference."
        )

    if refund_status not in ("pending", "succeeded"):
        raise YocoAPIError(
            "Yoco returned an unrecognised refund status."
        )

    return result


def verify_webhook_signature(
    *,
    webhook_id: str,
    webhook_timestamp: str,
    webhook_signature: str,
    raw_body: bytes,
) -> bool:
    secret = get_webhook_secret()

    try:
        timestamp = int(webhook_timestamp)
    except (TypeError, ValueError):
        return False

    if abs(time.time() - timestamp) > WEBHOOK_TOLERANCE_SECONDS:
        return False

    try:
        secret_bytes = base64.b64decode(
            secret.split("_", 1)[1],
            validate=True,
        )
    except (ValueError, TypeError):
        return False

    if not secret_bytes:
        return False

    signed_content = (
        webhook_id.encode("utf-8")
        + b"."
        + webhook_timestamp.encode("utf-8")
        + b"."
        + raw_body
    )

    expected_signature = base64.b64encode(
        hmac.new(
            secret_bytes,
            signed_content,
            hashlib.sha256,
        ).digest()
    ).decode("utf-8")

    for signature_part in webhook_signature.split():
        if not signature_part.startswith("v1,"):
            continue

        supplied_signature = signature_part[3:]

        if hmac.compare_digest(
            expected_signature,
            supplied_signature,
        ):
            return True

    return False
