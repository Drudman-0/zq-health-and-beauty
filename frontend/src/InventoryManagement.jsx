
import { useEffect, useMemo, useState } from 'react'

const API_BASE_URL = '/api'

const EMPTY_LOCATION = {
  code: '',
  name: '',
  channel: 'physical_store',
}

const EMPTY_STOCK = {
  product_id: '',
  location_id: '',
  quantity_on_hand: '0',
  reorder_level: '5',
  reason: '',
}

const EMPTY_ADJUSTMENT = {
  quantity_change: '0',
  reorder_level: '',
  reason: '',
}

const EMPTY_TRANSFER = {
  product_id: '',
  source_location_id: '',
  destination_location_id: '',
  quantity: '1',
  reason: '',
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

function formatNumber(value) {
  return new Intl.NumberFormat('en-ZA').format(Number(value || 0))
}

function getChannelLabel(channel) {
  return channel === 'online_store' ? 'Online store' : 'Physical store'
}

function getProductList(data) {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.items)) return data.items
  if (Array.isArray(data?.products)) return data.products
  if (Array.isArray(data?.results)) return data.results
  return []
}

function getAvailableQuantity(item) {
  return Number(item.available_quantity ?? 0)
}

function isOutOfStock(item) {
  return getAvailableQuantity(item) <= 0
}

function isLowStock(item) {
  const available = getAvailableQuantity(item)
  return available > 0 && available <= Number(item.reorder_level || 0)
}

function isHealthyStock(item) {
  return !isOutOfStock(item) && !isLowStock(item)
}

function getStockStatus(item) {
  if (isOutOfStock(item)) return 'out'
  if (isLowStock(item)) return 'low'
  return 'healthy'
}

function getStockStatusLabel(item) {
  const status = getStockStatus(item)

  if (status === 'out') return 'Out of stock'
  if (status === 'low') return 'Low stock'
  return 'Healthy'
}

function getProductName(product, productId) {
  return product?.name || `Product #${productId}`
}

