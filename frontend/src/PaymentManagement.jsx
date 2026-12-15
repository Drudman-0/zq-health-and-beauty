
import { useCallback, useEffect, useMemo, useState } from 'react'
import './PaymentManagement.css'

const API_BASE_URL = '/api'
const PAGE_SIZE = 100

const PAYMENT_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'eft', label: 'EFT / Bank transfer' },
  { value: 'card', label: 'Card' },
  { value: 'online', label: 'Online payment' },
]

const PAYMENT_STATUSES = {
  pending: 'Pending',
  successful: 'Successful',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

const REFUND_STATUSES = {
  pending: 'Pending',
  successful: 'Successful',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

async function apiRequest(endpoint, token, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  })

  const data = response.status === 204
    ? null
    : await response.json().catch(() => null)

  if (!response.ok) {
    throw new Error(data?.detail || `Request failed (${response.status}).`)
  }

  return data
}

function formatPrice(value, currency = 'ZAR') {
  try {
    return new Intl.NumberFormat('en-ZA', {
      style: 'currency',
      currency,
    }).format(Number(value || 0))
  } catch {
    return `${currency} ${Number(value || 0).toFixed(2)}`
  }
}

function formatDate(value) {
  if (!value) return 'Not recorded'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return 'Not recorded'

  return new Intl.DateTimeFormat('en-ZA', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function formatLabel(value) {
  return String(value || 'Unknown')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function statusClass(value) {
  return String(value || 'unknown').replaceAll('_', '-')
}

function PaymentManagement({ token, refreshKey = 0, onDataChanged }) {
  const [orders, setOrders] = useState([])
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [history, setHistory] = useState(null)

  const [loading, setLoading] = useState(true)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [actionBusy, setActionBusy] = useState(false)

  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [paymentForm, setPaymentForm] = useState({
    payment_method: 'eft',
    amount: '',
    provider_name: '',
    transaction_reference: '',
    notes: '',
  })

  const [refundForm, setRefundForm] = useState({
    payment_id: '',
    amount: '',
    reason: '',
  })

  const [verificationNotes, setVerificationNotes] = useState({})
  const [refundReferences, setRefundReferences] = useState({})

  const loadOrders = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const data = await apiRequest(
        `/orders?page=1&page_size=${PAGE_SIZE}`,
        token,
      )

      setOrders(Array.isArray(data?.orders) ? data.orders : [])
    } catch (err) {
      setError(err.message || 'Unable to load orders.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    loadOrders()
  }, [loadOrders, refreshKey])

  const filteredOrders = useMemo(() => {
    const query = search.trim().toLowerCase()

    if (!query) return orders

    return orders.filter((order) => (
      String(order.order_number || '').toLowerCase().includes(query)
      || String(order.customer_name || '').toLowerCase().includes(query)
      || String(order.customer_email || '').toLowerCase().includes(query)
    ))
  }, [orders, search])

  async function openOrder(order) {
    setSelectedOrder(order)
    setHistory(null)
    setHistoryLoading(true)
    setError('')
    setNotice('')
    setRefundForm({
      payment_id: '',
      amount: '',
      reason: '',
    })

    try {
      const data = await apiRequest(
        `/payments/orders/${order.id}`,
        token,
      )
      setHistory(data)
    } catch (err) {
      setError(err.message || 'Unable to load payment history.')
    } finally {
      setHistoryLoading(false)
    }
  }

  async function refreshSelectedOrder() {
    await loadOrders()

    if (selectedOrder) {
      const updatedOrder = await apiRequest(
        `/orders/${selectedOrder.id}`,
        token,
      )

      setSelectedOrder(updatedOrder)

      const updatedHistory = await apiRequest(
        `/payments/orders/${selectedOrder.id}`,
        token,
      )

      setHistory(updatedHistory)
    }

    if (onDataChanged) {
      await onDataChanged()
    }
  }

  async function recordPayment(event) {
    event.preventDefault()

    if (!selectedOrder || actionBusy) return

    setActionBusy(true)
    setError('')
    setNotice('')

    try {
      await apiRequest(
        `/payments/orders/${selectedOrder.id}`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            ...paymentForm,
            amount: Number(paymentForm.amount),
            provider_name: paymentForm.provider_name.trim() || null,
            transaction_reference:
              paymentForm.transaction_reference.trim() || null,
            notes: paymentForm.notes.trim() || null,
          }),
        },
      )

      setPaymentForm({
        payment_method: 'eft',
        amount: '',
        provider_name: '',
        transaction_reference: '',
        notes: '',
      })

      setNotice('Payment record created successfully.')
      await refreshSelectedOrder()
    } catch (err) {
      setError(err.message || 'Unable to record payment.')
    } finally {
      setActionBusy(false)
    }
  }

  async function verifyPayment(paymentId, status) {
    if (actionBusy) return

    const message = status === 'successful'
      ? 'Only confirm a successful payment after independently checking the bank, POS or payment-provider record. Continue?'
      : `Mark this payment as ${status}?`

    if (!window.confirm(message)) return

    setActionBusy(true)
    setError('')
    setNotice('')

    try {
      await apiRequest(
        `/payments/${paymentId}/verify`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            status,
            notes: verificationNotes[paymentId]?.trim() || null,
          }),
        },
      )

      setNotice(`Payment marked ${status}.`)
      await refreshSelectedOrder()
    } catch (err) {
      setError(err.message || 'Unable to update payment.')
    } finally {
      setActionBusy(false)
    }
  }

  async function createRefund(event) {
    event.preventDefault()

    if (!refundForm.payment_id || actionBusy) return

    setActionBusy(true)
    setError('')
    setNotice('')

    try {
      await apiRequest(
        `/payments/${refundForm.payment_id}/refunds`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            amount: Number(refundForm.amount),
            reason: refundForm.reason.trim() || null,
          }),
        },
      )

      setRefundForm({
        payment_id: '',
        amount: '',
        reason: '',
      })

      setNotice('Refund request created successfully.')
      await refreshSelectedOrder()
    } catch (err) {
      setError(err.message || 'Unable to create refund.')
    } finally {
      setActionBusy(false)
    }
  }

  async function processRefund(refundId, status) {
    if (actionBusy) return

    const message = status === 'successful'
      ? 'Confirm that the refund has actually been processed before marking it successful.'
      : `Mark this refund as ${status}?`

    if (!window.confirm(message)) return

    setActionBusy(true)
    setError('')
    setNotice('')

    try {
      await apiRequest(
        `/payments/refunds/${refundId}/process`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            status,
            provider_reference:
              refundReferences[refundId]?.trim() || null,
          }),
        },
      )

      setNotice(`Refund marked ${status}.`)
      await refreshSelectedOrder()
    } catch (err) {
      setError(err.message || 'Unable to process refund.')
    } finally {
      setActionBusy(false)
    }
  }

  const payments = history?.payments || []
  const refunds = history?.refunds || []

  const pendingPayments = payments.filter(
    (payment) => payment.status === 'pending',
  ).length

  const successfulPayments = payments.filter(
    (payment) => payment.status === 'successful',
  ).length

  return (
    <section className="zq-payments">
      <div className="zq-payments-heading">
        <div>
          <span className="zq-payments-eyebrow">FINANCIAL MANAGEMENT</span>
          <h2>Payment management</h2>
          <p>Record payments, review transactions and manage refunds.</p>
        </div>

        <button
          type="button"
          className="zq-payments-refresh"
          onClick={() => {
            setNotice('')
            loadOrders()
          }}
          disabled={loading || actionBusy}
        >
          {loading ? 'Refreshing...' : 'Refresh orders'}
        </button>
      </div>

      {error && (
        <div className="zq-payments-alert error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="zq-payments-alert success" role="status">
          {notice}
        </div>
      )}

      <div className="zq-payments-stats">
        <article>
          <span>Orders loaded</span>
          <strong>{orders.length}</strong>
        </article>
        <article>
          <span>Payments recorded</span>
          <strong>{payments.length}</strong>
        </article>
        <article>
          <span>Pending payments</span>
          <strong>{pendingPayments}</strong>
        </article>
        <article>
          <span>Successful payments</span>
          <strong>{successfulPayments}</strong>
        </article>
      </div>

      <div className="zq-payments-layout">
        <div className="zq-payments-order-panel">
          <div className="zq-payments-panel-heading">
            <div>
              <h3>Orders</h3>
              <p>Select an order to manage its payments.</p>
            </div>
          </div>

          <input
            className="zq-payments-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search order or customer..."
            aria-label="Search orders"
          />

          {loading ? (
            <div className="zq-payments-empty">Loading orders...</div>
          ) : filteredOrders.length === 0 ? (
            <div className="zq-payments-empty">No matching orders found.</div>
          ) : (
            <div className="zq-payments-order-list">
              {filteredOrders.map((order) => (
                <button
                  type="button"
                  key={order.id}
                  className={`zq-payments-order ${
                    selectedOrder?.id === order.id ? 'selected' : ''
                  }`}
                  onClick={() => openOrder(order)}
                >
                  <span>
                    <strong>{order.order_number}</strong>
                    <small>{order.customer_name}</small>
                    <small>{formatDate(order.created_at)}</small>
                  </span>

                  <span className="zq-payments-order-right">
                    <strong>
                      {formatPrice(order.total_amount, order.currency_code)}
                    </strong>
                    <small className={`zq-payments-badge ${statusClass(order.payment_status)}`}>
                      {formatLabel(order.payment_status)}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="zq-payments-detail-panel">
          {!selectedOrder ? (
            <div className="zq-payments-empty large">
              <h3>Payment details</h3>
              <p>Select an order to view its payment history and available actions.</p>
            </div>
          ) : historyLoading ? (
            <div className="zq-payments-empty">Loading payment history...</div>
          ) : (
            <>
              <div className="zq-payments-panel-heading">
                <div>
                  <span className="zq-payments-eyebrow">SELECTED ORDER</span>
                  <h3>{selectedOrder.order_number}</h3>
                  <p>{selectedOrder.customer_name}</p>
                </div>
                <strong className="zq-payments-order-total">
                  {formatPrice(
                    selectedOrder.total_amount,
                    selectedOrder.currency_code,
                  )}
                </strong>
              </div>

              <div className="zq-payments-summary">
                <div>
                  <span>Payment status</span>
                  <strong>{formatLabel(history?.payment_status || selectedOrder.payment_status)}</strong>
                </div>
                <div>
                  <span>Order total</span>
                  <strong>{formatPrice(history?.order_total, history?.currency_code)}</strong>
                </div>
                <div>
                  <span>Payments</span>
                  <strong>{payments.length}</strong>
                </div>
                <div>
                  <span>Refunds</span>
                  <strong>{refunds.length}</strong>
                </div>
              </div>

              <section className="zq-payments-section">
                <h4>Record a payment</h4>
                <p className="zq-payments-help">
                  Create a payment record. This does not automatically confirm receipt of money.
                </p>

                <form onSubmit={recordPayment} className="zq-payments-form">
                  <label>
                    Payment method
                    <select
                      value={paymentForm.payment_method}
                      onChange={(event) => setPaymentForm({
                        ...paymentForm,
                        payment_method: event.target.value,
                      })}
                      required
                    >
                      {PAYMENT_METHODS.map((method) => (
                        <option key={method.value} value={method.value}>
                          {method.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Amount (ZAR)
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={paymentForm.amount}
                      onChange={(event) => setPaymentForm({
                        ...paymentForm,
                        amount: event.target.value,
                      })}
                      required
                    />
                  </label>

                  <label>
                    Provider name (optional)
                    <input
                      value={paymentForm.provider_name}
                      onChange={(event) => setPaymentForm({
                        ...paymentForm,
                        provider_name: event.target.value,
                      })}
                      maxLength={100}
                    />
                  </label>

                  <label>
                    Transaction reference (optional)
                    <input
                      value={paymentForm.transaction_reference}
                      onChange={(event) => setPaymentForm({
                        ...paymentForm,
                        transaction_reference: event.target.value,
                      })}
                      maxLength={150}
                    />
                  </label>

                  <label className="full">
                    Notes (optional)
                    <textarea
                      value={paymentForm.notes}
                      onChange={(event) => setPaymentForm({
                        ...paymentForm,
                        notes: event.target.value,
                      })}
                      maxLength={2000}
                      rows={2}
                    />
                  </label>

                  <button
                    type="submit"
                    className="zq-payments-primary"
                    disabled={actionBusy}
                  >
                    {actionBusy ? 'Saving...' : 'Record payment'}
                  </button>
                </form>
              </section>

              <section className="zq-payments-section">
                <h4>Payment history</h4>

                {payments.length === 0 ? (
                  <p className="zq-payments-empty">No payments recorded for this order.</p>
                ) : (
                  <div className="zq-payments-records">
                    {payments.map((payment) => (
                      <article className="zq-payments-record" key={payment.id}>
                        <div className="zq-payments-record-top">
                          <div>
                            <strong>
                              {formatPrice(payment.amount, payment.currency_code)}
                            </strong>
                            <span>{formatLabel(payment.payment_method)}</span>
                          </div>
                          <span className={`zq-payments-badge ${statusClass(payment.status)}`}>
                            {PAYMENT_STATUSES[payment.status] || formatLabel(payment.status)}
                          </span>
                        </div>

                        <dl>
                          <div>
                            <dt>Transaction reference</dt>
                            <dd>{payment.transaction_reference || 'Not provided'}</dd>
                          </div>
                          <div>
                            <dt>Provider</dt>
                            <dd>{payment.provider_name || 'Not provided'}</dd>
                          </div>
                          <div>
                            <dt>Recorded</dt>
                            <dd>{formatDate(payment.created_at)}</dd>
                          </div>
                          <div>
                            <dt>Verified</dt>
                            <dd>{formatDate(payment.verified_at)}</dd>
                          </div>
                        </dl>

                        {payment.status === 'pending' && (
                          <div className="zq-payments-actions">
                            <label>
                              Verification notes
                              <input
                                value={verificationNotes[payment.id] || ''}
                                onChange={(event) => setVerificationNotes({
                                  ...verificationNotes,
                                  [payment.id]: event.target.value,
                                })}
                                maxLength={2000}
                                placeholder="Optional verification notes"
                              />
                            </label>

                            <button
                              type="button"
                              className="zq-payments-primary"
                              disabled={actionBusy}
                              onClick={() => verifyPayment(payment.id, 'successful')}
                            >
                              Verify successful
                            </button>

                            <button
                              type="button"
                              className="zq-payments-secondary"
                              disabled={actionBusy}
                              onClick={() => verifyPayment(payment.id, 'failed')}
                            >
                              Mark failed
                            </button>

                            <button
                              type="button"
                              className="zq-payments-danger"
                              disabled={actionBusy}
                              onClick={() => verifyPayment(payment.id, 'cancelled')}
                            >
                              Cancel payment
                            </button>
                          </div>
                        )}

                        {payment.status === 'successful' && (
                          <button
                            type="button"
                            className="zq-payments-secondary"
                            disabled={actionBusy}
                            onClick={() => setRefundForm({
                              payment_id: String(payment.id),
                              amount: '',
                              reason: '',
                            })}
                          >
                            Create refund
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>

              {refundForm.payment_id && (
                <section className="zq-payments-section">
                  <h4>Create a refund</h4>
                  <form onSubmit={createRefund} className="zq-payments-form">
                    <label>
                      Refund amount (ZAR)
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={refundForm.amount}
                        onChange={(event) => setRefundForm({
                          ...refundForm,
                          amount: event.target.value,
                        })}
                        required
                      />
                    </label>

                    <label>
                      Reason (optional)
                      <input
                        value={refundForm.reason}
                        onChange={(event) => setRefundForm({
                          ...refundForm,
                          reason: event.target.value,
                        })}
                        maxLength={2000}
                      />
                    </label>

                    <div className="zq-payments-form-actions">
                      <button
                        type="submit"
                        className="zq-payments-primary"
                        disabled={actionBusy}
                      >
                        Create refund request
                      </button>
                      <button
                        type="button"
                        className="zq-payments-secondary"
                        onClick={() => setRefundForm({
                          payment_id: '',
                          amount: '',
                          reason: '',
                        })}
                      >
                        Close
                      </button>
                    </div>
                  </form>
                </section>
              )}

              <section className="zq-payments-section">
                <h4>Refund history</h4>

                {refunds.length === 0 ? (
                  <p className="zq-payments-empty">No refunds recorded for this order.</p>
                ) : (
                  <div className="zq-payments-records">
                    {refunds.map((refund) => (
                      <article className="zq-payments-record" key={refund.id}>
                        <div className="zq-payments-record-top">
                          <div>
                            <strong>
                              {formatPrice(refund.amount, refund.currency_code)}
                            </strong>
                            <span>Refund #{refund.id}</span>
                          </div>
                          <span className={`zq-payments-badge ${statusClass(refund.status)}`}>
                            {REFUND_STATUSES[refund.status] || formatLabel(refund.status)}
                          </span>
                        </div>

                        <p>{refund.reason || 'No reason provided'}</p>
                        <small>Created: {formatDate(refund.created_at)}</small>

                        {refund.status === 'pending' && (
                          <div className="zq-payments-actions">
                            <label>
                              Provider reference (optional)
                              <input
                                value={refundReferences[refund.id] || ''}
                                onChange={(event) => setRefundReferences({
                                  ...refundReferences,
                                  [refund.id]: event.target.value,
                                })}
                                maxLength={150}
                              />
                            </label>

                            <button
                              type="button"
                              className="zq-payments-primary"
                              disabled={actionBusy}
                              onClick={() => processRefund(refund.id, 'successful')}
                            >
                              Confirm refund processed
                            </button>

                            <button
                              type="button"
                              className="zq-payments-secondary"
                              disabled={actionBusy}
                              onClick={() => processRefund(refund.id, 'failed')}
                            >
                              Mark failed
                            </button>

                            <button
                              type="button"
                              className="zq-payments-danger"
                              disabled={actionBusy}
                              onClick={() => processRefund(refund.id, 'cancelled')}
                            >
                              Cancel refund
                            </button>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </section>
  )
}

export default PaymentManagement
