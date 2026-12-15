
import { useEffect, useState } from "react";
import "./CheckoutPanel.css";

const TOKEN_KEY = "zq_customer_token";

async function apiRequest(endpoint, token = null, method = "GET", body = null) {
  const headers = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`/api${endpoint}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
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

export default function CheckoutPanel({
  isOpen,
  onClose,
  cart = [],
  cartSubtotal = 0,
  onOrderPlaced,
  onOpenAccount,
}) {
  const [profile, setProfile] = useState(null);
  const [addresses, setAddresses] = useState([]);
  const [onlineLocation, setOnlineLocation] = useState(null);

  const [fulfillment, setFulfillment] = useState("delivery");
  const [selectedAddressId, setSelectedAddressId] = useState("");

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState("");
  const [completedOrder, setCompletedOrder] = useState(null);

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;

    async function loadCheckoutData() {
      setLoading(true);
      setError("");
      setCompletedOrder(null);

      const token = localStorage.getItem(TOKEN_KEY);

      if (!token) {
        setLoading(false);
        setError("Please sign in to your customer account before checkout.");
        return;
      }

      try {
        const [customerProfile, savedAddresses, locations] =
          await Promise.all([
            apiRequest("/auth/me/profile", token),
            apiRequest("/customer/addresses", token),
            apiRequest("/inventory/locations"),
          ]);

        if (cancelled) return;

        const customerLocations = Array.isArray(locations)
          ? locations
          : [];

        const location = customerLocations.find(
          (item) =>
            item.channel === "online_store" &&
            item.is_active === true
        );

        if (!location) {
          throw new Error(
            "Online ordering is temporarily unavailable. Please contact ZQ."
          );
        }

        const customerAddresses = Array.isArray(savedAddresses)
          ? savedAddresses
          : [];

        setProfile(customerProfile);
        setAddresses(customerAddresses);
        setOnlineLocation(location);

        const defaultAddress = customerAddresses.find(
          (address) => address.is_default
        );

        if (defaultAddress) {
          setSelectedAddressId(String(defaultAddress.id));
        } else if (customerAddresses.length > 0) {
          setSelectedAddressId(String(customerAddresses[0].id));
        }
      } catch (requestError) {
        if (!cancelled) {
          setError(requestError.message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadCheckoutData();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const customerName = [
    profile?.first_name,
    profile?.last_name,
  ]
    .filter(Boolean)
    .join(" ");

  const selectedAddress = addresses.find(
    (address) => String(address.id) === selectedAddressId
  );

  function openAccount() {
    onClose();
    if (onOpenAccount) onOpenAccount();
  }

  async function startYocoCheckout(order, token) {
    setError("");
    setSubmitting(true);

    try {
      if (!order?.id) {
        throw new Error(
          "The order reference is missing. Please contact ZQ."
        );
      }

      const checkout = await apiRequest(
        `/yoco/checkout/${order.id}`,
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

      // Clear the cart only after the checkout session is created.
      if (onOrderPlaced) {
        onOrderPlaced(order);
      }

      // Redirect the customer to Yoco's hosted checkout.
      window.location.assign(checkout.redirect_url);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function placeOrder(event) {
    event.preventDefault();
    setError("");

    const token = localStorage.getItem(TOKEN_KEY);

    if (!token) {
      setError("Your session has expired. Please sign in again.");
      return;
    }

    if (!profile || !onlineLocation) {
      setError("Checkout information is not ready yet.");
      return;
    }

    if (!cart.length) {
      setError("Your shopping cart is empty.");
      return;
    }

    if (fulfillment === "delivery" && !selectedAddress) {
      setError("Please select a saved delivery address.");
      return;
    }

    const orderItems = cart.map((item) => ({
      product_id: Number(item.id),
      inventory_location_id: Number(onlineLocation.id),
      quantity: Number(item.quantity),
    }));

    const payload = {
      source: "online",
      fulfillment_method: fulfillment,
      customer_name: customerName,
      customer_email: profile.email,
      customer_phone: profile.phone_number,
      notes: notes.trim() || null,
      items: orderItems,
    };

    if (fulfillment === "delivery") {
      payload.delivery_address_id = Number(selectedAddressId);
    }

    if (!payload.customer_name || !payload.customer_phone) {
      setError(
        "Please complete your name and phone number in My Account before placing your order."
      );
      return;
    }

    setSubmitting(true);

    try {
      // First create the order.
      const order = await apiRequest(
        "/orders",
        token,
        "POST",
        payload
      );

      // Preserve the order for payment retries.
      setCompletedOrder(order);

      // Then create the Yoco checkout session.
      await startYocoCheckout(order, token);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function retryYocoPayment() {
    const token = localStorage.getItem(TOKEN_KEY);

    if (!token) {
      setError("Your session has expired. Please sign in again.");
      return;
    }

    if (!completedOrder) {
      setError("No existing order was found to retry.");
      return;
    }

    // Retry payment for the existing order.
    // Never create another order here.
    await startYocoCheckout(completedOrder, token);
  }

  return (
    <div className="zq-checkout-overlay">
      <section
        className="zq-checkout-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="zq-checkout-title"
      >
        <div className="zq-checkout-header">
          <div>
            <span className="zq-checkout-eyebrow">
              ZQ HEALTH & BEAUTY
            </span>

            <h2 id="zq-checkout-title">
              {completedOrder ? "Order confirmation" : "Checkout"}
            </h2>
          </div>

          <button
            type="button"
            className="zq-checkout-close"
            onClick={onClose}
            aria-label="Close checkout"
          >
            ×
          </button>
        </div>

        {loading ? (
          <div className="zq-checkout-message">
            Loading your checkout information...
          </div>
        ) : completedOrder ? (
          <div className="zq-order-success">
            <div className="zq-order-success-icon">✓</div>

            <h3>Your order has been placed.</h3>

            <p>
              Thank you for shopping with ZQ Health & Beauty.
            </p>

            <div className="zq-order-reference">
              <span>Order number</span>
              <strong>
                {completedOrder.order_number || `#${completedOrder.id}`}
              </strong>
            </div>

            <div className="zq-order-reference">
              <span>Order status</span>
              <strong>
                {completedOrder.status || "Pending"}
              </strong>
            </div>

            <div className="zq-order-reference">
              <span>Payment status</span>
              <strong>
                {completedOrder.payment_status || "Unpaid"}
              </strong>
            </div>

            {error && (
              <div className="zq-checkout-error" role="alert">
                {error}
              </div>
            )}

            <p className="zq-checkout-payment-note">
              Your order has been recorded. Continue to Yoco's
              secure checkout to complete your payment. Payment
              confirmation will only happen after our server
              verifies it.
            </p>

            <button
              type="button"
              className="zq-checkout-submit"
              onClick={retryYocoPayment}
              disabled={submitting}
            >
              {submitting
                ? "Connecting to Yoco..."
                : "Continue to Yoco payment"}
            </button>

            <button
              type="button"
              className="zq-checkout-text-button"
              onClick={onClose}
              disabled={submitting}
            >
              Close
            </button>
          </div>
        ) : !localStorage.getItem(TOKEN_KEY) ? (
          <div className="zq-checkout-message">
            <h3>Sign in to continue</h3>

            <p>
              You can browse and shop as a guest, but you need a
              customer account to place an order.
            </p>

            <button
              type="button"
              className="zq-checkout-submit"
              onClick={openAccount}
            >
              Open My Account
            </button>
          </div>
        ) : (
          <form
            className="zq-checkout-form"
            onSubmit={placeOrder}
          >
            {error && (
              <div className="zq-checkout-error" role="alert">
                {error}
              </div>
            )}

            <section className="zq-checkout-section">
              <h3>Customer details</h3>

              <div className="zq-checkout-customer">
                <strong>{customerName || "Name not provided"}</strong>
                <span>{profile?.email}</span>
                <span>
                  {profile?.phone_number || "Phone number not provided"}
                </span>
              </div>

              <button
                type="button"
                className="zq-checkout-text-button"
                onClick={openAccount}
              >
                Update account details
              </button>
            </section>

            <section className="zq-checkout-section">
              <h3>How would you like to receive your order?</h3>

              <div className="zq-checkout-fulfillment">
                <label
                  className={
                    fulfillment === "delivery" ? "selected" : ""
                  }
                >
                  <input
                    type="radio"
                    name="fulfillment"
                    value="delivery"
                    checked={fulfillment === "delivery"}
                    onChange={() => setFulfillment("delivery")}
                  />

                  <span>
                    <strong>Delivery</strong>
                    <small>Deliver to your saved address</small>
                  </span>
                </label>

                <label
                  className={
                    fulfillment === "collection" ? "selected" : ""
                  }
                >
                  <input
                    type="radio"
                    name="fulfillment"
                    value="collection"
                    checked={fulfillment === "collection"}
                    onChange={() => setFulfillment("collection")}
                  />

                  <span>
                    <strong>Collection</strong>
                    <small>Collect from the ZQ physical store</small>
                  </span>
                </label>
              </div>
            </section>

            {fulfillment === "delivery" ? (
              <section className="zq-checkout-section">
                <h3>Delivery address</h3>

                {addresses.length === 0 ? (
                  <div className="zq-checkout-no-address">
                    <p>
                      You have not saved a delivery address yet.
                    </p>

                    <button
                      type="button"
                      className="zq-checkout-text-button"
                      onClick={openAccount}
                    >
                      Add an address in My Account
                    </button>
                  </div>
                ) : (
                  <div className="zq-checkout-addresses">
                    {addresses.map((address) => (
                      <label
                        key={address.id}
                        className={
                          selectedAddressId === String(address.id)
                            ? "selected"
                            : ""
                        }
                      >
                        <input
                          type="radio"
                          name="deliveryAddress"
                          value={address.id}
                          checked={
                            selectedAddressId === String(address.id)
                          }
                          onChange={(event) =>
                            setSelectedAddressId(event.target.value)
                          }
                        />

                        <span>
                          <strong>
                            {address.label}
                            {address.is_default ? " · Default" : ""}
                          </strong>

                          <small>{address.recipient_name}</small>

                          <small>
                            {[
                              address.address_line1,
                              address.address_line2,
                              address.suburb,
                              address.city,
                              address.province,
                              address.postal_code,
                            ]
                              .filter(Boolean)
                              .join(", ")}
                          </small>
                        </span>
                      </label>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  className="zq-checkout-text-button"
                  onClick={openAccount}
                >
                  Manage saved addresses
                </button>
              </section>
            ) : (
              <section className="zq-checkout-section">
                <h3>Collection location</h3>

                <p>ZQ Health & Beauty physical store</p>

                <p>
                  27 Stevens Road, Johannesburg, 2001,
                  Gauteng, South Africa.
                </p>
              </section>
            )}

            <section className="zq-checkout-section">
              <h3>Order notes</h3>

              <textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Optional instructions for your order"
                rows={3}
                maxLength={5000}
              />
            </section>

            <section className="zq-checkout-section">
              <h3>Order summary</h3>

              <div className="zq-checkout-items">
                {cart.map((item) => (
                  <div className="zq-checkout-item" key={item.id}>
                    <span>
                      {item.name} × {item.quantity}
                    </span>

                    <strong>
                      {formatPrice(
                        Number(item.price) * Number(item.quantity),
                        item.currency_code || "ZAR"
                      )}
                    </strong>
                  </div>
                ))}
              </div>

              <div className="zq-checkout-total">
                <span>Subtotal</span>
                <strong>{formatPrice(cartSubtotal)}</strong>
              </div>

              <p className="zq-checkout-payment-note">
                Delivery charges have not yet been configured.
                The displayed subtotal is before any delivery charge.
              </p>
            </section>

            <button
              type="submit"
              className="zq-checkout-submit"
              disabled={
                submitting ||
                !onlineLocation ||
                !cart.length ||
                (fulfillment === "delivery" && !selectedAddress)
              }
            >
              {submitting
                ? "Creating your order..."
                : "Place order & continue to payment"}
            </button>

            <p className="zq-checkout-secure-note">
              Your order will be checked against the latest product
              prices and available stock.
            </p>
          </form>
        )}
      </section>
    </div>
  );
}