function InventoryManagement({
  token,
  locations = [],
  stock = [],
  onDataChanged,
  readOnly = false,
}) {
  const [showLocationForm, setShowLocationForm] = useState(false)
  const [showStockForm, setShowStockForm] = useState(false)
  const [showTransferForm, setShowTransferForm] = useState(false)

  const [locationForm, setLocationForm] = useState(EMPTY_LOCATION)
  const [stockForm, setStockForm] = useState(EMPTY_STOCK)
  const [transferForm, setTransferForm] = useState(EMPTY_TRANSFER)

  const [selectedAdjustment, setSelectedAdjustment] = useState(null)
  const [adjustmentForm, setAdjustmentForm] = useState(EMPTY_ADJUSTMENT)

  const [products, setProducts] = useState([])
  const [loadingProducts, setLoadingProducts] = useState(false)
  const [productsLoaded, setProductsLoaded] = useState(false)
  const [productError, setProductError] = useState('')

  const [savingLocation, setSavingLocation] = useState(false)
  const [savingStock, setSavingStock] = useState(false)
  const [savingAdjustment, setSavingAdjustment] = useState(false)
  const [savingTransfer, setSavingTransfer] = useState(false)

  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [search, setSearch] = useState('')
  const [locationFilter, setLocationFilter] = useState('all')
  const [stockStatusFilter, setStockStatusFilter] = useState('all')

  useEffect(() => {
    let cancelled = false

    async function loadProducts() {
      setLoadingProducts(true)
      setProductError('')

      try {
        // Public catalogue endpoint allows read-only staff to load active products.
        const data = await apiRequest(
          '/catalog/products',
          token,
        )

        if (!cancelled) {
          setProducts(getProductList(data))
          setProductsLoaded(true)
        }
      } catch (err) {
        if (!cancelled) {
          setProductError(err.message || 'Unable to load catalogue products.')
        }
      } finally {
        if (!cancelled) {
          setLoadingProducts(false)
        }
      }
    }

    loadProducts()

    return () => {
      cancelled = true
    }
  }, [token])

  const totalOnHand = stock.reduce(
    (total, item) => total + Number(item.quantity_on_hand || 0),
    0,
  )

  const totalReserved = stock.reduce(
    (total, item) => total + Number(item.reserved_quantity || 0),
    0,
  )

  const totalAvailable = stock.reduce(
    (total, item) => total + getAvailableQuantity(item),
    0,
  )

  const trackedProductCount = new Set(
    stock.map((item) => String(item.product_id)),
  ).size

  const outOfStockItems = stock.filter(isOutOfStock)
  const lowStockItems = stock.filter(isLowStock)
  const healthyStockItems = stock.filter(isHealthyStock)

  const outOfStockCount = outOfStockItems.length
  const lowStockCount = lowStockItems.length
  const healthyStockCount = healthyStockItems.length

  const activeLocations = locations.filter(
    (location) => location.is_active !== false,
  )

  const filteredStock = useMemo(() => {
    const query = search.trim().toLowerCase()

    return stock.filter((item) => {
      const location = locations.find(
        (entry) => String(entry.id) === String(item.location_id),
      )

      const product = products.find(
        (entry) => String(entry.id) === String(item.product_id),
      )

      const searchableText = [
        item.product_id,
        item.location_id,
        product?.name || '',
        product?.sku || '',
        product?.slug || '',
        location?.name || '',
        location?.code || '',
      ].join(' ').toLowerCase()

      const matchesSearch = !query || searchableText.includes(query)

      const matchesLocation = locationFilter === 'all'
        || String(item.location_id) === locationFilter

      const status = getStockStatus(item)

      const matchesStatus = stockStatusFilter === 'all'
        || status === stockStatusFilter

      return matchesSearch && matchesLocation && matchesStatus
    })
  }, [stock, locations, products, search, locationFilter, stockStatusFilter])

  function findProduct(productId) {
    return products.find(
      (product) => String(product.id) === String(productId),
    )
  }

  function findLocation(locationId) {
    return locations.find(
      (location) => String(location.id) === String(locationId),
    )
  }

  function updateLocationField(field, value) {
    setLocationForm((current) => ({ ...current, [field]: value }))
  }

  function updateStockField(field, value) {
    setStockForm((current) => ({ ...current, [field]: value }))
  }

  function updateAdjustmentField(field, value) {
    setAdjustmentForm((current) => ({ ...current, [field]: value }))
  }

  function updateTransferField(field, value) {
    setTransferForm((current) => ({ ...current, [field]: value }))
  }

  function closeTransferForm() {
    setShowTransferForm(false)
    setTransferForm(EMPTY_TRANSFER)
  }

  function closeLocationForm() {
    setShowLocationForm(false)
    setLocationForm(EMPTY_LOCATION)
  }

  function closeStockForm() {
    setShowStockForm(false)
    setStockForm(EMPTY_STOCK)
  }

  function closeAdjustmentForm() {
    setSelectedAdjustment(null)
    setAdjustmentForm(EMPTY_ADJUSTMENT)
  }

  function openAdjustmentForm(item) {
    if (readOnly) return

    setError('')
    setNotice('')
    setShowLocationForm(false)
    setShowStockForm(false)
    setShowTransferForm(false)
    setSelectedAdjustment(item)

    setAdjustmentForm({
      quantity_change: '0',
      reorder_level: String(item.reorder_level ?? 0),
      reason: '',
    })
  }

  function openStockFilter(status) {
    setStockStatusFilter(status)
    setError('')
    setNotice('')
  }

  async function saveLocation(event) {
    event.preventDefault()
    if (readOnly) return

    setError('')
    setNotice('')

    const code = locationForm.code.trim().toUpperCase()
    const name = locationForm.name.trim()

    if (code.length < 2) {
      setError('The location code must contain at least 2 characters.')
      return
    }

    if (name.length < 2) {
      setError('The location name must contain at least 2 characters.')
      return
    }

    setSavingLocation(true)

    try {
      await apiRequest('/inventory/locations', token, {
        method: 'POST',
        body: JSON.stringify({
          code,
          name,
          channel: locationForm.channel,
        }),
      })

      closeLocationForm()
      setNotice(`${name} has been registered successfully.`)

      if (onDataChanged) await onDataChanged()
    } catch (err) {
      setError(err.message || 'Unable to register this location.')
    } finally {
      setSavingLocation(false)
    }
  }

  async function saveStock(event) {
    event.preventDefault()
    if (readOnly) return

    setError('')
    setNotice('')

    const productId = Number(stockForm.product_id)
    const locationId = Number(stockForm.location_id)
    const quantity = Number(stockForm.quantity_on_hand)
    const reorderLevel = Number(stockForm.reorder_level)
    const reason = stockForm.reason.trim()

    if (!productId || !locationId) {
      setError('Select both a product and an inventory location.')
      return
    }

    if (!Number.isInteger(quantity) || quantity < 0) {
      setError('Starting quantity must be a whole number of zero or more.')
      return
    }

    if (!Number.isInteger(reorderLevel) || reorderLevel < 0) {
      setError('Reorder level must be a whole number of zero or more.')
      return
    }

    if (reason.length < 3) {
      setError('Please provide a reason of at least 3 characters.')
      return
    }

    setSavingStock(true)

    try {
      await apiRequest('/inventory/stock', token, {
        method: 'POST',
        body: JSON.stringify({
          product_id: productId,
          location_id: locationId,
          quantity_on_hand: quantity,
          reorder_level: reorderLevel,
          reason,
        }),
      })

      const productName = getProductName(findProduct(productId), productId)

      closeStockForm()
      setNotice(`Initial stock for ${productName} was registered successfully.`)

      if (onDataChanged) await onDataChanged()
    } catch (err) {
      setError(err.message || 'Unable to register initial stock.')
    } finally {
      setSavingStock(false)
    }
  }

  async function saveTransfer(event) {
    event.preventDefault()
    if (readOnly) return

    setError('')
    setNotice('')

    const productId = Number(transferForm.product_id)
    const sourceLocationId = Number(transferForm.source_location_id)
    const destinationLocationId = Number(transferForm.destination_location_id)
    const quantity = Number(transferForm.quantity)
    const reason = transferForm.reason.trim()

    if (!productId || !sourceLocationId || !destinationLocationId) {
      setError('Select a product, source location and destination location.')
      return
    }

    if (sourceLocationId === destinationLocationId) {
      setError('The source and destination locations must be different.')
      return
    }

    if (!Number.isInteger(quantity) || quantity <= 0) {
      setError('Transfer quantity must be a whole number greater than zero.')
      return
    }

    if (reason.length < 3) {
      setError('Please provide a reason of at least 3 characters.')
      return
    }

    const sourceInventory = stock.find(
      (item) =>
        Number(item.product_id) === productId
        && Number(item.location_id) === sourceLocationId,
    )

    if (!sourceInventory) {
      setError('There is no stock record for this product at the source location.')
      return
    }

    const available = getAvailableQuantity(sourceInventory)

    if (quantity > available) {
      setError(`Only ${formatNumber(available)} units are available at the source location.`)
      return
    }

    setSavingTransfer(true)

    try {
      const result = await apiRequest('/inventory/transfers', token, {
        method: 'POST',
        body: JSON.stringify({
          product_id: productId,
          source_location_id: sourceLocationId,
          destination_location_id: destinationLocationId,
          quantity,
          reason,
        }),
      })

      const productName = getProductName(findProduct(productId), productId)
      const reference = result?.transfer_reference
        ? ` Reference: ${result.transfer_reference}.`
        : ''

      closeTransferForm()
      setNotice(`${formatNumber(quantity)} units of ${productName} transferred successfully.${reference}`)

      if (onDataChanged) await onDataChanged()
    } catch (err) {
      setError(err.message || 'Unable to complete the stock transfer.')
    } finally {
      setSavingTransfer(false)
    }
  }

  async function saveAdjustment(event) {
    event.preventDefault()
    if (readOnly) return

    setError('')
    setNotice('')

    if (!selectedAdjustment) {
      setError('Select an inventory record to adjust.')
      return
    }

    const quantityChange = Number(adjustmentForm.quantity_change)
    const reorderLevel = adjustmentForm.reorder_level === ''
      ? null
      : Number(adjustmentForm.reorder_level)

    const reason = adjustmentForm.reason.trim()

    if (!Number.isInteger(quantityChange)) {
      setError('Stock adjustment must be a whole number.')
      return
    }

    if (
      reorderLevel !== null
      && (!Number.isInteger(reorderLevel) || reorderLevel < 0)
    ) {
      setError('Reorder level must be a whole number of zero or more.')
      return
    }

    if (quantityChange === 0 && reorderLevel === null) {
      setError('Enter a stock adjustment, a new reorder level, or both.')
      return
    }

    if (reason.length < 3) {
      setError('Please provide a reason of at least 3 characters.')
      return
    }

    const currentOnHand = Number(selectedAdjustment.quantity_on_hand || 0)
    const currentReserved = Number(selectedAdjustment.reserved_quantity || 0)
    const newOnHand = currentOnHand + quantityChange

    if (newOnHand < currentReserved) {
      setError(
        `This adjustment would leave ${formatNumber(newOnHand)} units on hand, `
        + `but ${formatNumber(currentReserved)} units are reserved. `
        + 'Release reserved stock or enter a smaller decrease.',
      )
      return
    }

    if (newOnHand < 0) {
      setError('Stock on hand cannot become negative.')
      return
    }

    setSavingAdjustment(true)

    try {
      await apiRequest(
        `/inventory/stock/${selectedAdjustment.id}/adjust`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({
            quantity_change: quantityChange,
            reorder_level: reorderLevel,
            reason,
          }),
        },
      )

      const productName = getProductName(
        findProduct(selectedAdjustment.product_id),
        selectedAdjustment.product_id,
      )

      const description = quantityChange > 0
        ? `${formatNumber(quantityChange)} units added`
        : quantityChange < 0
          ? `${formatNumber(Math.abs(quantityChange))} units removed`
          : 'Reorder level updated'

      closeAdjustmentForm()
      setNotice(`${productName}: ${description} successfully.`)

      if (onDataChanged) await onDataChanged()
    } catch (err) {
      setError(err.message || 'Unable to adjust stock.')
    } finally {
      setSavingAdjustment(false)
    }
  }

  function renderStockAlert(item) {
    const product = findProduct(item.product_id)
    const location = findLocation(item.location_id)

    return (
      <article className="zq-location-row" key={item.id}>
        <div className="zq-location-symbol">
          {isOutOfStock(item) ? '!' : '↘'}
        </div>

        <div className="zq-location-copy">
          <strong>{getProductName(product, item.product_id)}</strong>
          <span>
            {product?.sku ? `${product.sku} · ` : ''}
            {location?.name || `Location #${item.location_id}`}
          </span>
          <span>Reorder level: {formatNumber(item.reorder_level)}</span>
        </div>

        <div className="zq-location-numbers">
          <strong>{formatNumber(item.available_quantity)}</strong>
          <span>Available units</span>
        </div>

        {!readOnly && (
          <button
            type="button"
            className="zq-secondary-button"
            onClick={() => openAdjustmentForm(item)}
            disabled={savingAdjustment || savingStock || savingLocation}
          >
            Adjust
          </button>
        )}
      </article>
    )
  }

  return (
    <section className="zq-inventory-workspace">
      <section className="zq-stat-grid">
        <article className="zq-stat-card">
          <span>Products tracked</span>
          <strong>{formatNumber(trackedProductCount)}</strong>
          <small>Unique products with stock records</small>
        </article>

        <article className="zq-stat-card">
          <span>Healthy stock records</span>
          <strong>{formatNumber(healthyStockCount)}</strong>
          <small>Above reorder level</small>
        </article>

        <article className="zq-stat-card zq-stat-warning">
          <span>Low-stock records</span>
          <strong>{formatNumber(lowStockCount)}</strong>
          <small>Reorder attention required</small>
        </article>

        <article className="zq-stat-card zq-stat-warning">
          <span>Out-of-stock records</span>
          <strong>{formatNumber(outOfStockCount)}</strong>
          <small>No available units</small>
        </article>
      </section>

      <section className="zq-stat-grid">
        <article className="zq-stat-card">
          <span>Total stock on hand</span>
          <strong>{formatNumber(totalOnHand)}</strong>
          <small>Units across all locations</small>
        </article>

        <article className="zq-stat-card">
          <span>Available stock</span>
          <strong>{formatNumber(totalAvailable)}</strong>
          <small>Units not currently reserved</small>
        </article>

        <article className="zq-stat-card">
          <span>Reserved stock</span>
          <strong>{formatNumber(totalReserved)}</strong>
          <small>Units held from availability</small>
        </article>
      </section>

      {readOnly && (
        <div className="zq-alert" role="status">
          Read-only inventory access. You can review stock levels but cannot make changes.
        </div>
      )}

      {error && (
        <div className="zq-alert zq-alert-error" role="alert">{error}</div>
      )}

      {notice && (
        <div className="zq-alert zq-alert-success" role="status">{notice}</div>
      )}

      <section className="zq-content-grid">
        <article className="zq-panel">
          <div className="zq-panel-heading">
            <div>
              <span className="zq-eyebrow">REORDER ATTENTION</span>
              <h2>Low-stock alerts</h2>
              <p>Products approaching or reaching their reorder levels.</p>
            </div>
            <span className="zq-count-pill">{lowStockCount}</span>
          </div>

          {lowStockItems.length === 0 ? (
            <div className="zq-empty-state">
              <strong>No low-stock alerts</strong>
              <p>There are no products currently within their low-stock range.</p>
            </div>
          ) : (
            <div className="zq-location-list">
              {lowStockItems.slice(0, 8).map(renderStockAlert)}
            </div>
          )}

          {lowStockItems.length > 8 && (
            <button type="button" className="zq-text-button" onClick={() => openStockFilter('low')}>
              View all {formatNumber(lowStockItems.length)} low-stock records
            </button>
          )}
        </article>

        <article className="zq-panel">
          <div className="zq-panel-heading">
            <div>
              <span className="zq-eyebrow">URGENT ATTENTION</span>
              <h2>Out-of-stock alerts</h2>
              <p>Products with no units currently available.</p>
            </div>
            <span className="zq-count-pill">{outOfStockCount}</span>
          </div>

          {outOfStockItems.length === 0 ? (
            <div className="zq-empty-state">
              <strong>No out-of-stock records</strong>
              <p>Every tracked inventory record has available stock.</p>
            </div>
          ) : (
            <div className="zq-location-list">
              {outOfStockItems.slice(0, 8).map(renderStockAlert)}
            </div>
          )}

          {outOfStockItems.length > 8 && (
            <button type="button" className="zq-text-button" onClick={() => openStockFilter('out')}>
              View all {formatNumber(outOfStockItems.length)} out-of-stock records
            </button>
          )}
        </article>
      </section>

      <section className="zq-panel">
        <div className="zq-panel-heading zq-inventory-heading">
          <div>
            <span className="zq-eyebrow">LOCATION MANAGEMENT</span>
            <h2>Inventory locations</h2>
            <p>Places where your products are stored or made available for sale.</p>
          </div>

          {!readOnly && (
            <button
              type="button"
              className="zq-primary-button"
              onClick={() => {
                setError('')
                setNotice('')
                setShowLocationForm((current) => !current)
                setShowStockForm(false)
                setShowTransferForm(false)
                closeAdjustmentForm()
              }}
              disabled={savingLocation || savingStock || savingAdjustment}
            >
              {showLocationForm ? 'Close form' : '+ Add location'}
            </button>
          )}
        </div>

        {!readOnly && showLocationForm && (
          <form className="zq-product-form-panel" onSubmit={saveLocation}>
            <div className="zq-product-form-grid">
              <div className="zq-form-field">
                <label htmlFor="inventory-location-name">Location name *</label>
                <input
                  id="inventory-location-name"
                  value={locationForm.name}
                  onChange={(event) => updateLocationField('name', event.target.value)}
                  placeholder="e.g. Main Store"
                  maxLength={150}
                  required
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor="inventory-location-code">Location code *</label>
                <input
                  id="inventory-location-code"
                  value={locationForm.code}
                  onChange={(event) => updateLocationField('code', event.target.value.toUpperCase())}
                  placeholder="e.g. ZQ-MAIN"
                  maxLength={50}
                  required
                />
                <small className="zq-field-help">Use a short, unique code to identify this location.</small>
              </div>

              <div className="zq-form-field">
                <label htmlFor="inventory-location-channel">Sales channel *</label>
                <select
                  id="inventory-location-channel"
                  value={locationForm.channel}
                  onChange={(event) => updateLocationField('channel', event.target.value)}
                  required
                >
                  <option value="physical_store">Physical store</option>
                  <option value="online_store">Online store</option>
                </select>
              </div>
            </div>

            <div className="zq-product-form-actions">
              <button type="button" className="zq-secondary-button" onClick={closeLocationForm} disabled={savingLocation}>Cancel</button>
              <button type="submit" className="zq-primary-button" disabled={savingLocation}>
                {savingLocation ? 'Registering...' : 'Register location'}
              </button>
            </div>
          </form>
        )}

        {locations.length === 0 ? (
          <div className="zq-empty-state">
            <strong>No inventory locations registered</strong>
            <p>{readOnly ? 'No locations are currently available.' : 'Register your first location before assigning stock to it.'}</p>
          </div>
        ) : (
          <div className="zq-location-list">
            {locations.map((location) => {
              const locationStock = stock.filter(
                (item) => String(item.location_id) === String(location.id),
              )
              const onHand = locationStock.reduce((sum, item) => sum + Number(item.quantity_on_hand || 0), 0)
              const available = locationStock.reduce((sum, item) => sum + getAvailableQuantity(item), 0)
              const locationLowStock = locationStock.filter(isLowStock).length
              const locationOutOfStock = locationStock.filter(isOutOfStock).length

              return (
                <article className="zq-location-row" key={location.id}>
                  <div className="zq-location-symbol">▦</div>
                  <div className="zq-location-copy">
                    <strong>{location.name}</strong>
                    <span>{getChannelLabel(location.channel)} · {location.code}</span>
                    <span>
                      {formatNumber(locationStock.length)} stock records · {formatNumber(locationLowStock)} low · {formatNumber(locationOutOfStock)} out of stock
                    </span>
                  </div>
                  <div className="zq-location-numbers">
                    <strong>{formatNumber(available)}</strong>
                    <span>Available of {formatNumber(onHand)} on hand</span>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {!readOnly && (
        <>
          <section className="zq-panel">
            <div className="zq-panel-heading zq-inventory-heading">
              <div>
                <span className="zq-eyebrow">STOCK CONTROL</span>
                <h2>Initial stock registration</h2>
                <p>Assign starting stock quantities to products at your registered inventory locations.</p>
              </div>
              <button
                type="button"
                className="zq-primary-button"
                onClick={() => {
                  setError('')
                  setNotice('')
                  setShowStockForm((current) => !current)
                  setShowLocationForm(false)
                  setShowTransferForm(false)
                  closeAdjustmentForm()
                }}
                disabled={savingStock || savingLocation || savingAdjustment || locations.length === 0}
              >
                {showStockForm ? 'Close form' : '+ Register stock'}
              </button>
            </div>

            {locations.length === 0 && (
              <div className="zq-empty-state">
                <strong>Register a location first</strong>
                <p>You need at least one inventory location before registering stock.</p>
              </div>
            )}

            {showStockForm && (
              <form className="zq-product-form-panel" onSubmit={saveStock}>
                {productError && <div className="zq-alert zq-alert-error" role="alert">{productError}</div>}

                <div className="zq-product-form-grid">
                  <div className="zq-form-field">
                    <label htmlFor="inventory-stock-product">Product *</label>
                    <select
                      id="inventory-stock-product"
                      value={stockForm.product_id}
                      onChange={(event) => updateStockField('product_id', event.target.value)}
                      required
                      disabled={loadingProducts || products.length === 0}
                    >
                      <option value="">
                        {loadingProducts ? 'Loading products...' : products.length === 0 ? 'No products available' : 'Select a product'}
                      </option>
                      {products.map((product) => (
                        <option key={product.id} value={String(product.id)}>
                          {product.name}{product.sku ? ` · ${product.sku}` : ''}
                        </option>
                      ))}
                    </select>
                    {productsLoaded && products.length === 0 && !productError && (
                      <small className="zq-field-help">Add a product to your catalogue before registering stock.</small>
                    )}
                  </div>

                  <div className="zq-form-field">
                    <label htmlFor="inventory-stock-location">Inventory location *</label>
                    <select
                      id="inventory-stock-location"
                      value={stockForm.location_id}
                      onChange={(event) => updateStockField('location_id', event.target.value)}
                      required
                    >
                      <option value="">Select a location</option>
                      {locations.map((location) => (
                        <option key={location.id} value={String(location.id)}>
                          {location.name} ({getChannelLabel(location.channel)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="zq-form-field">
                    <label htmlFor="inventory-stock-quantity">Starting quantity *</label>
                    <input
                      id="inventory-stock-quantity"
                      type="number"
                      min="0"
                      step="1"
                      value={stockForm.quantity_on_hand}
                      onChange={(event) => updateStockField('quantity_on_hand', event.target.value)}
                      required
                    />
                  </div>

                  <div className="zq-form-field">
                    <label htmlFor="inventory-stock-reorder">Reorder level *</label>
                    <input
                      id="inventory-stock-reorder"
                      type="number"
                      min="0"
                      step="1"
                      value={stockForm.reorder_level}
                      onChange={(event) => updateStockField('reorder_level', event.target.value)}
                      required
                    />
                    <small className="zq-field-help">The stock level at which this record is flagged as low.</small>
                  </div>

                  <div className="zq-form-field">
                    <label htmlFor="inventory-stock-reason">Reason for stock entry *</label>
                    <input
                      id="inventory-stock-reason"
                      value={stockForm.reason}
                      onChange={(event) => updateStockField('reason', event.target.value)}
                      placeholder="e.g. Initial stock received"
                      maxLength={500}
                      minLength={3}
                      required
                    />
                    <small className="zq-field-help">This reason is saved in the stock movement history.</small>
                  </div>
                </div>

                <div className="zq-product-form-actions">
                  <button type="button" className="zq-secondary-button" onClick={closeStockForm} disabled={savingStock}>Cancel</button>
                  <button type="submit" className="zq-primary-button" disabled={savingStock || loadingProducts || products.length === 0}>
                    {savingStock ? 'Registering stock...' : 'Register initial stock'}
                  </button>
                </div>
              </form>
            )}
          </section>

          <section className="zq-panel">
            <div className="zq-panel-heading zq-inventory-heading">
              <div>
                <span className="zq-eyebrow">INVENTORY MOVEMENT</span>
                <h2>Stock transfers</h2>
                <p>Move available stock between registered inventory locations. Every transfer is recorded in stock movement history.</p>
              </div>
              <button
                type="button"
                className="zq-primary-button"
                onClick={() => {
                  setError('')
                  setNotice('')
                  setShowTransferForm((current) => !current)
                  setShowLocationForm(false)
                  setShowStockForm(false)
                  closeAdjustmentForm()
                }}
                disabled={savingTransfer || savingLocation || savingStock || savingAdjustment || activeLocations.length < 2}
              >
                {showTransferForm ? 'Close form' : '+ New transfer'}
              </button>
            </div>

            {activeLocations.length < 2 && (
              <div className="zq-empty-state">
                <strong>Two active locations are required</strong>
                <p>Register at least two active inventory locations before transferring stock.</p>
              </div>
            )}

            {showTransferForm && (
              <form className="zq-product-form-panel" onSubmit={saveTransfer}>
                <div className="zq-product-form-grid">
                  <div className="zq-form-field">
                    <label htmlFor="inventory-transfer-product">Product *</label>
                    <select
                      id="inventory-transfer-product"
                      value={transferForm.product_id}
                      onChange={(event) => updateTransferField('product_id', event.target.value)}
                      required
                      disabled={loadingProducts || products.length === 0}
                    >
                      <option value="">Select a product</option>
                      {products.map((product) => (
                        <option key={product.id} value={String(product.id)}>
                          {product.name}{product.sku ? ` · ${product.sku}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="zq-form-field">
                    <label htmlFor="inventory-transfer-source">Source location *</label>
                    <select
                      id="inventory-transfer-source"
                      value={transferForm.source_location_id}
                      onChange={(event) => {
                        const value = event.target.value
                        updateTransferField('source_location_id', value)
                        if (value === transferForm.destination_location_id) {
                          updateTransferField('destination_location_id', '')
                        }
                      }}
                      required
                    >
                      <option value="">Select source location</option>
                      {activeLocations.map((location) => (
                        <option key={location.id} value={String(location.id)}>
                          {location.name} ({getChannelLabel(location.channel)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="zq-form-field">
                    <label htmlFor="inventory-transfer-destination">Destination location *</label>
                    <select
                      id="inventory-transfer-destination"
                      value={transferForm.destination_location_id}
                      onChange={(event) => updateTransferField('destination_location_id', event.target.value)}
                      required
                    >
                      <option value="">Select destination location</option>
                      {activeLocations.filter((location) => String(location.id) !== transferForm.source_location_id).map((location) => (
                        <option key={location.id} value={String(location.id)}>
                          {location.name} ({getChannelLabel(location.channel)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="zq-form-field">
                    <label htmlFor="inventory-transfer-quantity">Quantity to transfer *</label>
                    <input
                      id="inventory-transfer-quantity"
                      type="number"
                      min="1"
                      step="1"
                      value={transferForm.quantity}
                      onChange={(event) => updateTransferField('quantity', event.target.value)}
                      required
                    />
                    {(() => {
                      const sourceInventory = stock.find(
                        (item) => String(item.product_id) === transferForm.product_id && String(item.location_id) === transferForm.source_location_id,
                      )
                      return (
                        <small className="zq-field-help">
                          Available at source: {sourceInventory ? `${formatNumber(getAvailableQuantity(sourceInventory))} units` : 'No stock record'}
                        </small>
                      )
                    })()}
                  </div>

                  <div className="zq-form-field">
                    <label htmlFor="inventory-transfer-reason">Transfer reason *</label>
                    <input
                      id="inventory-transfer-reason"
                      value={transferForm.reason}
                      onChange={(event) => updateTransferField('reason', event.target.value)}
                      placeholder="e.g. Replenishing online store stock"
                      minLength={3}
                      maxLength={400}
                      required
                    />
                    <small className="zq-field-help">This reason will be included in the stock movement history.</small>
                  </div>
                </div>

                <div className="zq-product-form-actions">
                  <button type="button" className="zq-secondary-button" onClick={closeTransferForm} disabled={savingTransfer}>Cancel</button>
                  <button
                    type="submit"
                    className="zq-primary-button"
                    disabled={savingTransfer || loadingProducts || !transferForm.product_id || !transferForm.source_location_id || !transferForm.destination_location_id}
                  >
                    {savingTransfer ? 'Processing transfer...' : 'Complete stock transfer'}
                  </button>
                </div>
              </form>
            )}
          </section>
        </>
      )}

      <section className="zq-panel">
        <div className="zq-panel-heading zq-inventory-heading">
          <div>
            <span className="zq-eyebrow">STOCK CONTROL</span>
            <h2>Inventory records</h2>
            <p>Review quantities and stock levels at each location.</p>
          </div>
        </div>

        <div className="zq-product-filters">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search product, SKU or location..."
            aria-label="Search inventory records"
          />

          <select
            value={locationFilter}
            onChange={(event) => setLocationFilter(event.target.value)}
            aria-label="Filter inventory by location"
          >
            <option value="all">All locations</option>
            {locations.map((location) => (
              <option key={location.id} value={String(location.id)}>{location.name}</option>
            ))}
          </select>

          <select
            value={stockStatusFilter}
            onChange={(event) => setStockStatusFilter(event.target.value)}
            aria-label="Filter inventory by stock status"
          >
            <option value="all">All stock ({formatNumber(stock.length)})</option>
            <option value="healthy">Healthy ({formatNumber(healthyStockCount)})</option>
            <option value="low">Low stock ({formatNumber(lowStockCount)})</option>
            <option value="out">Out of stock ({formatNumber(outOfStockCount)})</option>
          </select>
        </div>

        <div className="zq-product-form-actions">
          <button type="button" className="zq-secondary-button" onClick={() => openStockFilter('all')} disabled={stockStatusFilter === 'all'}>Show all stock</button>
          <button type="button" className="zq-secondary-button" onClick={() => openStockFilter('low')} disabled={stockStatusFilter === 'low'}>Show low stock</button>
          <button type="button" className="zq-secondary-button" onClick={() => openStockFilter('out')} disabled={stockStatusFilter === 'out'}>Show out of stock</button>
        </div>

        <div className="zq-table-wrap">
          <table className="zq-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Location</th>
                <th>On hand</th>
                <th>Reserved</th>
                <th>Available</th>
                <th>Reorder at</th>
                <th>Status</th>
                {!readOnly && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {filteredStock.map((item) => {
                const location = findLocation(item.location_id)
                const product = findProduct(item.product_id)
                const status = getStockStatus(item)

                return (
                  <tr key={item.id}>
                    <td>
                      <strong>{getProductName(product, item.product_id)}</strong>
                      {product?.sku && <small className="zq-field-help">{product.sku}</small>}
                    </td>
                    <td>{location?.name || `Location #${item.location_id}`}</td>
                    <td>{formatNumber(item.quantity_on_hand)}</td>
                    <td>{formatNumber(item.reserved_quantity)}</td>
                    <td><strong>{formatNumber(item.available_quantity)}</strong></td>
                    <td>{formatNumber(item.reorder_level)}</td>
                    <td>
                      <span className={`zq-status ${status === 'healthy' ? 'healthy' : 'low'}`}>
                        {getStockStatusLabel(item)}
                      </span>
                    </td>
                    {!readOnly && (
                      <td>
                        <button
                          type="button"
                          className="zq-secondary-button"
                          onClick={() => openAdjustmentForm(item)}
                          disabled={savingAdjustment || savingStock || savingLocation}
                        >
                          Adjust
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>

          {filteredStock.length === 0 && (
            <div className="zq-empty-state">
              <strong>{stock.length === 0 ? 'No stock records yet' : 'No matching inventory records'}</strong>
              <p>
                {stock.length === 0
                  ? 'Once stock is registered for a product and location, it will appear here.'
                  : 'Try changing your search, location or stock status filter.'}
              </p>
            </div>
          )}
        </div>
      </section>

      {!readOnly && selectedAdjustment && (
        <section className="zq-panel">
          <div className="zq-panel-heading zq-inventory-heading">
            <div>
              <span className="zq-eyebrow">STOCK ADJUSTMENT</span>
              <h2>{getProductName(findProduct(selectedAdjustment.product_id), selectedAdjustment.product_id)}</h2>
              <p>{findLocation(selectedAdjustment.location_id)?.name || `Location #${selectedAdjustment.location_id}`}</p>
            </div>
          </div>

          <section className="zq-stat-grid">
            <article className="zq-stat-card">
              <span>Current stock</span>
              <strong>{formatNumber(selectedAdjustment.quantity_on_hand)}</strong>
              <small>Units on hand</small>
            </article>
            <article className="zq-stat-card">
              <span>Reserved</span>
              <strong>{formatNumber(selectedAdjustment.reserved_quantity)}</strong>
              <small>Units held</small>
            </article>
            <article className="zq-stat-card">
              <span>Available</span>
              <strong>{formatNumber(selectedAdjustment.available_quantity)}</strong>
              <small>Units available</small>
            </article>
            <article className="zq-stat-card">
              <span>Current reorder level</span>
              <strong>{formatNumber(selectedAdjustment.reorder_level)}</strong>
              <small>Low-stock threshold</small>
            </article>
          </section>

          <form className="zq-product-form-panel" onSubmit={saveAdjustment}>
            <div className="zq-product-form-grid">
              <div className="zq-form-field">
                <label htmlFor="inventory-adjustment-quantity">Quantity change *</label>
                <input
                  id="inventory-adjustment-quantity"
                  type="number"
                  step="1"
                  value={adjustmentForm.quantity_change}
                  onChange={(event) => updateAdjustmentField('quantity_change', event.target.value)}
                  required
                />
                <small className="zq-field-help">Use a positive number to add stock and a negative number to remove stock. Enter 0 if only changing the reorder level.</small>
              </div>

              <div className="zq-form-field">
                <label htmlFor="inventory-adjustment-reorder">New reorder level</label>
                <input
                  id="inventory-adjustment-reorder"
                  type="number"
                  min="0"
                  step="1"
                  value={adjustmentForm.reorder_level}
                  onChange={(event) => updateAdjustmentField('reorder_level', event.target.value)}
                />
                <small className="zq-field-help">Enter a new threshold, or leave the current value unchanged.</small>
              </div>

              <div className="zq-form-field">
                <label htmlFor="inventory-adjustment-reason">Reason for adjustment *</label>
                <input
                  id="inventory-adjustment-reason"
                  value={adjustmentForm.reason}
                  onChange={(event) => updateAdjustmentField('reason', event.target.value)}
                  placeholder="e.g. New stock delivery received"
                  maxLength={500}
                  minLength={3}
                  required
                />
                <small className="zq-field-help">Every adjustment is recorded in the stock movement history.</small>
              </div>
            </div>

            <div className="zq-product-form-actions">
              <button type="button" className="zq-secondary-button" onClick={closeAdjustmentForm} disabled={savingAdjustment}>Cancel</button>
              <button type="submit" className="zq-primary-button" disabled={savingAdjustment}>
                {savingAdjustment ? 'Saving adjustment...' : 'Save adjustment'}
              </button>
            </div>
          </form>
        </section>
      )}
    </section>
  )
}

export default InventoryManagement
