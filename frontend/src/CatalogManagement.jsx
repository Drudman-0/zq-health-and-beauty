
import { useEffect, useMemo, useState } from 'react'

const API_BASE_URL = '/api'

const EMPTY_CATEGORY = {
  name: '',
  slug: '',
  description: '',
  is_active: true,
}

const EMPTY_BRAND = {
  name: '',
  slug: '',
  description: '',
  logo_url: '',
  is_active: true,
}

async function request(endpoint, token, options = {}) {
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  })

  const data = response.status === 204
    ? null
    : await response.json().catch(() => null)

  if (!response.ok) {
    throw new Error(data?.detail || `Request failed (${response.status}).`)
  }

  return data
}

function makeSlug(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function CatalogManagement({
  token,
  type,
  categories,
  brands,
  onDataChanged,
}) {
  const isCategory = type === 'categories'
  const title = isCategory ? 'Categories' : 'Brands'
  const singular = isCategory ? 'category' : 'brand'
  const endpoint = isCategory ? '/catalog/categories' : '/catalog/brands'

  const records = isCategory ? categories : brands
  const emptyForm = isCategory ? EMPTY_CATEGORY : EMPTY_BRAND

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    setSearch('')
    setStatusFilter('all')
    setShowForm(false)
    setEditingId(null)
    setForm(emptyForm)
    setError('')
    setNotice('')
  }, [type])

  const filteredRecords = useMemo(() => {
    return records.filter((record) => {
      const text = [
        record.name,
        record.slug,
        record.description || '',
      ].join(' ').toLowerCase()

      const matchesSearch = text.includes(search.toLowerCase())

      const matchesStatus = statusFilter === 'all'
        || (statusFilter === 'active' && record.is_active)
        || (statusFilter === 'inactive' && !record.is_active)

      return matchesSearch && matchesStatus
    })
  }, [records, search, statusFilter])

  const activeCount = records.filter((record) => record.is_active).length
  const inactiveCount = records.length - activeCount

  function updateField(field, value) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }))
  }

  function startNew() {
    setEditingId(null)
    setForm(emptyForm)
    setShowForm(true)
    setError('')
    setNotice('')
  }

  function startEdit(record) {
    setEditingId(record.id)

    setForm({
      name: record.name || '',
      slug: record.slug || '',
      description: record.description || '',
      ...(isCategory ? {} : { logo_url: record.logo_url || '' }),
      is_active: Boolean(record.is_active),
    })

    setShowForm(true)
    setError('')
    setNotice('')
  }

  function closeForm() {
    setShowForm(false)
    setEditingId(null)
    setForm(emptyForm)
  }

  async function saveRecord(event) {
    event.preventDefault()

    setSaving(true)
    setError('')
    setNotice('')

    try {
      const payload = {
        name: form.name.trim(),
        slug: form.slug.trim().toLowerCase(),
        description: form.description.trim() || null,
      }

      if (!payload.name || !payload.slug) {
        throw new Error('Name and URL slug are required.')
      }

      if (!isCategory) {
        payload.logo_url = form.logo_url.trim() || null
      }

      if (editingId) {
        payload.is_active = Boolean(form.is_active)

        await request(`${endpoint}/${editingId}`, token, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
      } else {
        await request(endpoint, token, {
          method: 'POST',
          body: JSON.stringify(payload),
        })
      }

      await onDataChanged()

      setNotice(
        editingId
          ? `${title.slice(0, -1)} updated successfully.`
          : `${title.slice(0, -1)} created successfully.`,
      )

      closeForm()
    } catch (err) {
      setError(err.message || `Unable to save this ${singular}.`)
    } finally {
      setSaving(false)
    }
  }

  async function toggleStatus(record) {
    const action = record.is_active ? 'deactivate' : 'activate'

    const confirmed = window.confirm(
      `Are you sure you want to ${action} "${record.name}"?`,
    )

    if (!confirmed) return

    setError('')
    setNotice('')

    try {
      await request(`${endpoint}/${record.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          is_active: !record.is_active,
        }),
      })

      await onDataChanged()

      setNotice(
        record.is_active
          ? `${title.slice(0, -1)} deactivated successfully.`
          : `${title.slice(0, -1)} activated successfully.`,
      )
    } catch (err) {
      setError(err.message || `Unable to update this ${singular}.`)
    }
  }

  return (
    <section className="zq-products-workspace">
      <section className="zq-stat-grid zq-product-stat-grid">
        <article className="zq-stat-card">
          <span>Total {title.toLowerCase()}</span>
          <strong>{records.length}</strong>
          <small>Records in your catalogue</small>
        </article>

        <article className="zq-stat-card">
          <span>Active</span>
          <strong>{activeCount}</strong>
          <small>Available for product assignment</small>
        </article>

        <article className="zq-stat-card zq-stat-warning">
          <span>Inactive</span>
          <strong>{inactiveCount}</strong>
          <small>Not available for new assignments</small>
        </article>
      </section>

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

      {showForm && (
        <section className="zq-panel zq-product-form-panel">
          <div className="zq-panel-heading">
            <div>
              <span className="zq-eyebrow">
                {editingId ? 'UPDATE CATALOGUE' : 'NEW CATALOGUE RECORD'}
              </span>
              <h2>
                {editingId
                  ? `Edit ${singular}`
                  : `Add a ${singular}`}
              </h2>
              <p>Enter the information below.</p>
            </div>

            <button
              type="button"
              className="zq-secondary-button"
              onClick={closeForm}
              disabled={saving}
            >
              Cancel
            </button>
          </div>

          <form className="zq-product-form" onSubmit={saveRecord}>
            <div className="zq-product-form-grid">
              <div className="zq-form-field">
                <label htmlFor={`${type}-name`}>Name *</label>
                <input
                  id={`${type}-name`}
                  value={form.name}
                  onChange={(event) => {
                    const name = event.target.value

                    setForm((current) => ({
                      ...current,
                      name,
                      slug: editingId
                        ? current.slug
                        : makeSlug(name),
                    }))
                  }}
                  placeholder={isCategory ? 'e.g. Skincare' : 'e.g. Nivea'}
                  minLength={2}
                  maxLength={120}
                  required
                />
              </div>

              <div className="zq-form-field">
                <label htmlFor={`${type}-slug`}>URL slug *</label>
                <input
                  id={`${type}-slug`}
                  value={form.slug}
                  onChange={(event) => updateField('slug', makeSlug(event.target.value))}
                  placeholder={isCategory ? 'skincare' : 'nivea'}
                  minLength={2}
                  maxLength={140}
                  required
                />
              </div>

              {!isCategory && (
                <div className="zq-form-field">
                  <label htmlFor="brand-logo-url">Logo URL</label>
                  <input
                    id="brand-logo-url"
                    type="url"
                    value={form.logo_url}
                    onChange={(event) => updateField('logo_url', event.target.value)}
                    placeholder="https://example.com/logo.png"
                  />
                  <small className="zq-field-help">
                    Optional. Provide an existing public logo image URL.
                  </small>
                </div>
              )}
            </div>

            <div className="zq-form-field zq-description-field">
              <label htmlFor={`${type}-description`}>Description</label>
              <textarea
                id={`${type}-description`}
                rows="4"
                value={form.description}
                onChange={(event) => updateField('description', event.target.value)}
                placeholder={`Describe this ${singular}...`}
              />
            </div>

            {editingId && (
              <div className="zq-product-options">
                <label className="zq-checkbox-label">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(event) => updateField('is_active', event.target.checked)}
                  />
                  <span>
                    Active — available for new product assignments
                  </span>
                </label>
              </div>
            )}

            <div className="zq-product-form-actions">
              <button
                type="button"
                className="zq-secondary-button"
                onClick={closeForm}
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
                  ? 'Saving...'
                  : editingId
                    ? 'Save changes'
                    : `Create ${singular}`}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="zq-panel">
        <div className="zq-panel-heading zq-inventory-heading">
          <div>
            <span className="zq-eyebrow">CATALOGUE MANAGEMENT</span>
            <h2>All {title.toLowerCase()}</h2>
            <p>
              Create, update and manage your {title.toLowerCase()}.
            </p>
          </div>

          <button
            className="zq-primary-button"
            onClick={startNew}
            disabled={showForm}
          >
            + Add {singular}
          </button>
        </div>

        <div className="zq-product-filters">
          <input
            className="zq-search-input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={`Search ${title.toLowerCase()}...`}
            aria-label={`Search ${title.toLowerCase()}`}
          />

          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            aria-label={`Filter ${title.toLowerCase()} by status`}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        <div className="zq-table-wrap">
          <table className="zq-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>URL slug</th>
                <th>Description</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {filteredRecords.map((record) => (
                <tr key={record.id}>
                  <td>
                    <strong>{record.name}</strong>
                    {!isCategory && record.logo_url && (
                      <div className="zq-catalog-logo">
                        <img src={record.logo_url} alt="" loading="lazy" />
                      </div>
                    )}
                  </td>

                  <td>{record.slug}</td>
                  <td>{record.description || '—'}</td>

                  <td>
                    <span className={`zq-status ${record.is_active ? 'healthy' : 'low'}`}>
                      {record.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>

                  <td>
                    <div className="zq-product-actions">
                      <button
                        className="zq-table-action"
                        onClick={() => startEdit(record)}
                        disabled={showForm}
                      >
                        Edit
                      </button>

                      <button
                        className="zq-table-action"
                        onClick={() => toggleStatus(record)}
                        disabled={showForm}
                      >
                        {record.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {filteredRecords.length === 0 && (
            <div className="zq-empty-state">
              <strong>
                {records.length === 0
                  ? `No ${title.toLowerCase()} have been added yet`
                  : `No matching ${title.toLowerCase()}`}
              </strong>
              <p>
                {records.length === 0
                  ? `Create your first ${singular} to organise your product catalogue.`
                  : 'Try changing your search or status filter.'}
              </p>
            </div>
          )}
        </div>
      </section>
    </section>
  )
}

export default CatalogManagement
