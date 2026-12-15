import { useCallback, useEffect, useMemo, useState } from 'react'
import './SupplierManagement.css'

const API_BASE_URL = '/api'

const EMPTY_SUPPLIER = {
  code: '',
  name: '',
  contact_person: '',
  email: '',
  phone: '',
  website: '',
  address_line1: '',
  address_line2: '',
  city: '',
  province: '',
  postal_code: '',
  country_code: 'ZA',
  tax_number: '',
  notes: '',
}

const EMPTY_PRODUCT_LINK = {
  product_id: '',
  supplier_sku: '',
  unit_cost: '',
  currency_code: 'ZAR',
  minimum_order_quantity: '1',
  lead_time_days: '',
  is_preferred: false,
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
  if (!value) return 'Not available'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return 'Not available'

  return new Intl.DateTimeFormat('en-ZA', {
    dateStyle: 'medium',
  }).format(date)
}

function getSupplierLocation(supplier) {
  return [
    supplier.city,
    supplier.province,
    supplier.country_code,
  ].filter(Boolean).join(', ') || 'Location not provided'
}

function SupplierManagement({
  token,
  products = [],
  readOnly = false,
}) {
  const [suppliers, setSuppliers] = useState([])
  const [selectedSupplier, setSelectedSupplier] = useState(null)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingProduct, setSavingProduct] = useState(false)

  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')

  const [showSupplierForm, setShowSupplierForm] = useState(false)
  const [editingSupplierId, setEditingSupplierId] = useState(null)
  const [supplierForm, setSupplierForm] = useState(EMPTY_SUPPLIER)

  const [showProductForm, setShowProductForm] = useState(false)
  const [productForm, setProductForm] = useState(EMPTY_PRODUCT_LINK)
  const [editingProductId, setEditingProductId] = useState(null)

  const canManageSuppliers = !readOnly

  const loadSuppliers = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const data = await apiRequest(
        '/suppliers?include_inactive=true',
        token,
      )

      const supplierList = Array.isArray(data) ? data : []
      setSuppliers(supplierList)

      if (selectedSupplier) {
        const refreshed = await apiRequest(
          `/suppliers/${selectedSupplier.id}`,
          token,
        )
        setSelectedSupplier(refreshed)
      }
    } catch (err) {
      setError(err.message || 'Unable to load suppliers.')
    } finally {
      setLoading(false)
    }
  }, [token, selectedSupplier])

  useEffect(() => {
    loadSuppliers()
  }, [token]) // Reload when the authenticated account changes.

  async function openSupplier(supplier) {
    setError('')
    setNotice('')

    try {
      const detail = await apiRequest(`/suppliers/${supplier.id}`, token)
      setSelectedSupplier(detail)
      setShowSupplierForm(false)
      setShowProductForm(false)
    } catch (err) {
      setError(err.message || 'Unable to load supplier details.')
    }
  }

  function closeSupplierForm() {
    setShowSupplierForm(false)
    setEditingSupplierId(null)
    setSupplierForm(EMPTY_SUPPLIER)
  }

  function startNewSupplier() {
    if (!canManageSuppliers) return

    setSelectedSupplier(null)
    setEditingSupplierId(null)
    setSupplierForm(EMPTY_SUPPLIER)
    setShowSupplierForm(true)
    setShowProductForm(false)
    setError('')
    setNotice('')
  }

  function startEditSupplier(supplier) {
    if (!canManageSuppliers) return

    setEditingSupplierId(supplier.id)

    setSupplierForm({
      code: supplier.code || '',
      name: supplier.name || '',
      contact_person: supplier.contact_person || '',
      email: supplier.email || '',
      phone: supplier.phone || '',
      website: supplier.website || '',
      address_line1: supplier.address_line1 || '',
      address_line2: supplier.address_line2 || '',
      city: supplier.city || '',
      province: supplier.province || '',
      postal_code: supplier.postal_code || '',
      country_code: supplier.country_code || 'ZA',
      tax_number: supplier.tax_number || '',
      notes: supplier.notes || '',
    })

    setSelectedSupplier(supplier)
    setShowSupplierForm(true)
    setShowProductForm(false)
    setError('')
    setNotice('')
  }

  function updateSupplierField(field, value) {
    if (!canManageSuppliers) return

    setSupplierForm((current) => ({
      ...current,
      [field]: value,
    }))
  }

  async function saveSupplier(event) {
    event.preventDefault()

    if (!canManageSuppliers) return

    setSaving(true)
    setError('')
    setNotice('')

    try {
      const payload = {
        code: supplierForm.code.trim().toUpperCase(),
        name: supplierForm.name.trim(),
        contact_person: supplierForm.contact_person.trim() || null,
        email: supplierForm.email.trim() || null,
        phone: supplierForm.phone.trim() || null,
        website: supplierForm.website.trim() || null,
        address_line1: supplierForm.address_line1.trim() || null,
        address_line2: supplierForm.address_line2.trim() || null,
        city: supplierForm.city.trim() || null,
        province: supplierForm.province.trim() || null,
        postal_code: supplierForm.postal_code.trim() || null,
        country_code: supplierForm.country_code.trim().toUpperCase(),
        tax_number: supplierForm.tax_number.trim() || null,
        notes: supplierForm.notes.trim() || null,
      }

      if (!payload.code || !payload.name) {
        throw new Error('Supplier code and supplier name are required.')
      }

      let savedSupplier

      if (editingSupplierId) {
        savedSupplier = await apiRequest(
          `/suppliers/${editingSupplierId}`,
          token,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          },
        )

        setNotice('Supplier information updated successfully.')
      } else {
        savedSupplier = await apiRequest('/suppliers', token, {
          method: 'POST',
          body: JSON.stringify(payload),
        })

        setNotice('Supplier created successfully.')
      }

      closeSupplierForm()
      await loadSuppliers()

      if (savedSupplier?.id) {
        const detail = await apiRequest(
          `/suppliers/${savedSupplier.id}`,
          token,
        )
        setSelectedSupplier(detail)
      }
    } catch (err) {
      setError(err.message || 'Unable to save supplier.')
    } finally {
      setSaving(false)
    }
  }

  async function toggleSupplierStatus(supplier) {
    if (!canManageSuppliers) return

    const nextStatus = !supplier.is_active
    const action = nextStatus ? 'activate' : 'deactivate'

    if (!window.confirm(
      `Are you sure you want to ${action} "${supplier.name}"?`,
    )) {
      return
    }

    setError('')
    setNotice('')

    try {
      await apiRequest(`/suppliers/${supplier.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          is_active: nextStatus,
        }),
      })

      setNotice(
        nextStatus
          ? 'Supplier activated successfully.'
          : 'Supplier deactivated successfully.',
      )

      await loadSuppliers()
    } catch (err) {
      setError(err.message || 'Unable to update supplier status.')
    }
  }

  function closeProductForm() {
    setShowProductForm(false)
    setEditingProductId(null)
    setProductForm(EMPTY_PRODUCT_LINK)
  }

  function startNewProductLink() {
    if (!canManageSuppliers) return

    setEditingProductId(null)
    setProductForm(EMPTY_PRODUCT_LINK)
    setShowProductForm(true)
    setError('')
    setNotice('')
  }

  function startEditProductLink(item) {
    if (!canManageSuppliers) return

    setEditingProductId(item.product_id)

    setProductForm({
      product_id: String(item.product_id),
      supplier_sku: item.supplier_sku || '',
      unit_cost: String(item.unit_cost ?? ''),
      currency_code: item.currency_code || 'ZAR',
      minimum_order_quantity: String(item.minimum_order_quantity ?? 1),
      lead_time_days: item.lead_time_days == null
        ? ''
        : String(item.lead_time_days),
      is_preferred: Boolean(item.is_preferred),
    })

    setShowProductForm(true)
    setError('')
    setNotice('')
  }

  function updateProductField(field, value) {
    if (!canManageSuppliers) return

    setProductForm((current) => ({
      ...current,
      [field]: value,
    }))
  }

  async function saveProductLink(event) {
    event.preventDefault()

    if (!canManageSuppliers || !selectedSupplier) return

    setSavingProduct(true)
    setError('')
    setNotice('')

    try {
      const unitCost = Number(productForm.unit_cost)
      const minimumQuantity = Number(productForm.minimum_order_quantity)

      const leadTime = productForm.lead_time_days.trim() === ''
        ? null
        : Number(productForm.lead_time_days)

      if (!editingProductId && !productForm.product_id) {
        throw new Error('Please select a product.')
      }

      if (!Number.isFinite(unitCost) || unitCost < 0) {
        throw new Error('Enter a valid supplier unit cost.')
      }

      if (!Number.isInteger(minimumQuantity) || minimumQuantity < 1) {
        throw new Error('Minimum order quantity must be at least 1.')
      }

      if (
        leadTime !== null
        && (!Number.isInteger(leadTime) || leadTime < 0)
      ) {
        throw new Error('Lead time must be zero or more days.')
      }

      const payload = {
        supplier_sku: productForm.supplier_sku.trim() || null,
        unit_cost: unitCost,
        currency_code: productForm.currency_code.trim().toUpperCase(),
        minimum_order_quantity: minimumQuantity,
        lead_time_days: leadTime,
        is_preferred: Boolean(productForm.is_preferred),
      }

      if (editingProductId) {
        await apiRequest(
          `/suppliers/${selectedSupplier.id}/products/${editingProductId}`,
          token,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          },
        )

        setNotice('Supplier product details updated successfully.')
      } else {
        await apiRequest(
          `/suppliers/${selectedSupplier.id}/products`,
          token,
          {
            method: 'POST',
            body: JSON.stringify({
              ...payload,
              product_id: Number(productForm.product_id),
            }),
          },
        )

        setNotice('Product linked to supplier successfully.')
      }

      closeProductForm()

      const detail = await apiRequest(
        `/suppliers/${selectedSupplier.id}`,
        token,
      )

      setSelectedSupplier(detail)
      await loadSuppliers()
    } catch (err) {
      setError(err.message || 'Unable to save supplier product.')
    } finally {
      setSavingProduct(false)
    }
  }

  async function removeProductLink(item) {
    if (!canManageSuppliers || !selectedSupplier) return

    const productName = item.product?.name || `Product #${item.product_id}`

    if (!window.confirm(`Remove "${productName}" from this supplier?`)) {
      return
    }

    setError('')
    setNotice('')

    try {
      await apiRequest(
        `/suppliers/${selectedSupplier.id}/products/${item.product_id}`,
        token,
        { method: 'DELETE' },
      )

      const detail = await apiRequest(
        `/suppliers/${selectedSupplier.id}`,
        token,
      )

      setSelectedSupplier(detail)
      setNotice('Product link removed successfully.')
      await loadSuppliers()
    } catch (err) {
      setError(err.message || 'Unable to remove product link.')
    }
  }

  const linkedProductIds = useMemo(
    () => new Set(
      (selectedSupplier?.products || []).map(
        (item) => Number(item.product_id),
      ),
    ),
    [selectedSupplier],
  )

  const availableProducts = products.filter(
    (product) => !linkedProductIds.has(Number(product.id)),
  )

  const filteredSuppliers = suppliers.filter((supplier) => {
    const searchText = [
      supplier.code,
      supplier.name,
      supplier.contact_person,
      supplier.email,
      supplier.phone,
      supplier.city,
    ].filter(Boolean).join(' ').toLowerCase()

    const matchesSearch = searchText.includes(search.toLowerCase())

    const matchesStatus = statusFilter === 'all'
      || (statusFilter === 'active' && supplier.is_active)
      || (statusFilter === 'inactive' && !supplier.is_active)

    return matchesSearch && matchesStatus
  })

  const activeCount = suppliers.filter((item) => item.is_active).length
  const inactiveCount = suppliers.length - activeCount
  const linkedProductCount = selectedSupplier?.products?.length || 0

  return (
    <section className="zq-suppliers-workspace">
      {readOnly && (
        <div className="zq-alert" role="status">
          View-only access: you can view supplier records and purchasing
          information, but you cannot make changes.
        </div>
      )}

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

      <section className="zq-stat-grid zq-supplier-stat-grid">
        <article className="zq-stat-card">
          <span>Total suppliers</span>
          <strong>{suppliers.length}</strong>
          <small>Registered supplier records</small>
        </article>

        <article className="zq-stat-card">
          <span>Active suppliers</span>
          <strong>{activeCount}</strong>
          <small>Available for purchasing</small>
        </article>

        <article className="zq-stat-card zq-stat-warning">
          <span>Inactive suppliers</span>
          <strong>{inactiveCount}</strong>
          <small>Not currently available</small>
        </article>

        <article className="zq-stat-card">
          <span>Linked products</span>
          <strong>{selectedSupplier ? linkedProductCount : '—'}</strong>
          <small>
            {selectedSupplier
              ? `Products linked to ${selectedSupplier.name}`
              : 'Select a supplier to view its products'}
          </small>
        </article>
      </section>

      {showSupplierForm && canManageSuppliers ? (
        <section className="zq-panel zq-supplier-form-panel">
          <div className="zq-panel-heading">
            <div>
              <span className="zq-eyebrow">
                {editingSupplierId ? 'SUPPLIER RECORD' : 'NEW BUSINESS PARTNER'}
              </span>
              <h2>{editingSupplierId ? 'Edit supplier' : 'Add a supplier'}</h2>
              <p>Maintain supplier contact and business information.</p>
            </div>

            <button
              type="button"
              className="zq-secondary-button"
              onClick={closeSupplierForm}
              disabled={saving}
            >
              Cancel
            </button>
          </div>

          <form onSubmit={saveSupplier}>
            <div className="zq-supplier-form-grid">
              <div className="zq-form-field">
                <label htmlFor="supplier-code">Supplier code *</label>
                <input
                  id="supplier-code"
                  value={supplierForm.code}
                  onChange={(event) => updateSupplierField('code', event.target.value)}
                  placeholder="e.g. SUP-0001"
                  required
                  maxLength={50}
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor="supplier-name">Supplier name *</label>
                <input
                  id="supplier-name"
                  value={supplierForm.name}
                  onChange={(event) => updateSupplierField('name', event.target.value)}
                  placeholder="Business or supplier name"
                  required
                  maxLength={200}
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor="supplier-contact">Contact person</label>
                <input
                  id="supplier-contact"
                  value={supplierForm.contact_person}
                  onChange={(event) => updateSupplierField('contact_person', event.target.value)}
                  placeholder="Contact person's name"
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor="supplier-email">Email address</label>
                <input
                  id="supplier-email"
                  type="email"
                  value={supplierForm.email}
                  onChange={(event) => updateSupplierField('email', event.target.value)}
                  placeholder="supplier@example.com"
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor="supplier-phone">Phone number</label>
                <input
                  id="supplier-phone"
                  value={supplierForm.phone}
                  onChange={(event) => updateSupplierField('phone', event.target.value)}
                  placeholder="Contact number"
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor="supplier-website">Website</label>
                <input
                  id="supplier-website"
                  type="url"
                  value={supplierForm.website}
                  onChange={(event) => updateSupplierField('website', event.target.value)}
                  placeholder="https://example.com"
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor="supplier-address1">Address line 1</label>
                <input
                  id="supplier-address1"
                  value={supplierForm.address_line1}
                  onChange={(event) => updateSupplierField('address_line1', event.target.value)}
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor="supplier-address2">Address line 2</label>
                <input
                  id="supplier-address2"
                  value={supplierForm.address_line2}
                  onChange={(event) => updateSupplierField('address_line2', event.target.value)}
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor="supplier-city">City</label>
                <input
                  id="supplier-city"
                  value={supplierForm.city}
                  onChange={(event) => updateSupplierField('city', event.target.value)}
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor="supplier-province">Province / State</label>
                <input
                  id="supplier-province"
                  value={supplierForm.province}
                  onChange={(event) => updateSupplierField('province', event.target.value)}
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor="supplier-postal">Postal code</label>
                <input
                  id="supplier-postal"
                  value={supplierForm.postal_code}
                  onChange={(event) => updateSupplierField('postal_code', event.target.value)}
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor="supplier-country">Country code</label>
                <input
                  id="supplier-country"
                  value={supplierForm.country_code}
                  onChange={(event) => updateSupplierField('country_code', event.target.value)}
                  minLength={2}
                  maxLength={2}
                  required
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor="supplier-tax">Tax number</label>
                <input
                  id="supplier-tax"
                  value={supplierForm.tax_number}
                  onChange={(event) => updateSupplierField('tax_number', event.target.value)}
                />
              </div>
            </div>

            <div className="zq-form-field zq-supplier-notes">
              <label htmlFor="supplier-notes">Internal notes</label>
              <textarea
                id="supplier-notes"
                rows="4"
                value={supplierForm.notes}
                onChange={(event) => updateSupplierField('notes', event.target.value)}
                placeholder="Add relevant supplier information..."
              />
            </div>

            <div className="zq-product-form-actions">
              <button
                type="button"
                className="zq-secondary-button"
                onClick={closeSupplierForm}
                disabled={saving}
              >
                Cancel
              </button>

              <button
                type="submit"
                className="zq-primary-button"
                disabled={saving}
              >
                {saving
                  ? 'Saving supplier...'
                  : editingSupplierId
                    ? 'Save supplier'
                    : 'Create supplier'}
              </button>
            </div>
          </form>
        </section>
      ) : (
        <section className="zq-panel">
          <div className="zq-panel-heading zq-inventory-heading">
            <div>
              <span className="zq-eyebrow">SUPPLIER DIRECTORY</span>
              <h2>Business partners</h2>
              <p>View supplier records and purchasing relationships.</p>
            </div>

            {canManageSuppliers && (
              <button
                className="zq-primary-button zq-supplier-add-button"
                onClick={startNewSupplier}
              >
                + Add supplier
              </button>
            )}
          </div>

          <div className="zq-supplier-filters">
            <input
              className="zq-search-input"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search supplier name, code or contact..."
              aria-label="Search suppliers"
            />

            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              aria-label="Filter suppliers by status"
            >
              <option value="all">All suppliers</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>

          {loading ? (
            <div className="zq-loading-panel">
              <div className="zq-loader" />
              <p>Loading suppliers...</p>
            </div>
          ) : (
            <div className="zq-table-wrap">
              <table className="zq-table zq-supplier-table">
                <thead>
                  <tr>
                    <th>Supplier</th>
                    <th>Contact</th>
                    <th>Location</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredSuppliers.map((supplier) => (
                    <tr key={supplier.id}>
                      <td>
                        <div className="zq-supplier-table-name">
                          <div className="zq-supplier-symbol">S</div>
                          <div>
                            <strong>{supplier.name}</strong>
                            <span>{supplier.code}</span>
                          </div>
                        </div>
                      </td>

                      <td>
                        <div className="zq-supplier-contact">
                          <strong>{supplier.contact_person || 'No contact person'}</strong>
                          <span>
                            {supplier.email || supplier.phone || 'No contact details'}
                          </span>
                        </div>
                      </td>

                      <td>{getSupplierLocation(supplier)}</td>

                      <td>
                        <span className={`zq-status ${supplier.is_active ? 'healthy' : 'low'}`}>
                          {supplier.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>

                      <td>
                        <div className="zq-product-actions">
                          <button
                            className="zq-table-action"
                            onClick={() => openSupplier(supplier)}
                          >
                            View
                          </button>

                          {canManageSuppliers && (
                            <button
                              className="zq-table-action"
                              onClick={() => startEditSupplier(supplier)}
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {filteredSuppliers.length === 0 && (
                <div className="zq-empty-state">
                  <strong>
                    {suppliers.length === 0
                      ? 'No suppliers have been added yet'
                      : 'No matching suppliers'}
                  </strong>
                  <p>
                    {suppliers.length === 0
                      ? 'Supplier records will appear here when they are added.'
                      : 'Try a different search term or status filter.'}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {selectedSupplier && !showSupplierForm && (
        <section className="zq-panel zq-supplier-detail-panel">
          <div className="zq-panel-heading">
            <div>
              <span className="zq-eyebrow">SUPPLIER PROFILE</span>
              <h2>{selectedSupplier.name}</h2>
              <p>
                {selectedSupplier.code} · {getSupplierLocation(selectedSupplier)}
              </p>
            </div>

            <div className="zq-supplier-detail-actions">
              {canManageSuppliers && (
                <>
                  <button
                    className="zq-secondary-button"
                    onClick={() => startEditSupplier(selectedSupplier)}
                  >
                    Edit details
                  </button>

                  <button
                    className="zq-secondary-button"
                    onClick={() => toggleSupplierStatus(selectedSupplier)}
                  >
                    {selectedSupplier.is_active ? 'Deactivate' : 'Activate'}
                  </button>
                </>
              )}

              <button
                className="zq-secondary-button"
                onClick={() => setSelectedSupplier(null)}
              >
                Close
              </button>
            </div>
          </div>

          <div className="zq-supplier-profile-grid">
            <div>
              <span>Contact person</span>
              <strong>{selectedSupplier.contact_person || 'Not provided'}</strong>
            </div>

            <div>
              <span>Email</span>
              <strong>{selectedSupplier.email || 'Not provided'}</strong>
            </div>

            <div>
              <span>Phone</span>
              <strong>{selectedSupplier.phone || 'Not provided'}</strong>
            </div>

            <div>
              <span>Website</span>
              <strong>
                {selectedSupplier.website ? (
                  <a
                    href={selectedSupplier.website}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Visit website
                  </a>
                ) : 'Not provided'}
              </strong>
            </div>

            <div>
              <span>Tax number</span>
              <strong>{selectedSupplier.tax_number || 'Not provided'}</strong>
            </div>

            <div>
              <span>Created</span>
              <strong>{formatDate(selectedSupplier.created_at)}</strong>
            </div>
          </div>

          {selectedSupplier.notes && (
            <div className="zq-supplier-notes-display">
              <span>Internal notes</span>
              <p>{selectedSupplier.notes}</p>
            </div>
          )}

          <div className="zq-supplier-products-heading">
            <div>
              <span className="zq-eyebrow">PURCHASING RELATIONSHIPS</span>
              <h3>Products supplied</h3>
              <p>Supplier-specific pricing and ordering information.</p>
            </div>

            {canManageSuppliers && (
              <button
                className="zq-primary-button zq-supplier-add-button"
                onClick={startNewProductLink}
                disabled={
                  !selectedSupplier.is_active
                  || availableProducts.length === 0
                }
              >
                + Link product
              </button>
            )}
          </div>

          {showProductForm && canManageSuppliers && (
            <form
              className="zq-supplier-product-form"
              onSubmit={saveProductLink}
            >
              <div className="zq-panel-heading">
                <div>
                  <h3>
                    {editingProductId
                      ? 'Edit purchasing details'
                      : 'Link a product'}
                  </h3>
                  <p>Set the supplier's cost and ordering terms.</p>
                </div>

                <button
                  type="button"
                  className="zq-secondary-button"
                  onClick={closeProductForm}
                  disabled={savingProduct}
                >
                  Cancel
                </button>
              </div>

              <div className="zq-supplier-product-grid">
                {!editingProductId && (
                  <div className="zq-form-field">
                    <label htmlFor="supplier-product">Product *</label>
                    <select
                      id="supplier-product"
                      value={productForm.product_id}
                      onChange={(event) => updateProductField(
                        'product_id',
                        event.target.value,
                      )}
                      required
                    >
                      <option value="">Select a product</option>

                      {availableProducts.map((product) => (
                        <option key={product.id} value={product.id}>
                          {product.name} ({product.sku})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="zq-form-field">
                  <label htmlFor="supplier-product-sku">Supplier SKU</label>
                  <input
                    id="supplier-product-sku"
                    value={productForm.supplier_sku}
                    onChange={(event) => updateProductField(
                      'supplier_sku',
                      event.target.value,
                    )}
                    placeholder="Supplier's product reference"
                  />
                </div>

                <div className="zq-form-field">
                  <label htmlFor="supplier-unit-cost">Unit cost *</label>
                  <input
                    id="supplier-unit-cost"
                    type="number"
                    min="0"
                    step="0.01"
                    value={productForm.unit_cost}
                    onChange={(event) => updateProductField(
                      'unit_cost',
                      event.target.value,
                    )}
                    required
                  />
                </div>

                <div className="zq-form-field">
                  <label htmlFor="supplier-currency">Currency</label>
                  <select
                    id="supplier-currency"
                    value={productForm.currency_code}
                    onChange={(event) => updateProductField(
                      'currency_code',
                      event.target.value,
                    )}
                  >
                    <option value="ZAR">ZAR — South African Rand</option>
                    <option value="USD">USD — US Dollar</option>
                    <option value="EUR">EUR — Euro</option>
                    <option value="GBP">GBP — Pound Sterling</option>
                  </select>
                </div>

                <div className="zq-form-field">
                  <label htmlFor="supplier-minimum">Minimum order quantity</label>
                  <input
                    id="supplier-minimum"
                    type="number"
                    min="1"
                    step="1"
                    value={productForm.minimum_order_quantity}
                    onChange={(event) => updateProductField(
                      'minimum_order_quantity',
                      event.target.value,
                    )}
                    required
                  />
                </div>

                <div className="zq-form-field">
                  <label htmlFor="supplier-lead-time">Lead time (days)</label>
                  <input
                    id="supplier-lead-time"
                    type="number"
                    min="0"
                    step="1"
                    value={productForm.lead_time_days}
                    onChange={(event) => updateProductField(
                      'lead_time_days',
                      event.target.value,
                    )}
                    placeholder="Optional"
                  />
                </div>
              </div>

              <label className="zq-checkbox-label zq-supplier-preferred">
                <input
                  type="checkbox"
                  checked={productForm.is_preferred}
                  onChange={(event) => updateProductField(
                    'is_preferred',
                    event.target.checked,
                  )}
                />
                <span>Mark as preferred supplier for this product</span>
              </label>

              <div className="zq-product-form-actions">
                <button
                  type="button"
                  className="zq-secondary-button"
                  onClick={closeProductForm}
                  disabled={savingProduct}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="zq-primary-button"
                  disabled={savingProduct}
                >
                  {savingProduct
                    ? 'Saving...'
                    : editingProductId
                      ? 'Save purchasing details'
                      : 'Link product'}
                </button>
              </div>
            </form>
          )}

          <div className="zq-table-wrap">
            <table className="zq-table zq-supplier-products-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Supplier SKU</th>
                  <th>Unit cost</th>
                  <th>Minimum quantity</th>
                  <th>Lead time</th>
                  <th>Supplier status</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {(selectedSupplier.products || []).map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="zq-supplier-product-name">
                        <strong>
                          {item.product?.name || `Product #${item.product_id}`}
                        </strong>
                        <span>{item.product?.sku || 'No product SKU'}</span>
                      </div>
                    </td>

                    <td>{item.supplier_sku || '—'}</td>

                    <td>
                      <strong>
                        {formatPrice(item.unit_cost, item.currency_code)}
                      </strong>
                    </td>

                    <td>{item.minimum_order_quantity}</td>

                    <td>
                      {item.lead_time_days == null
                        ? 'Not specified'
                        : `${item.lead_time_days} days`}
                    </td>

                    <td>
                      {item.is_preferred ? (
                        <span className="zq-preferred-label">Preferred</span>
                      ) : (
                        <span className="zq-muted-label">Standard</span>
                      )}
                    </td>

                    <td>
                      {canManageSuppliers ? (
                        <div className="zq-product-actions">
                          <button
                            className="zq-table-action"
                            onClick={() => startEditProductLink(item)}
                          >
                            Edit
                          </button>

                          <button
                            className="zq-table-action zq-table-action-danger"
                            onClick={() => removeProductLink(item)}
                          >
                            Remove
                          </button>
                        </div>
                      ) : (
                        <span className="zq-muted-label">View only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {linkedProductCount === 0 && (
              <div className="zq-empty-state">
                <strong>No products linked yet</strong>
                <p>
                  Linked products will appear here when they are added to
                  this supplier.
                </p>
              </div>
            )}
          </div>
        </section>
      )}
    </section>
  )
}

export default SupplierManagement