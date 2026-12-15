
import { useCallback, useEffect, useMemo, useState } from 'react'
import './StaffManagement.css'

const STAFF_ROLES = [
  { value: 'manager', label: 'Manager' },
  { value: 'inventory_staff', label: 'Inventory Staff' },
  { value: 'sales_staff', label: 'Sales Staff' },
]

const STAFF_STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'disabled', label: 'Disabled' },
]

const EMPTY_FORM = {
  email: '',
  password: '',
  role: 'sales_staff',
}

function roleLabel(role) {
  return STAFF_ROLES.find((item) => item.value === role)?.label || role
}

function statusLabel(status) {
  return STAFF_STATUSES.find((item) => item.value === status)?.label || status
}

function errorMessage(data, fallback) {
  if (typeof data?.detail === 'string') return data.detail
  if (Array.isArray(data?.detail)) {
    return data.detail.map((item) => item.msg || 'Invalid information').join(' ')
  }
  return fallback
}

async function staffRequest(endpoint, token, options = {}) {
  const response = await fetch(`/api${endpoint}`, {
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
    throw new Error(errorMessage(data, `Request failed (${response.status}).`))
  }

  return data
}

export default function StaffManagement({ token, onDataChanged }) {
  const [staff, setStaff] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingId, setSavingId] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadStaff = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const data = await staffRequest('/staff', token)
      setStaff(Array.isArray(data) ? data : [])
    } catch (err) {
      setError(err.message || 'Unable to load staff accounts.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    loadStaff()
  }, [loadStaff])

  const filteredStaff = useMemo(() => {
    const term = search.trim().toLowerCase()

    return staff.filter((person) => {
      const matchesSearch = !term ||
        person.email?.toLowerCase().includes(term)

      const matchesRole = roleFilter === 'all' ||
        person.role === roleFilter

      const matchesStatus = statusFilter === 'all' ||
        person.account_status === statusFilter

      return matchesSearch && matchesRole && matchesStatus
    })
  }, [staff, search, roleFilter, statusFilter])

  const activeCount = staff.filter(
    (person) => person.account_status === 'active',
  ).length

  const suspendedCount = staff.filter(
    (person) => person.account_status === 'suspended',
  ).length

  const disabledCount = staff.filter(
    (person) => person.account_status === 'disabled',
  ).length

  function updateForm(field, value) {
    setForm((current) => ({ ...current, [field]: value }))
  }

  async function createStaff(event) {
    event.preventDefault()
    setError('')
    setNotice('')

    if (form.password.length < 12) {
      setError('The password must contain at least 12 characters.')
      return
    }

    setSaving(true)

    try {
      await staffRequest('/staff', token, {
        method: 'POST',
        body: JSON.stringify({
          email: form.email.trim().toLowerCase(),
          password: form.password,
          role: form.role,
        }),
      })

      setForm(EMPTY_FORM)
      setShowForm(false)
      setNotice('Staff account created successfully.')
      await loadStaff()
      onDataChanged?.()
    } catch (err) {
      setError(err.message || 'Unable to create the staff account.')
    } finally {
      setSaving(false)
    }
  }

  async function updateStaff(staffId, changes) {
    setError('')
    setNotice('')
    setSavingId(staffId)

    try {
      const updated = await staffRequest(`/staff/${staffId}`, token, {
        method: 'PATCH',
        body: JSON.stringify(changes),
      })

      setStaff((current) => current.map((person) =>
        person.id === staffId ? updated : person
      ))

      setNotice('Staff account updated successfully.')
      onDataChanged?.()
    } catch (err) {
      setError(err.message || 'Unable to update this staff account.')
      await loadStaff()
    } finally {
      setSavingId(null)
    }
  }

  return (
    <section className="zq-staff-workspace">
      <div className="zq-staff-intro">
        <div>
          <h2>Manage your team</h2>
          <p>
            Create staff accounts, assign responsibilities and manage
            account access from one place.
          </p>
        </div>

        <button
          type="button"
          className="zq-staff-primary"
          onClick={() => {
            setShowForm((current) => !current)
            setError('')
            setNotice('')
          }}
        >
          {showForm ? 'Close form' : '+ Add staff member'}
        </button>
      </div>

      <div className="zq-staff-stats">
        <article className="zq-staff-stat">
          <span>Total staff</span>
          <strong>{staff.length}</strong>
          <small>Registered team accounts</small>
        </article>

        <article className="zq-staff-stat">
          <span>Active</span>
          <strong>{activeCount}</strong>
          <small>Accounts currently active</small>
        </article>

        <article className="zq-staff-stat">
          <span>Suspended</span>
          <strong>{suspendedCount}</strong>
          <small>Temporarily restricted</small>
        </article>

        <article className="zq-staff-stat">
          <span>Disabled</span>
          <strong>{disabledCount}</strong>
          <small>Inactive accounts</small>
        </article>
      </div>

      {error && (
        <div className="zq-staff-message error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="zq-staff-message success" role="status">
          {notice}
        </div>
      )}

      {showForm && (
        <form className="zq-staff-form" onSubmit={createStaff}>
          <div className="zq-staff-form-heading">
            <div>
              <h3>Create staff account</h3>
              <p>Enter the new team member's account details.</p>
            </div>
          </div>

          <div className="zq-staff-form-grid">
            <label>
              Email address
              <input
                type="email"
                value={form.email}
                onChange={(event) => updateForm('email', event.target.value)}
                placeholder="staff@example.com"
                autoComplete="off"
                required
              />
            </label>

            <label>
              Temporary password
              <input
                type="password"
                value={form.password}
                onChange={(event) => updateForm('password', event.target.value)}
                placeholder="At least 12 characters"
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                required
              />
              <small>Use a secure temporary password and share it privately.</small>
            </label>

            <label>
              Staff role
              <select
                value={form.role}
                onChange={(event) => updateForm('role', event.target.value)}
              >
                {STAFF_ROLES.map((role) => (
                  <option key={role.value} value={role.value}>
                    {role.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="zq-staff-form-actions">
            <button
              type="button"
              className="zq-staff-secondary"
              onClick={() => {
                setShowForm(false)
                setForm(EMPTY_FORM)
              }}
              disabled={saving}
            >
              Cancel
            </button>

            <button
              type="submit"
              className="zq-staff-primary"
              disabled={saving}
            >
              {saving ? 'Creating account...' : 'Create staff account'}
            </button>
          </div>
        </form>
      )}

      <div className="zq-staff-directory">
        <div className="zq-staff-directory-heading">
          <div>
            <h3>Staff directory</h3>
            <p>{filteredStaff.length} team account(s) shown</p>
          </div>

          <button
            type="button"
            className="zq-staff-secondary"
            onClick={loadStaff}
            disabled={loading || saving || savingId !== null}
          >
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        <div className="zq-staff-filters">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search staff by email..."
            aria-label="Search staff by email"
          />

          <select
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
            aria-label="Filter by role"
          >
            <option value="all">All roles</option>
            {STAFF_ROLES.map((role) => (
              <option key={role.value} value={role.value}>
                {role.label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            aria-label="Filter by account status"
          >
            <option value="all">All statuses</option>
            {STAFF_STATUSES.map((status) => (
              <option key={status.value} value={status.value}>
                {status.label}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="zq-staff-empty">Loading staff accounts...</div>
        ) : filteredStaff.length === 0 ? (
          <div className="zq-staff-empty">
            {staff.length === 0
              ? 'No staff accounts have been created yet.'
              : 'No staff accounts match your search or filters.'}
          </div>
        ) : (
          <div className="zq-staff-table-wrap">
            <table className="zq-staff-table">
              <thead>
                <tr>
                  <th>Staff member</th>
                  <th>Role</th>
                  <th>Account status</th>
                  <th>Email verification</th>
                </tr>
              </thead>

              <tbody>
                {filteredStaff.map((person) => (
                  <tr key={person.id}>
                    <td>
                      <div className="zq-staff-person">
                        <span className="zq-staff-avatar">
                          {(person.email || '?').charAt(0).toUpperCase()}
                        </span>
                        <div>
                          <strong>{person.email}</strong>
                          <small>Staff ID: {person.id}</small>
                        </div>
                      </div>
                    </td>

                    <td>
                      <select
                        value={person.role}
                        disabled={savingId === person.id || saving}
                        aria-label={`Role for ${person.email}`}
                        onChange={(event) => updateStaff(person.id, {
                          role: event.target.value,
                        })}
                      >
                        {STAFF_ROLES.map((role) => (
                          <option key={role.value} value={role.value}>
                            {role.label}
                          </option>
                        ))}
                      </select>
                      <span className="zq-staff-sr-only">
                        Current role: {roleLabel(person.role)}
                      </span>
                    </td>

                    <td>
                      <select
                        className={`zq-staff-status-select status-${person.account_status}`}
                        value={person.account_status}
                        disabled={savingId === person.id || saving}
                        aria-label={`Account status for ${person.email}`}
                        onChange={(event) => updateStaff(person.id, {
                          account_status: event.target.value,
                        })}
                      >
                        {STAFF_STATUSES.map((status) => (
                          <option key={status.value} value={status.value}>
                            {status.label}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td>
                      <span className={`zq-staff-verification ${
                        person.is_email_verified ? 'verified' : 'unverified'
                      }`}>
                        {person.is_email_verified ? 'Verified' : 'Not verified'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
