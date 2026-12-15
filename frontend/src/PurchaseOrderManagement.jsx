
import { useCallback, useEffect, useMemo, useState } from 'react'
import './PurchaseOrderManagement.css'

const API_BASE_URL = '/api'

const EMPTY_FORM = {
  supplier_id: '',
  inventory_location_id: '',
  currency_code: 'ZAR',
  expected_delivery_at: '',
  notes: '',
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
    throw new Error(
      data?.detail || `Request failed (${response.status}).`,
    )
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
  if (!value) return 'Not specified'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return 'Not specified'

  return new Intl.DateTimeFormat('en-ZA', {
    dateStyle: 'medium',
  }).format(date)
}

function formatDateTime(value) {
  if (!value) return 'Not recorded'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return 'Not recorded'

  return new Intl.DateTimeFormat('en-ZA', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function formatStatus(status) {
  return String(status || 'unknown')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function statusClass(status) {
  const classes = {
    draft: 'draft',
    submitted: 'submitted',
    partially_received: 'partial',
    received: 'received',
    cancelled: 'cancelled',
  }

  return classes[status] || 'draft'
}

function PurchaseOrderManagement({ token, refreshKey = 0, onDataChanged }) {
  const [orders, setOrders] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [locations, setLocations] = useState([])
  const [supplierProducts, setSupplierProducts] = useState([])

  const [selectedOrder, setSelectedOrder] = useState(null)
  const [statusFilter, setStatusFilter] = useState('all')
  const [search, setSearch] = useState('')

  const [showCreateForm, setShowCreateForm] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [orderItems, setOrderItems] = useState([])

  const [receiptNumber, setReceiptNumber] = useState('')
  const [deliveryReference, setDeliveryReference] = useState('')
  const [receiptNotes, setReceiptNotes] = useState('')
  const [receiptQuantities, setReceiptQuantities] = useState({})

  const [loading, setLoading] = useState(true)
  const [loadingProducts, setLoadingProducts] = useState(false)
  const [saving, setSaving] = useState(false)
  const [actionBusy, setActionBusy] = useState(false)

  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadOrders = useCallback(async () => {
    const data = await apiRequest(
      '/purchase-orders?limit=200&offset=0',
      token,
    )

    setOrders(Array.isArray(data) ? data : [])
  }, [token])

  const loadInitialData = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const [supplierData, locationData, orderData] = await Promise.all([
        apiRequest('/suppliers', token),
        apiRequest('/inventory/locations', token),
        apiRequest('/purchase-orders?limit=200&offset=0', token),
      ])

      setSuppliers(
        Array.isArray(supplierData)
          ? supplierData.filter((supplier) => supplier.is_active)
          : [],
      )

      setLocations(
        Array.isArray(locationData)
          ? locationData.filter((location) => location.is_active)
          : [],
      )

      setOrders(Array.isArray(orderData) ? orderData : [])
    } catch (err) {
      setError(err.message || 'Unable to load purchase-order information.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    loadInitialData()
  }, [loadInitialData, refreshKey])

  useEffect(() => {
    let cancelled = false

    async function loadSupplierProducts() {
      if (!form.supplier_id) {
        setSupplierProducts([])
        setOrderItems([])
        return
      }

      setLoadingProducts(true)
      setError('')

      try {
        const data = await apiRequest(
          `/suppliers/${form.supplier_id}/products`,
          token,
        )

        if (!cancelled) {
          setSupplierProducts(Array.isArray(data) ? data : [])
          setOrderItems([])
        }
      } catch (err) {
        if (!cancelled) {
          setSupplierProducts([])
          setError(err.message || 'Unable to load this supplier’s products.')
        }
      } finally {
        if (!cancelled) setLoadingProducts(false)
      }
    }

    loadSupplierProducts()

    return () => {
      cancelled = true
    }
  }, [form.supplier_id, token])

  const filteredOrders = useMemo(() => {
    const query = search.trim().toLowerCase()

    return orders.filter((order) => {
      const matchesStatus = (
        statusFilter === 'all' || order.status === statusFilter
      )

      const supplier = suppliers.find(
        (entry) => Number(entry.id) === Number(order.supplier_id),
      )

      const matchesSearch = !query || [
        order.order_number,
        supplier?.name,
        String(order.id),
      ].some((value) => String(value || '').toLowerCase().includes(query))

      return matchesStatus && matchesSearch
    })
  }, [orders, statusFilter, search, suppliers])

  const orderSummary = useMemo(() => ({
    total: orders.length,
    draft: orders.filter((order) => order.status === 'draft').length,
    outstanding: orders.filter(
      (order) => ['submitted', 'partially_received'].includes(order.status),
    ).length,
    received: orders.filter((order) => order.status === 'received').length,
  }), [orders])

  function updateForm(field, value) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }))
  }

  function startCreateForm() {
    setSelectedOrder(null)
    setShowCreateForm(true)
    setForm(EMPTY_FORM)
    setOrderItems([])
    setSupplierProducts([])
    setError('')
    setNotice('')
  }

  function closeCreateForm() {
    setShowCreateForm(false)
    setForm(EMPTY_FORM)
    setOrderItems([])
    setSupplierProducts([])
    setError('')
  }

  function addProduct(productId) {
    const supplierProduct = supplierProducts.find(
      (entry) => Number(entry.product_id) === Number(productId),
    )

    if (!supplierProduct) return

    if (orderItems.some(
      (item) => Number(item.product_id) === Number(productId),
    )) {
      setError('This product is already in the purchase order.')
      return
    }

    const currency = String(supplierProduct.currency_code || 'ZAR').toUpperCase()

    if (orderItems.length > 0 && currency !== form.currency_code) {
      setError(
        `This product uses ${currency}. All products in one purchase order must use the same currency.`,
      )
      return
    }

    setForm((current) => ({
      ...current,
      currency_code: currency,
    }))

    setOrderItems((current) => [
      ...current,
      {
        product_id: supplierProduct.product_id,
        product_name: supplierProduct.product?.name || 'Product',
        product_sku: supplierProduct.product?.sku || '',
        supplier_sku: supplierProduct.supplier_sku || '',
        unit_cost: String(supplierProduct.unit_cost ?? '0.00'),
        currency_code: currency,
        minimum_order_quantity: Number(
          supplierProduct.minimum_order_quantity || 1,
        ),
        quantity_ordered: String(
          supplierProduct.minimum_order_quantity || 1,
        ),
      },
    ])

    setError('')
  }

  function updateOrderItem(productId, field, value) {
    setOrderItems((current) => current.map((item) => (
      Number(item.product_id) === Number(productId)
        ? { ...item, [field]: value }
        : item
    )))
  }

  function removeOrderItem(productId) {
    setOrderItems((current) => current.filter(
      (item) => Number(item.product_id) !== Number(productId),
    ))
  }

  const orderSubtotal = orderItems.reduce((total, item) => {
    const quantity = Number(item.quantity_ordered || 0)
    const cost = Number(item.unit_cost || 0)

    return total + quantity * cost
  }, 0)

  async function createPurchaseOrder(event) {
    event.preventDefault()
    setError('')
    setNotice('')

    if (!form.supplier_id || !form.inventory_location_id) {
      setError('Select a supplier and an inventory location.')
      return
    }

    if (orderItems.length === 0) {
      setError('Add at least one product to the purchase order.')
      return
    }

    for (const item of orderItems) {
      const quantity = Number(item.quantity_ordered)
      const cost = Number(item.unit_cost)

      if (
        !Number.isInteger(quantity)
        || quantity < item.minimum_order_quantity
      ) {
        setError(
          `${item.product_name} requires a minimum quantity of ${item.minimum_order_quantity}.`,
        )
        return
      }

      if (!Number.isFinite(cost) || cost < 0) {
        setError(`Enter a valid unit cost for ${item.product_name}.`)
        return
      }

      if (item.currency_code !== form.currency_code) {
        setError('All products must use the same currency.')
        return
      }
    }

    setSaving(true)

    try {
      const payload = {
        supplier_id: Number(form.supplier_id),
        inventory_location_id: Number(form.inventory_location_id),
        currency_code: form.currency_code,
        expected_delivery_at: form.expected_delivery_at
          ? new Date(`${form.expected_delivery_at}T12:00:00`).toISOString()
          : null,
        notes: form.notes.trim() || null,
        items: orderItems.map((item) => ({
          product_id: Number(item.product_id),
          quantity_ordered: Number(item.quantity_ordered),
          unit_cost: Number(item.unit_cost).toFixed(2),
        })),
      }

      const created = await apiRequest('/purchase-orders', token, {
        method: 'POST',
        body: JSON.stringify(payload),
      })

      await loadOrders()
      setSelectedOrder(created)
      setShowCreateForm(false)
      setForm(EMPTY_FORM)
      setOrderItems([])
      setSupplierProducts([])
      setNotice(`Purchase order ${created.order_number} was created.`)

      if (onDataChanged) onDataChanged()
    } catch (err) {
      setError(err.message || 'Unable to create the purchase order.')
    } finally {
      setSaving(false)
    }
  }

  async function openOrder(orderId) {
    setError('')
    setNotice('')
    setShowCreateForm(false)
    setSelectedOrder(null)
    setActionBusy(true)

    try {
      const data = await apiRequest(
        `/purchase-orders/${orderId}`,
        token,
      )

      setSelectedOrder(data)
      setReceiptQuantities({})
      setReceiptNumber('')
      setDeliveryReference('')
      setReceiptNotes('')
    } catch (err) {
      setError(err.message || 'Unable to open this purchase order.')
    } finally {
      setActionBusy(false)
    }
  }

  async function refreshSelectedOrder() {
    if (!selectedOrder) return

    const data = await apiRequest(
      `/purchase-orders/${selectedOrder.id}`,
      token,
    )

    setSelectedOrder(data)
    await loadOrders()
  }

  async function submitOrder() {
    if (!selectedOrder) return

    const confirmed = window.confirm(
      `Submit purchase order ${selectedOrder.order_number}? A submitted order can no longer be edited.`,
    )

    if (!confirmed) return

    setActionBusy(true)
    setError('')
    setNotice('')

    try {
      const data = await apiRequest(
        `/purchase-orders/${selectedOrder.id}/submit`,
        token,
        { method: 'POST' },
      )

      setSelectedOrder(data)
      await loadOrders()
      setNotice('Purchase order submitted successfully.')

      if (onDataChanged) onDataChanged()
    } catch (err) {
      setError(err.message || 'Unable to submit this purchase order.')
    } finally {
      setActionBusy(false)
    }
  }

  async function cancelOrder() {
    if (!selectedOrder) return

    const confirmed = window.confirm(
      `Cancel purchase order ${selectedOrder.order_number}?`,
    )

    if (!confirmed) return

    setActionBusy(true)
    setError('')
    setNotice('')

    try {
      const data = await apiRequest(
        `/purchase-orders/${selectedOrder.id}/cancel`,
        token,
        { method: 'POST' },
      )

      setSelectedOrder(data)
      await loadOrders()
      setNotice('Purchase order cancelled.')

      if (onDataChanged) onDataChanged()
    } catch (err) {
      setError(err.message || 'Unable to cancel this purchase order.')
    } finally {
      setActionBusy(false)
    }
  }

  async function recordReceipt(event) {
    event.preventDefault()

    if (!selectedOrder) return

    const receiptItems = selectedOrder.items
      .map((item) => ({
        purchase_order_item_id: item.id,
        quantity_received: Number(receiptQuantities[item.id] || 0),
      }))
      .filter((item) => item.quantity_received > 0)

    if (!receiptNumber.trim()) {
      setError('Enter the delivery receipt number.')
      return
    }

    if (receiptItems.length === 0) {
      setError('Enter a received quantity for at least one product.')
      return
    }

    for (const receiptItem of receiptItems) {
      const orderItem = selectedOrder.items.find(
        (item) => Number(item.id) === Number(receiptItem.purchase_order_item_id),
      )

      const outstanding = (
        Number(orderItem.quantity_ordered)
        - Number(orderItem.quantity_received)
      )

      if (
        !Number.isInteger(receiptItem.quantity_received)
        || receiptItem.quantity_received < 1
        || receiptItem.quantity_received > outstanding
      ) {
        setError(
          `The received quantity for ${orderItem.product_name} must be between 1 and ${outstanding}.`,
        )
        return
      }
    }

    setActionBusy(true)
    setError('')
    setNotice('')

    try {
      await apiRequest(
        `/purchase-orders/${selectedOrder.id}/receipts`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            receipt_number: receiptNumber.trim(),
            delivery_reference: deliveryReference.trim() || null,
            notes: receiptNotes.trim() || null,
            items: receiptItems,
          }),
        },
      )

      await refreshSelectedOrder()
      setReceiptNumber('')
      setDeliveryReference('')
      setReceiptNotes('')
      setReceiptQuantities({})
      setNotice('Goods receipt recorded. Inventory has been updated.')

      if (onDataChanged) onDataChanged()
    } catch (err) {
      setError(err.message || 'Unable to record this goods receipt.')
    } finally {
      setActionBusy(false)
    }
  }

  const selectedSupplier = selectedOrder
    ? suppliers.find(
      (supplier) => Number(supplier.id) === Number(selectedOrder.supplier_id),
    )
    : null

  const selectedLocation = selectedOrder
    ? locations.find(
      (location) => Number(location.id) === Number(selectedOrder.inventory_location_id),
    )
    : null

  if (loading) {
    return (
      <div className="zq-loading-panel">
        <div className="zq-loader" />
        <p>Loading purchase orders...</p>
      </div>
    )
  }

  return (
    <section className="zq-po-workspace">
      <div className="zq-po-summary-grid">
        <article className="zq-po-summary-card">
          <span>All purchase orders</span>
          <strong>{orderSummary.total}</strong>
        </article>
        <article className="zq-po-summary-card">
          <span>Draft orders</span>
          <strong>{orderSummary.draft}</strong>
        </article>
        <article className="zq-po-summary-card">
          <span>Awaiting delivery</span>
          <strong>{orderSummary.outstanding}</strong>
        </article>
        <article className="zq-po-summary-card">
          <span>Fully received</span>
          <strong>{orderSummary.received}</strong>
        </article>
      </div>

      {error && (
        <div className="zq-alert zq-alert-error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="zq-alert zq-alert-success" role="status">
          {notice}
        </div>
      )}

      {selectedOrder ? (
        <section className="zq-panel zq-po-detail-panel">
          <div className="zq-panel-heading zq-po-detail-heading">
            <div>
              <span className="zq-eyebrow">PURCHASE ORDER DETAILS</span>
              <h2>{selectedOrder.order_number}</h2>
              <span className={`zq-po-status ${statusClass(selectedOrder.status)}`}>
                {formatStatus(selectedOrder.status)}
              </span>
            </div>

            <button
              type="button"
              className="zq-secondary-button"
              onClick={() => {
                setSelectedOrder(null)
                setError('')
                setNotice('')
              }}
            >
              Back to orders
            </button>
          </div>

          <div className="zq-po-detail-grid">
            <div>
              <span>Supplier</span>
              <strong>{selectedSupplier?.name || `Supplier #${selectedOrder.supplier_id}`}</strong>
            </div>
            <div>
              <span>Receiving location</span>
              <strong>{selectedLocation?.name || `Location #${selectedOrder.inventory_location_id}`}</strong>
            </div>
            <div>
              <span>Created</span>
              <strong>{formatDateTime(selectedOrder.created_at)}</strong>
            </div>
            <div>
              <span>Expected delivery</span>
              <strong>{formatDate(selectedOrder.expected_delivery_at)}</strong>
            </div>
            <div>
              <span>Order date</span>
              <strong>{formatDateTime(selectedOrder.ordered_at)}</strong>
            </div>
            <div>
              <span>Order total</span>
              <strong>{formatPrice(selectedOrder.total_amount, selectedOrder.currency_code)}</strong>
            </div>
          </div>

          {selectedOrder.notes && (
            <div className="zq-po-notes">
              <strong>Order notes</strong>
              <p>{selectedOrder.notes}</p>
            </div>
          )}

          <div className="zq-po-section-heading">
            <div>
              <h3>Ordered products</h3>
              <p>Track quantities ordered and received.</p>
            </div>
            <strong>
              {formatPrice(selectedOrder.subtotal, selectedOrder.currency_code)}
            </strong>
          </div>

          <div className="zq-table-wrap">
            <table className="zq-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>SKU</th>
                  <th>Ordered</th>
                  <th>Received</th>
                  <th>Outstanding</th>
                  <th>Unit cost</th>
                  <th>Line total</th>
                </tr>
              </thead>
              <tbody>
                {selectedOrder.items.map((item) => {
                  const outstanding = (
                    Number(item.quantity_ordered)
                    - Number(item.quantity_received)
                  )

                  return (
                    <tr key={item.id}>
                      <td><strong>{item.product_name}</strong></td>
                      <td>{item.product_sku}</td>
                      <td>{item.quantity_ordered}</td>
                      <td>{item.quantity_received}</td>
                      <td>
                        <span className={outstanding > 0 ? 'zq-po-outstanding' : 'zq-po-complete'}>
                          {outstanding}
                        </span>
                      </td>
                      <td>{formatPrice(item.unit_cost, selectedOrder.currency_code)}</td>
                      <td>{formatPrice(item.line_total, selectedOrder.currency_code)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {selectedOrder.status === 'draft' && (
            <div className="zq-po-action-bar">
              <p>This order is a draft. Submit it when it is ready to be sent to the supplier.</p>
              <div>
                <button
                  type="button"
                  className="zq-secondary-button zq-po-danger-button"
                  onClick={cancelOrder}
                  disabled={actionBusy}
                >
                  Cancel order
                </button>
                <button
                  type="button"
                  className="zq-primary-button"
                  onClick={submitOrder}
                  disabled={actionBusy}
                >
                  {actionBusy ? 'Please wait...' : 'Submit purchase order'}
                </button>
              </div>
            </div>
          )}

          {selectedOrder.status === 'submitted' && (
            <div className="zq-po-action-bar">
              <p>This order has been submitted and is awaiting delivery.</p>
              <button
                type="button"
                className="zq-secondary-button zq-po-danger-button"
                onClick={cancelOrder}
                disabled={actionBusy}
              >
                Cancel order
              </button>
            </div>
          )}

          {['submitted', 'partially_received'].includes(selectedOrder.status) && (
            <section className="zq-po-receipt-section">
              <div className="zq-po-section-heading">
                <div>
                  <h3>Record a delivery</h3>
                  <p>Enter only the quantities that arrived in this delivery.</p>
                </div>
              </div>

              <form onSubmit={recordReceipt}>
                <div className="zq-table-wrap">
                  <table className="zq-table zq-po-receipt-table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Outstanding</th>
                        <th>Received in this delivery</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedOrder.items.map((item) => {
                        const outstanding = (
                          Number(item.quantity_ordered)
                          - Number(item.quantity_received)
                        )

                        return (
                          <tr key={item.id}>
                            <td>
                              <strong>{item.product_name}</strong>
                              <span className="zq-field-help">{item.product_sku}</span>
                            </td>
                            <td>{outstanding}</td>
                            <td>
                              <input
                                className="zq-po-quantity-input"
                                type="number"
                                min="0"
                                max={outstanding}
                                step="1"
                                value={receiptQuantities[item.id] ?? ''}
                                onChange={(event) => setReceiptQuantities(
                                  (current) => ({
                                    ...current,
                                    [item.id]: event.target.value,
                                  }),
                                )}
                                disabled={outstanding <= 0 || actionBusy}
                                aria-label={`Received quantity for ${item.product_name}`}
                              />
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="zq-po-form-grid">
                  <div className="zq-form-field">
                    <label htmlFor="po-receipt-number">Receipt number *</label>
                    <input
                      id="po-receipt-number"
                      value={receiptNumber}
                      onChange={(event) => setReceiptNumber(event.target.value)}
                      maxLength="80"
                      placeholder="Supplier delivery note number"
                      required
                    />
                  </div>

                  <div className="zq-form-field">
                    <label htmlFor="po-delivery-reference">Delivery reference</label>
                    <input
                      id="po-delivery-reference"
                      value={deliveryReference}
                      onChange={(event) => setDeliveryReference(event.target.value)}
                      maxLength="150"
                      placeholder="Optional reference"
                    />
                  </div>

                  <div className="zq-form-field zq-po-full-width">
                    <label htmlFor="po-receipt-notes">Delivery notes</label>
                    <textarea
                      id="po-receipt-notes"
                      rows="3"
                      value={receiptNotes}
                      onChange={(event) => setReceiptNotes(event.target.value)}
                      placeholder="Optional notes about this delivery"
                    />
                  </div>
                </div>

                <div className="zq-po-form-actions">
                  <button
                    type="submit"
                    className="zq-primary-button"
                    disabled={actionBusy}
                  >
                    {actionBusy ? 'Recording delivery...' : 'Record goods received'}
                  </button>
                </div>
              </form>
            </section>
          )}

          {selectedOrder.receipts?.length > 0 && (
            <section className="zq-po-history-section">
              <div className="zq-po-section-heading">
                <div>
                  <h3>Delivery history</h3>
                  <p>Goods receipts recorded against this order.</p>
                </div>
              </div>

              {selectedOrder.receipts.map((receipt) => (
                <article className="zq-po-receipt-card" key={receipt.id}>
                  <div>
                    <strong>{receipt.receipt_number}</strong>
                    <span>{formatDateTime(receipt.received_at)}</span>
                  </div>
                  <div>
                    <strong>{receipt.items.reduce(
                      (sum, item) => sum + Number(item.quantity_received || 0),
                      0,
                    )} units received</strong>
                    <span>{receipt.delivery_reference || 'No delivery reference'}</span>
                  </div>
                  {receipt.notes && <p>{receipt.notes}</p>}
                </article>
              ))}
            </section>
          )}
        </section>
      ) : showCreateForm ? (
        <section className="zq-panel zq-po-create-panel">
          <div className="zq-panel-heading">
            <div>
              <span className="zq-eyebrow">NEW PURCHASE ORDER</span>
              <h2>Create a purchase order</h2>
              <p>Select a supplier, choose its products and enter the quantities.</p>
            </div>
            <button
              type="button"
              className="zq-secondary-button"
              onClick={closeCreateForm}
              disabled={saving}
            >
              Close
            </button>
          </div>

          <form onSubmit={createPurchaseOrder}>
            <div className="zq-po-form-grid">
              <div className="zq-form-field">
                <label htmlFor="po-supplier">Supplier *</label>
                <select
                  id="po-supplier"
                  value={form.supplier_id}
                  onChange={(event) => updateForm('supplier_id', event.target.value)}
                  required
                >
                  <option value="">Select a supplier</option>
                  {suppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name} ({supplier.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="zq-form-field">
                <label htmlFor="po-location">Receive stock at *</label>
                <select
                  id="po-location"
                  value={form.inventory_location_id}
                  onChange={(event) => updateForm('inventory_location_id', event.target.value)}
                  required
                >
                  <option value="">Select an inventory location</option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name} — {location.channel === 'online_store' ? 'Online store' : 'Physical store'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="zq-form-field">
                <label htmlFor="po-currency">Order currency</label>
                <select
                  id="po-currency"
                  value={form.currency_code}
                  onChange={(event) => updateForm('currency_code', event.target.value)}
                  disabled={orderItems.length > 0}
                >
                  <option value="ZAR">ZAR — South African Rand</option>
                  <option value="USD">USD — US Dollar</option>
                  <option value="EUR">EUR — Euro</option>
                  <option value="GBP">GBP — British Pound</option>
                </select>
                {orderItems.length > 0 && (
                  <small className="zq-field-help">
                    Currency is set by the selected supplier products.
                  </small>
                )}
              </div>

              <div className="zq-form-field">
                <label htmlFor="po-expected-date">Expected delivery date</label>
                <input
                  id="po-expected-date"
                  type="date"
                  value={form.expected_delivery_at}
                  onChange={(event) => updateForm('expected_delivery_at', event.target.value)}
                />
              </div>

              <div className="zq-form-field zq-po-full-width">
                <label htmlFor="po-notes">Order notes</label>
                <textarea
                  id="po-notes"
                  rows="3"
                  value={form.notes}
                  onChange={(event) => updateForm('notes', event.target.value)}
                  placeholder="Optional instructions or notes for this order"
                />
              </div>
            </div>

            <div className="zq-po-section-heading">
              <div>
                <h3>Supplier products</h3>
                <p>
                  {form.supplier_id
                    ? 'Add the products you want to order.'
                    : 'Choose a supplier first to see its registered products.'}
                </p>
              </div>
            </div>

            {!form.supplier_id ? (
              <div className="zq-empty-state">
                <strong>No supplier selected</strong>
                <p>Choose a supplier above to load its product list.</p>
              </div>
            ) : loadingProducts ? (
              <div className="zq-loading-panel">
                <div className="zq-loader" />
                <p>Loading supplier products...</p>
              </div>
            ) : supplierProducts.length === 0 ? (
              <div className="zq-empty-state">
                <strong>No products registered with this supplier</strong>
                <p>Open Supplier management and link products to this supplier first.</p>
              </div>
            ) : (
              <div className="zq-po-product-picker">
                {supplierProducts.map((supplierProduct) => {
                  const product = supplierProduct.product
                  const alreadyAdded = orderItems.some(
                    (item) => Number(item.product_id) === Number(supplierProduct.product_id),
                  )
                  const currency = String(supplierProduct.currency_code || 'ZAR').toUpperCase()
                  const currencyMatches = orderItems.length === 0
                    || currency === form.currency_code

                  return (
                    <article className="zq-po-product-option" key={supplierProduct.id}>
                      <div>
                        <strong>{product?.name || `Product #${supplierProduct.product_id}`}</strong>
                        <span>
                          {product?.sku || 'No SKU'}
                          {supplierProduct.supplier_sku
                            ? ` · Supplier SKU: ${supplierProduct.supplier_sku}`
                            : ''}
                        </span>
                        <small>
                          Minimum: {supplierProduct.minimum_order_quantity}
                          {' · '}
                          {formatPrice(supplierProduct.unit_cost, currency)}
                        </small>
                      </div>
                      <button
                        type="button"
                        className="zq-table-action"
                        onClick={() => addProduct(supplierProduct.product_id)}
                        disabled={alreadyAdded || !currencyMatches}
                      >
                        {alreadyAdded ? 'Added' : 'Add product'}
                      </button>
                    </article>
                  )
                })}
              </div>
            )}

            {orderItems.length > 0 && (
              <section className="zq-po-selected-products">
                <div className="zq-po-section-heading">
                  <div>
                    <h3>Products in this order</h3>
                    <p>Adjust the quantities and unit costs before creating the order.</p>
                  </div>
                </div>

                <div className="zq-table-wrap">
                  <table className="zq-table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Minimum</th>
                        <th>Quantity</th>
                        <th>Unit cost</th>
                        <th>Line total</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {orderItems.map((item) => (
                        <tr key={item.product_id}>
                          <td>
                            <strong>{item.product_name}</strong>
                            <span className="zq-field-help">{item.product_sku}</span>
                          </td>
                          <td>{item.minimum_order_quantity}</td>
                          <td>
                            <input
                              className="zq-po-quantity-input"
                              type="number"
                              min={item.minimum_order_quantity}
                              step="1"
                              value={item.quantity_ordered}
                              onChange={(event) => updateOrderItem(
                                item.product_id,
                                'quantity_ordered',
                                event.target.value,
                              )}
                              required
                            />
                          </td>
                          <td>
                            <input
                              className="zq-po-cost-input"
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.unit_cost}
                              onChange={(event) => updateOrderItem(
                                item.product_id,
                                'unit_cost',
                                event.target.value,
                              )}
                              required
                            />
                          </td>
                          <td>
                            <strong>
                              {formatPrice(
                                Number(item.quantity_ordered || 0)
                                  * Number(item.unit_cost || 0),
                                form.currency_code,
                              )}
                            </strong>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="zq-table-action zq-po-remove-button"
                              onClick={() => removeOrderItem(item.product_id)}
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="zq-po-total-row">
                  <span>Estimated order total</span>
                  <strong>{formatPrice(orderSubtotal, form.currency_code)}</strong>
                </div>
              </section>
            )}

            <div className="zq-po-form-actions">
              <button
                type="button"
                className="zq-secondary-button"
                onClick={closeCreateForm}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="zq-primary-button"
                disabled={saving || loadingProducts || orderItems.length === 0}
              >
                {saving ? 'Creating order...' : 'Create draft purchase order'}
              </button>
            </div>
          </form>
        </section>
      ) : (
        <section className="zq-panel">
          <div className="zq-panel-heading zq-po-list-heading">
            <div>
              <span className="zq-eyebrow">SUPPLIER PROCUREMENT</span>
              <h2>Purchase orders</h2>
              <p>Create supplier orders and track incoming stock.</p>
            </div>
            <button
              type="button"
              className="zq-primary-button"
              onClick={startCreateForm}
            >
              + New purchase order
            </button>
          </div>

          <div className="zq-po-filters">
            <input
              className="zq-search-input"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search order number or supplier..."
              aria-label="Search purchase orders"
            />

            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              aria-label="Filter purchase orders by status"
            >
              <option value="all">All statuses</option>
              <option value="draft">Draft</option>
              <option value="submitted">Submitted</option>
              <option value="partially_received">Partially received</option>
              <option value="received">Received</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="zq-empty-state">
              <strong>
                {orders.length === 0
                  ? 'No purchase orders yet'
                  : 'No matching purchase orders'}
              </strong>
              <p>
                {orders.length === 0
                  ? 'Create your first purchase order to start tracking supplier deliveries.'
                  : 'Try another search term or status filter.'}
              </p>
            </div>
          ) : (
            <div className="zq-table-wrap">
              <table className="zq-table zq-po-orders-table">
                <thead>
                  <tr>
                    <th>Order number</th>
                    <th>Supplier</th>
                    <th>Created</th>
                    <th>Expected delivery</th>
                    <th>Products</th>
                    <th>Total</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map((order) => {
                    const supplier = suppliers.find(
                      (entry) => Number(entry.id) === Number(order.supplier_id),
                    )

                    return (
                      <tr key={order.id}>
                        <td><strong>{order.order_number}</strong></td>
                        <td>{supplier?.name || `Supplier #${order.supplier_id}`}</td>
                        <td>{formatDate(order.created_at)}</td>
                        <td>{formatDate(order.expected_delivery_at)}</td>
                        <td>{order.items?.length || 0}</td>
                        <td>
                          <strong>{formatPrice(order.total_amount, order.currency_code)}</strong>
                        </td>
                        <td>
                          <span className={`zq-po-status ${statusClass(order.status)}`}>
                            {formatStatus(order.status)}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="zq-table-action"
                            onClick={() => openOrder(order.id)}
                            disabled={actionBusy}
                          >
                            View order
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </section>
  )
}

export default PurchaseOrderManagement
