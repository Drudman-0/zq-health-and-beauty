import { useCallback, useEffect, useMemo, useState } from 'react'
import './SalesOrderManagement.css'

const API_BASE_URL = '/api'
const PAGE_SIZE = 100

const STATUS_LABELS = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  processing: 'Processing',
  ready_for_collection: 'Ready for collection',
  shipped: 'Shipped',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

const PAYMENT_LABELS = {
  unpaid: 'Unpaid',
  pending: 'Pending',
  paid: 'Paid',
  failed: 'Failed',
  partially_refunded: 'Partially refunded',
  refunded: 'Refunded',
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

function getAvailableActions(order) {
  if (!order) return []

  const actions = {
    pending: ['confirmed', 'cancelled'],
    confirmed: ['processing', 'cancelled'],
    processing: [
      ...(order.fulfillment_method === 'collection'
        ? ['ready_for_collection', 'completed']
        : ['shipped']),
      'cancelled',
    ],
    ready_for_collection: ['completed', 'cancelled'],
    shipped: ['completed'],
    completed: [],
    cancelled: [],
  }

  return (actions[order.status] || []).filter((nextStatus) => {
    if (nextStatus === 'ready_for_collection') {
      return order.fulfillment_method === 'collection'
    }

    if (nextStatus === 'shipped') {
      return order.fulfillment_method === 'delivery'
    }

    if (nextStatus === 'cancelled') {
      return !['pending', 'paid', 'partially_refunded'].includes(
        order.payment_status,
      )
    }

    return true
  })
}

function SalesOrderManagement({
  token,
  refreshKey = 0,
  onDataChanged,
  readOnly = false,
}) {
  const [orders, setOrders] = useState([])
  const [selectedOrder, setSelectedOrder] = useState(null)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [sourceFilter, setSourceFilter] = useState('all')

  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)

  const [loading, setLoading] = useState(true)
  const [detailLoading, setDetailLoading] = useState(false)
  const [actionBusy, setActionBusy] = useState(false)

  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadOrders = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const data = await apiRequest(
        `/orders?page=${page}&page_size=${PAGE_SIZE}`,
        token,
      )

      setOrders(Array.isArray(data?.orders) ? data.orders : [])
      setTotal(Number(data?.total || 0))
    } catch (err) {
      setError(err.message || 'Unable to load sales orders.')
    } finally {
      setLoading(false)
    }
  }, [page, token])

  useEffect(() => {
    loadOrders()
  }, [loadOrders, refreshKey])

  const filteredOrders = useMemo(() => {
    const query = search.trim().toLowerCase()

    return orders.filter((order) => {
      const matchesSearch = !query
        || String(order.order_number || '').toLowerCase().includes(query)
        || String(order.customer_name || '').toLowerCase().includes(query)
        || String(order.customer_email || '').toLowerCase().includes(query)
        || String(order.customer_phone || '').toLowerCase().includes(query)

      const matchesStatus = statusFilter === 'all'
        || order.status === statusFilter

      const matchesSource = sourceFilter === 'all'
        || order.source === sourceFilter

      return matchesSearch && matchesStatus && matchesSource
    })
  }, [orders, search, statusFilter, sourceFilter])

  const summary = useMemo(() => ({
    total,
    pending: orders.filter((order) => order.status === 'pending').length,
    processing: orders.filter((order) => order.status === 'processing').length,
    completed: orders.filter((order) => order.status === 'completed').length,
  }), [orders, total])

  async function openOrder(orderId) {
    setSelectedOrder(null)
    setDetailLoading(true)
    setError('')
    setNotice('')

    try {
      const data = await apiRequest(`/orders/${orderId}`, token)
      setSelectedOrder(data)
    } catch (err) {
      setError(err.message || 'Unable to load order details.')
    } finally {
      setDetailLoading(false)
    }
  }

  async function updateStatus(nextStatus) {
    // Inventory Staff must never update order statuses.
    if (readOnly || !selectedOrder || actionBusy) return

    const label = STATUS_LABELS[nextStatus] || formatLabel(nextStatus)

    const confirmed = window.confirm(
      `Change order ${selectedOrder.order_number} to "${label}"?`,
    )

    if (!confirmed) return

    setActionBusy(true)
    setError('')
    setNotice('')

    try {
      const updatedOrder = await apiRequest(
        `/orders/${selectedOrder.id}/status`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        },
      )

      setSelectedOrder(updatedOrder)
      setNotice(`Order ${updatedOrder.order_number} updated to ${label}.`)

      await loadOrders()

      if (onDataChanged) {
        await onDataChanged()
      }
    } catch (err) {
      setError(err.message || 'Unable to update this order.')
    } finally {
      setActionBusy(false)
    }
  }

  function changeFilter(setter, value) {
    setter(value)
    setPage(1)
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <section className="zq-sales-orders">
      <div className="zq-sales-heading">
        <div>
          <span className="zq-sales-eyebrow">SALES MANAGEMENT</span>
          <h2>Sales orders</h2>
          <p>
            {readOnly
              ? 'View customer purchases and order fulfilment information.'
              : 'View customer purchases and manage order fulfilment.'}
          </p>
        </div>

        <button
          type="button"
          className="zq-sales-refresh"
          onClick={() => {
            setNotice('')
            loadOrders()
          }}
          disabled={loading || actionBusy}
        >
          {loading ? 'Refreshing...' : 'Refresh orders'}
        </button>
      </div>

      {readOnly && (
        <div className="zq-sales-alert" role="status">
          View-only access: you can inspect sales orders and customer
          information, but you cannot change order statuses.
        </div>
      )}

      {error && (
        <div className="zq-sales-alert error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="zq-sales-alert success" role="status">
          {notice}
        </div>
      )}

      <div className="zq-sales-stats">
        <article className="zq-sales-stat">
          <span>Total orders</span>
          <strong>{summary.total}</strong>
          <small>Across all pages</small>
        </article>

        <article className="zq-sales-stat">
          <span>Pending</span>
          <strong>{summary.pending}</strong>
          <small>On this page</small>
        </article>

        <article className="zq-sales-stat">
          <span>Processing</span>
          <strong>{summary.processing}</strong>
          <small>On this page</small>
        </article>

        <article className="zq-sales-stat">
          <span>Completed</span>
          <strong>{summary.completed}</strong>
          <small>On this page</small>
        </article>
      </div>

      <div className="zq-sales-toolbar">
        <input
          type="search"
          value={search}
          onChange={(event) => changeFilter(setSearch, event.target.value)}
          placeholder="Search order number, customer, email or phone..."
          aria-label="Search sales orders"
        />

        <select
          value={statusFilter}
          onChange={(event) => changeFilter(setStatusFilter, event.target.value)}
          aria-label="Filter by order status"
        >
          <option value="all">All statuses</option>
          {Object.entries(STATUS_LABELS).map(([value, label]) => (
            <option value={value} key={value}>{label}</option>
          ))}
        </select>

        <select
          value={sourceFilter}
          onChange={(event) => changeFilter(setSourceFilter, event.target.value)}
          aria-label="Filter by order source"
        >
          <option value="all">All sources</option>
          <option value="online">Online store</option>
          <option value="physical_store">Physical store</option>
        </select>
      </div>

      <div className="zq-sales-layout">
        <div className="zq-sales-list-panel">
          <div className="zq-sales-panel-heading">
            <div>
              <h3>Order list</h3>
              <p>
                Showing {filteredOrders.length} of {orders.length} orders on
                this page
              </p>
            </div>
          </div>

          {loading ? (
            <div className="zq-sales-empty">Loading sales orders...</div>
          ) : filteredOrders.length === 0 ? (
            <div className="zq-sales-empty">
              No orders match your search or filters.
            </div>
          ) : (
            <div className="zq-sales-table-wrap">
              <table className="zq-sales-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Customer</th>
                    <th>Source</th>
                    <th>Status</th>
                    <th>Payment</th>
                    <th>Total</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map((order) => (
                    <tr
                      key={order.id}
                      className={
                        selectedOrder?.id === order.id ? 'selected' : ''
                      }
                    >
                      <td>
                        <strong>{order.order_number}</strong>
                        <small>{formatDate(order.created_at)}</small>
                      </td>
                      <td>
                        <strong>{order.customer_name}</strong>
                        <small>{order.customer_phone}</small>
                      </td>
                      <td>{formatLabel(order.source)}</td>
                      <td>
                        <span className={`zq-sales-badge ${statusClass(order.status)}`}>
                          {STATUS_LABELS[order.status] || formatLabel(order.status)}
                        </span>
                      </td>
                      <td>
                        <span className={`zq-sales-payment ${statusClass(order.payment_status)}`}>
                          {PAYMENT_LABELS[order.payment_status] || formatLabel(order.payment_status)}
                        </span>
                      </td>
                      <td className="zq-sales-total">
                        {formatPrice(order.total_amount, order.currency_code)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="zq-sales-view-button"
                          onClick={() => openOrder(order.id)}
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="zq-sales-pagination">
            <span>
              Page {page} of {totalPages}
            </span>
            <div>
              <button
                type="button"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={page <= 1 || loading}
              >
                Previous
              </button>
              <button
                type="button"
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                disabled={page >= totalPages || loading}
              >
                Next
              </button>
            </div>
          </div>
        </div>

        <aside className="zq-sales-detail-panel">
          <div className="zq-sales-panel-heading">
            <div>
              <h3>Order details</h3>
              <p>Choose an order to view its information.</p>
            </div>
          </div>

          {detailLoading ? (
            <div className="zq-sales-empty">Loading order details...</div>
          ) : !selectedOrder ? (
            <div className="zq-sales-empty">
              Select an order from the list to see its details and available
              information.
            </div>
          ) : (
            <div className="zq-sales-detail-content">
              <div className="zq-sales-detail-number">
                <span>{selectedOrder.order_number}</span>
                <strong>
                  {formatPrice(
                    selectedOrder.total_amount,
                    selectedOrder.currency_code,
                  )}
                </strong>
              </div>

              <div className="zq-sales-detail-section">
                <h4>Order information</h4>
                <dl>
                  <div>
                    <dt>Order date</dt>
                    <dd>{formatDate(selectedOrder.created_at)}</dd>
                  </div>
                  <div>
                    <dt>Source</dt>
                    <dd>{formatLabel(selectedOrder.source)}</dd>
                  </div>
                  <div>
                    <dt>Fulfilment</dt>
                    <dd>{formatLabel(selectedOrder.fulfillment_method)}</dd>
                  </div>
                  <div>
                    <dt>Order status</dt>
                    <dd>
                      {STATUS_LABELS[selectedOrder.status]
                        || formatLabel(selectedOrder.status)}
                    </dd>
                  </div>
                  <div>
                    <dt>Payment status</dt>
                    <dd>
                      {PAYMENT_LABELS[selectedOrder.payment_status]
                        || formatLabel(selectedOrder.payment_status)}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="zq-sales-detail-section">
                <h4>Customer</h4>
                <dl>
                  <div>
                    <dt>Name</dt>
                    <dd>{selectedOrder.customer_name}</dd>
                  </div>
                  <div>
                    <dt>Email</dt>
                    <dd>{selectedOrder.customer_email || 'Not provided'}</dd>
                  </div>
                  <div>
                    <dt>Phone</dt>
                    <dd>{selectedOrder.customer_phone}</dd>
                  </div>
                  {selectedOrder.delivery_address && (
                    <div>
                      <dt>Delivery address</dt>
                      <dd>{selectedOrder.delivery_address}</dd>
                    </div>
                  )}
                </dl>
              </div>

              <div className="zq-sales-detail-section">
                <h4>Items ({selectedOrder.items?.length || 0})</h4>
                <div className="zq-sales-items">
                  {(selectedOrder.items || []).map((item) => (
                    <div className="zq-sales-item" key={item.id}>
                      <div>
                        <strong>{item.product_name}</strong>
                        <small>
                          {item.product_sku} · Qty {item.quantity}
                        </small>
                        <small>
                          {formatPrice(item.unit_price, selectedOrder.currency_code)}
                          {' '}each
                        </small>
                      </div>
                      <strong>
                        {formatPrice(item.line_total, selectedOrder.currency_code)}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>

              <div className="zq-sales-detail-section zq-sales-totals">
                <div>
                  <span>Subtotal</span>
                  <strong>
                    {formatPrice(selectedOrder.subtotal, selectedOrder.currency_code)}
                  </strong>
                </div>
                <div>
                  <span>Discount</span>
                  <strong>
                    {formatPrice(selectedOrder.discount_amount, selectedOrder.currency_code)}
                  </strong>
                </div>
                <div>
                  <span>Delivery fee</span>
                  <strong>
                    {formatPrice(selectedOrder.delivery_fee, selectedOrder.currency_code)}
                  </strong>
                </div>
                <div className="grand-total">
                  <span>Total</span>
                  <strong>
                    {formatPrice(selectedOrder.total_amount, selectedOrder.currency_code)}
                  </strong>
                </div>
              </div>

              {selectedOrder.notes && (
                <div className="zq-sales-detail-section">
                  <h4>Order notes</h4>
                  <p className="zq-sales-notes">{selectedOrder.notes}</p>
                </div>
              )}

              <div className="zq-sales-actions">
                <h4>
                  {readOnly ? 'Order status' : 'Available actions'}
                </h4>

                {readOnly ? (
                  <p className="zq-sales-no-actions">
                    This account has view-only access. Order status changes
                    are restricted to authorised sales management staff.
                  </p>
                ) : getAvailableActions(selectedOrder).length === 0 ? (
                  <p className="zq-sales-no-actions">
                    No further status changes are available for this order.
                  </p>
                ) : (
                  <div className="zq-sales-action-buttons">
                    {getAvailableActions(selectedOrder).map((nextStatus) => (
                      <button
                        type="button"
                        key={nextStatus}
                        className={
                          nextStatus === 'cancelled'
                            ? 'danger'
                            : 'primary'
                        }
                        disabled={actionBusy}
                        onClick={() => updateStatus(nextStatus)}
                      >
                        {actionBusy
                          ? 'Updating...'
                          : nextStatus === 'ready_for_collection'
                            ? 'Mark ready for collection'
                            : nextStatus === 'shipped'
                              ? 'Mark as shipped'
                              : nextStatus === 'completed'
                                ? 'Complete order'
                                : nextStatus === 'confirmed'
                                  ? 'Confirm order'
                                  : nextStatus === 'processing'
                                    ? 'Start processing'
                                    : 'Cancel order'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </section>
  )
}

export default SalesOrderManagement