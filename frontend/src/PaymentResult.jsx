import { useCallback, useEffect, useState } from "react";
import "./PaymentResult.css";

const TOKEN_KEY = "zq_customer_token";

const RETRYABLE_PAYMENT_STATUSES = [
  "unpaid",
  "pending",
  "failed",
  "partially_paid",
];

async function apiRequest(endpoint, token, method = "GET") {
  const response = await fetch(`/api${endpoint}`, {
    method,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    },
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : "The request could not be completed. Please try again."
    );
  }

  return data;
}

function formatPrice(value, currency = "ZAR") {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency,
  }).format(Number(value || 0));
}

function formatStatus(value) {
  if (!value) return "Unknown";

  return String(value)
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function PaymentResult() {
  const [paymentHistory, setPaymentHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState("");

  const orderId = new URLSearchParams(window.location.search).get(
    "order_id"
  );

  const loadPaymentHistory = useCallback(async () => {
    const token = localStorage.getItem(TOKEN_KEY);

    if (!token) {
      setError("Please sign in to view your order payment details.");
      setLoading(false);
      return;
    }

    if (!orderId || !/^\d+$/.test(orderId)) {
      setError("The order reference in this page is invalid.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const history = await apiRequest(
        `/payments/orders/${orderId}`,
        token
      );

      setPaymentHistory(history);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    loadPaymentHistory();
  }, [loadPaymentHistory]);

  async function retryPayment() {
    const token = localStorage.getItem(TOKEN_KEY);

    if (!token || !orderId) {
      setError("Please sign in again before retrying payment.");
      return;
    }

    if (!canRetry) {
      setError("This order is not currently eligible for payment retry.");
      return;
    }

    setRetrying(true);
    setError("");

    try {
      const checkout = await apiRequest(
        `/yoco/checkout/${orderId}`,
        token,
        "POST"
      );

      if (
        !checkout.redirect_url ||
        typeof checkout.redirect_url !== "string"
      ) {
        throw new Error(
          "Yoco did not return a valid checkout link. Please try again."
        );
      }

      window.location.assign(checkout.redirect_url);
    } catch (requestError) {
      setError(requestError.message);
      setRetrying(false);
    }
  }

  const paymentStatus = paymentHistory?.payment_status;
  const normalizedStatus = String(paymentStatus || "").toLowerCase();

  const isPaid = normalizedStatus === "paid";
  const isRefunded = normalizedStatus === "refunded";
  const isPartiallyRefunded =
    normalizedStatus === "partially_refunded";

  const canRetry =
    paymentHistory !== null &&
    RETRYABLE_PAYMENT_STATUSES.includes(normalizedStatus);

  return (
    <main className="zq-payment-result">
      <div className="zq-payment-result-card">
        <header className="zq-payment-result-header">
          <span className="zq-payment-result-brand">
            ZQ HEALTH & BEAUTY
          </span>

          <h1>Payment confirmation</h1>

          <p>
            Your order payment information is available below.
          </p>
        </header>

        {loading ? (
          <div className="zq-payment-result-message">
            <div className="zq-payment-spinner" />
            <p>Checking your payment with ZQ...</p>
          </div>
        ) : error && !paymentHistory ? (
          <div className="zq-payment-result-message">
            <div className="zq-payment-result-icon warning">
              !
            </div>

            <h2>Unable to load payment details</h2>

            <p>{error}</p>

            {!localStorage.getItem(TOKEN_KEY) && (
              <p>
                Sign in to your customer account and return to
                this page to view your order.
              </p>
            )}

            <button
              type="button"
              className="zq-payment-button"
              onClick={loadPaymentHistory}
            >
              Try again
            </button>

            <button
              type="button"
              className="zq-payment-secondary-button"
              onClick={() => window.location.assign("/")}
            >
              Return to ZQ
            </button>
          </div>
        ) : (
          <>
            <div className="zq-payment-result-message">
              <div
                className={`zq-payment-result-icon ${
                  isPaid ? "success" : "warning"
                }`}
              >
                {isPaid ? "✓" : "!"}
              </div>

              <h2>
                {isPaid
                  ? "Payment confirmed"
                  : isRefunded
                    ? "Payment refunded"
                    : isPartiallyRefunded
                      ? "Partially refunded"
                      : "Payment not yet confirmed"}
              </h2>

              <p>
                {isPaid
                  ? "Your payment has been verified by ZQ. Thank you for your order."
                  : isRefunded
                    ? "The payment for this order has been refunded."
                    : isPartiallyRefunded
                      ? "A partial refund has been recorded for this order."
                      : "Your order is recorded, but our system has not confirmed successful payment yet."}
              </p>
            </div>

            <section className="zq-payment-order-details">
              <h3>Order details</h3>

              <div className="zq-payment-detail-row">
                <span>Order number</span>
                <strong>
                  {paymentHistory.order_number ||
                    `#${paymentHistory.order_id}`}
                </strong>
              </div>

              <div className="zq-payment-detail-row">
                <span>Order total</span>
                <strong>
                  {formatPrice(
                    paymentHistory.order_total,
                    paymentHistory.currency_code || "ZAR"
                  )}
                </strong>
              </div>

              <div className="zq-payment-detail-row">
                <span>Payment status</span>
                <strong>{formatStatus(paymentStatus)}</strong>
              </div>
            </section>

            <section className="zq-payment-order-details">
              <h3>Payment history</h3>

              {Array.isArray(paymentHistory.payments) &&
              paymentHistory.payments.length > 0 ? (
                paymentHistory.payments.map((payment) => (
                  <div
                    className="zq-payment-history-item"
                    key={payment.id}
                  >
                    <div>
                      <strong>
                        {formatStatus(payment.payment_method)}
                      </strong>

                      <small>
                        {formatStatus(
                          payment.provider_name || "Manual payment"
                        )}
                      </small>

                      {payment.transaction_reference && (
                        <small>
                          Reference: {payment.transaction_reference}
                        </small>
                      )}
                    </div>

                    <div className="zq-payment-history-amount">
                      <strong>
                        {formatPrice(
                          payment.amount,
                          payment.currency_code || "ZAR"
                        )}
                      </strong>

                      <small>{formatStatus(payment.status)}</small>
                    </div>
                  </div>
                ))
              ) : (
                <p className="zq-payment-empty">
                  No payment records are available yet.
                </p>
              )}
            </section>

            {error && (
              <div className="zq-payment-error" role="alert">
                {error}
              </div>
            )}

            {!isPaid && !isRefunded && !isPartiallyRefunded && (
              <div className="zq-payment-pending-note">
                Payment confirmation may take a little time.
                Refresh this page to check for an updated status.
              </div>
            )}

            <div className="zq-payment-actions">
              {canRetry && (
                <button
                  type="button"
                  className="zq-payment-button"
                  onClick={retryPayment}
                  disabled={retrying}
                >
                  {retrying
                    ? "Connecting to Yoco..."
                    : "Retry payment"}
                </button>
              )}

              <button
                type="button"
                className="zq-payment-secondary-button"
                onClick={loadPaymentHistory}
                disabled={loading || retrying}
              >
                Refresh payment status
              </button>

              <button
                type="button"
                className="zq-payment-secondary-button"
                onClick={() => window.location.assign("/")}
                disabled={retrying}
              >
                Return to ZQ Health & Beauty
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}