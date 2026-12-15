
import { useCallback, useEffect, useState } from 'react'
import CatalogManagement from './CatalogManagement'
import InventoryManagement from './InventoryManagement'
import './AdminApp.css'
import SupplierManagement from './SupplierManagement'
import PurchaseOrderManagement from './PurchaseOrderManagement'
import SalesOrderManagement from './SalesOrderManagement'
import PaymentManagement from './PaymentManagement'
import StaffManagement from './StaffManagement'

const API_BASE_URL = '/api'
const MAX_IMAGE_SIZE = 5 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

const DASHBOARD_ROLES = [
  'admin',
  'manager',
  'inventory_staff',
  'sales_staff',
]

const CATALOG_MANAGEMENT_ROLES = ['admin', 'manager']
const MOVEMENT_VIEW_ROLES = ['admin', 'manager', 'inventory_staff']

const ROLE_LABELS = {
  admin: 'Administrator',
  manager: 'Manager',
  inventory_staff: 'Inventory Staff',
  sales_staff: 'Sales Staff',
}

const EMPTY_PRODUCT = {
  sku: '',
  name: '',
  slug: '',
  description: '',
  price: '0.00',
  compare_at_price: '',
  currency_code: 'ZAR',
  image_url: '',
  category_id: '',
  brand_id: '',
  is_active: false,
  is_featured: false,
  track_inventory: true,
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

async function uploadProductImage(productId, file, token) {
  const formData = new FormData()
  formData.append('image', file)

  const response = await fetch(
    `${API_BASE_URL}/catalog/products/${productId}/image`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    },
  )

  const data = await response.json().catch(() => null)

  if (!response.ok) {
    throw new Error(data?.detail || `Image upload failed (${response.status}).`)
  }

  return data
}

function formatNumber(value) {
  return new Intl.NumberFormat('en-ZA').format(Number(value || 0))
}

function formatPrice(value, currency = 'ZAR') {
  if (value === null || value === undefined || value === '') {
    return 'Not set'
  }

  return new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency,
  }).format(Number(value || 0))
}

function formatDate(value) {
  if (!value) return 'Not available'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return 'Not available'

  return new Intl.DateTimeFormat('en-ZA', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function makeSlug(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function getProductById(products, productId) {
  return products.find(
    (product) => Number(product.id) === Number(productId),
  )
}

function getProductDisplayName(products, productId) {
  const product = getProductById(products, productId)
  return product?.name || `Product #${productId}`
}

function getStockStatus(item) {
  const available = Number(item.available_quantity || 0)
  const reorderLevel = Number(item.reorder_level || 0)

  if (available <= 0) return 'out_of_stock'
  if (available <= reorderLevel) return 'low_stock'

  return 'healthy'
}

function AdminApp() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [token, setToken] = useState(null)
  const [user, setUser] = useState(null)

  const [locations, setLocations] = useState([])
  const [stock, setStock] = useState([])
  const [movements, setMovements] = useState([])

  const [products, setProducts] = useState([])
  const [categories, setCategories] = useState([])
  const [brands, setBrands] = useState([])

  const [loading, setLoading] = useState(false)
  const [loginLoading, setLoginLoading] = useState(false)
  const [productLoading, setProductLoading] = useState(false)
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [savingProduct, setSavingProduct] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)

  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [activeView, setActiveView] = useState('overview')

  const [supplierRefreshKey, setSupplierRefreshKey] = useState(0)
  const [purchaseOrderRefreshKey, setPurchaseOrderRefreshKey] = useState(0)
  const [salesOrderRefreshKey, setSalesOrderRefreshKey] = useState(0)
  const [paymentRefreshKey, setPaymentRefreshKey] = useState(0)
  const [staffRefreshKey, setStaffRefreshKey] = useState(0)

  const [productSearch, setProductSearch] = useState('')
  const [productStatus, setProductStatus] = useState('all')
  const [productCategory, setProductCategory] = useState('all')

  const [showProductForm, setShowProductForm] = useState(false)
  const [editingProductId, setEditingProductId] = useState(null)
  const [productForm, setProductForm] = useState(EMPTY_PRODUCT)

  const [selectedImage, setSelectedImage] = useState(null)
  const [imagePreview, setImagePreview] = useState('')

  const role = user?.role

  const canManageCatalog = CATALOG_MANAGEMENT_ROLES.includes(role)
  const canManageProducts = canManageCatalog
  const canManageProductStatus = role === 'admin'
  const canManageProductImages = role === 'admin'

  const canManageInventory = [
    'admin',
    'manager',
    'inventory_staff',
  ].includes(role)

  const canViewMovements = MOVEMENT_VIEW_ROLES.includes(role)

  const canManageSuppliers = CATALOG_MANAGEMENT_ROLES.includes(role)
  const canViewSuppliers = [
    'admin',
    'manager',
    'inventory_staff',
  ].includes(role)

  const canManageSalesOrders = [
    'admin',
    'manager',
    'sales_staff',
  ].includes(role)

  const canViewSalesOrders = [
    'admin',
    'manager',
    'inventory_staff',
    'sales_staff',
  ].includes(role)

  const canManagePayments = role === 'admin'
  const canManageStaff = role === 'admin'

  useEffect(() => {
    if (!imagePreview || !imagePreview.startsWith('blob:')) {
      return undefined
    }

    return () => URL.revokeObjectURL(imagePreview)
  }, [imagePreview])

  const loadDashboard = useCallback(async (accessToken, account = user) => {
    setLoading(true)
    setError('')
    setNotice('')

    const currentRole = account?.role

    try {
      const requests = [
        apiRequest('/inventory/locations', accessToken),
        apiRequest('/inventory/stock?limit=500&offset=0', accessToken),

        currentRole && MOVEMENT_VIEW_ROLES.includes(currentRole)
          ? apiRequest('/inventory/movements?limit=10&offset=0', accessToken)
          : Promise.resolve([]),

        currentRole && CATALOG_MANAGEMENT_ROLES.includes(currentRole)
          ? apiRequest('/catalog/products/manage?limit=500&offset=0', accessToken)
          : apiRequest('/catalog/products', accessToken),
      ]

      const results = await Promise.allSettled(requests)

      const [
        locationResult,
        stockResult,
        movementResult,
        productResult,
      ] = results

      const failures = []

      if (locationResult.status === 'fulfilled') {
        setLocations(Array.isArray(locationResult.value) ? locationResult.value : [])
      } else {
        setLocations([])
        failures.push('inventory locations')
      }

      if (stockResult.status === 'fulfilled') {
        setStock(Array.isArray(stockResult.value) ? stockResult.value : [])
      } else {
        setStock([])
        failures.push('inventory records')
      }

      if (movementResult.status === 'fulfilled') {
        setMovements(Array.isArray(movementResult.value) ? movementResult.value : [])
      } else {
        setMovements([])
        failures.push('stock activity')
      }

      if (productResult.status === 'fulfilled') {
        setProducts(Array.isArray(productResult.value) ? productResult.value : [])
      } else {
        setProducts([])
        failures.push('products')
      }

      if (failures.length > 0) {
        setError(
          `Some dashboard information could not be loaded: ${failures.join(', ')}. Please refresh or check your access permissions.`,
        )
      }
    } catch (err) {
      setError(err.message || 'Unable to load the dashboard.')
    } finally {
      setLoading(false)
    }
  }, [user])

  const loadCatalogData = useCallback(async (accessToken) => {
    if (!canManageCatalog) {
      setCategories([])
      setBrands([])
      return
    }

    setCatalogLoading(true)

    try {
      const [categoryData, brandData] = await Promise.all([
        apiRequest('/catalog/categories/manage', accessToken),
        apiRequest('/catalog/brands/manage', accessToken),
      ])

      setCategories(Array.isArray(categoryData) ? categoryData : [])
      setBrands(Array.isArray(brandData) ? brandData : [])
    } finally {
      setCatalogLoading(false)
    }
  }, [canManageCatalog])

  const loadProducts = useCallback(async (accessToken, account = user) => {
    setProductLoading(true)
    setError('')

    try {
      const canManage = CATALOG_MANAGEMENT_ROLES.includes(account?.role)

      const productEndpoint = canManage
        ? '/catalog/products/manage?limit=500&offset=0'
        : '/catalog/products'

      const categoryEndpoint = canManage
        ? '/catalog/categories/manage'
        : '/catalog/categories'

      const brandEndpoint = canManage
        ? '/catalog/brands/manage'
        : '/catalog/brands'

      const [productData, categoryData, brandData] = await Promise.all([
        apiRequest(productEndpoint, accessToken),
        apiRequest(categoryEndpoint, accessToken),
        apiRequest(brandEndpoint, accessToken),
      ])

      setProducts(Array.isArray(productData) ? productData : [])
      setCategories(Array.isArray(categoryData) ? categoryData : [])
      setBrands(Array.isArray(brandData) ? brandData : [])
    } catch (err) {
      setError(err.message || 'Unable to load product information.')
    } finally {
      setProductLoading(false)
    }
  }, [user])

  async function handleLogin(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    setLoginLoading(true)

    try {
      const result = await apiRequest('/auth/login', null, {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          password,
        }),
      })

      if (!result?.access_token) {
        throw new Error('The login response did not contain an access token.')
      }

      const accessToken = result.access_token
      const account = await apiRequest('/auth/me', accessToken)

      if (!DASHBOARD_ROLES.includes(account?.role)) {
        throw new Error(
          'Your account does not have permission to access this dashboard.',
        )
      }

      setToken(accessToken)
      setUser(account)
      setPassword('')
      setActiveView('overview')
      setNotice('Welcome to your ZQ management dashboard.')

      await loadDashboard(accessToken, account)
    } catch (err) {
      setToken(null)
      setUser(null)
      setError(err.message || 'Unable to sign in. Please check your details.')
    } finally {
      setLoginLoading(false)
    }
  }

  function closeProductForm() {
    setShowProductForm(false)
    setEditingProductId(null)
    setProductForm(EMPTY_PRODUCT)
    setSelectedImage(null)
    setImagePreview('')
  }

  function handleLogout() {
    setToken(null)
    setUser(null)
    setLocations([])
    setStock([])
    setMovements([])
    setProducts([])
    setCategories([])
    setBrands([])
    setEmail('')
    setPassword('')
    setProductSearch('')
    setProductStatus('all')
    setProductCategory('all')
    setError('')
    setNotice('')
    setActiveView('overview')
    closeProductForm()
  }

  async function openProducts() {
    closeProductForm()
    setActiveView('products')
    setError('')
    setNotice('')
    await loadProducts(token)
  }

  async function openCatalog(view) {
    closeProductForm()
    setActiveView(view)
    setError('')
    setNotice('')

    try {
      await loadCatalogData(token)
    } catch (err) {
      setError(err.message || 'Unable to load categories and brands.')
    }
  }

  function openView(view) {
    closeProductForm()
    setActiveView(view)
    setError('')
    setNotice('')
  }

  async function refreshCurrentView() {
    if (activeView === 'staff') {
      setStaffRefreshKey((current) => current + 1)
      return
    }

    if (activeView === 'payments') {
      setPaymentRefreshKey((current) => current + 1)
      return
    }

    if (activeView === 'sales-orders') {
      setSalesOrderRefreshKey((current) => current + 1)
      return
    }

    if (activeView === 'purchase-orders') {
      setPurchaseOrderRefreshKey((current) => current + 1)
      return
    }

    if (activeView === 'suppliers') {
      setSupplierRefreshKey((current) => current + 1)
      return
    }

    if (activeView === 'products') {
      await loadProducts(token)
      return
    }

    if (activeView === 'categories' || activeView === 'brands') {
      try {
        await loadCatalogData(token)
      } catch (err) {
        setError(err.message || 'Unable to refresh catalogue information.')
      }
      return
    }

    await loadDashboard(token)
  }

  function updateProductField(field, value) {
    setProductForm((current) => ({
      ...current,
      [field]: value,
    }))
  }

  function startNewProduct() {
    if (!canManageProducts) return

    setEditingProductId(null)
    setProductForm(EMPTY_PRODUCT)
    setSelectedImage(null)
    setImagePreview('')
    setShowProductForm(true)
    setError('')
    setNotice('')
  }

  function startEditProduct(product) {
    if (!canManageProducts) return

    setEditingProductId(product.id)
    setProductForm({
      sku: product.sku || '',
      name: product.name || '',
      slug: product.slug || '',
      description: product.description || '',
      price: String(product.price ?? '0.00'),
      compare_at_price: product.compare_at_price == null
        ? ''
        : String(product.compare_at_price),
      currency_code: product.currency_code || 'ZAR',
      image_url: product.image_url || '',
      category_id: String(product.category_id || ''),
      brand_id: product.brand_id ? String(product.brand_id) : '',
      is_active: Boolean(product.is_active),
      is_featured: Boolean(product.is_featured),
      track_inventory: Boolean(product.track_inventory),
    })

    setSelectedImage(null)
    setImagePreview(product.image_url || '')
    setShowProductForm(true)
    setError('')
    setNotice('')
  }

  function handleImageSelection(event) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) return

    setError('')
    setNotice('')

    if (!canManageProductImages) {
      setError('Only administrators can upload product images.')
      return
    }

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setError('Choose a JPEG, PNG or WebP image.')
      return
    }

    if (file.size > MAX_IMAGE_SIZE) {
      setError('The image is too large. Choose an image no bigger than 5 MB.')
      return
    }

    setSelectedImage(file)
    setImagePreview(URL.createObjectURL(file))
  }

  function removeSelectedImage() {
    setSelectedImage(null)
    setImagePreview(productForm.image_url || '')
  }

  async function saveProduct(event) {
    event.preventDefault()

    if (!canManageProducts) {
      setError('You do not have permission to manage products.')
      return
    }

    setSavingProduct(true)
    setError('')
    setNotice('')

    let savedProductId = editingProductId
    let productWasSaved = false

    try {
      if (!productForm.category_id) {
        throw new Error('Please select a product category.')
      }

      const payload = {
        sku: productForm.sku.trim().toUpperCase(),
        name: productForm.name.trim(),
        slug: productForm.slug.trim().toLowerCase(),
        description: productForm.description.trim() || null,
        currency_code: 'ZAR',
        category_id: Number(productForm.category_id),
        brand_id: productForm.brand_id
          ? Number(productForm.brand_id)
          : null,
        is_featured: Boolean(productForm.is_featured),
        track_inventory: Boolean(productForm.track_inventory),
      }

      if (role === 'admin') {
        const price = Number(productForm.price)

        if (!Number.isFinite(price) || price < 0) {
          throw new Error('Enter a valid selling price.')
        }

        let compareAtPrice = null

        if (productForm.compare_at_price.trim() !== '') {
          compareAtPrice = Number(productForm.compare_at_price)

          if (!Number.isFinite(compareAtPrice) || compareAtPrice < price) {
            throw new Error(
              'The compare-at price must be valid and at least the selling price.',
            )
          }
        }

        payload.price = price
        payload.compare_at_price = compareAtPrice
        payload.is_active = Boolean(productForm.is_active)
        payload.image_url = productForm.image_url.trim() || null
      }

      if (!payload.sku || !payload.name || !payload.slug) {
        throw new Error('SKU, product name and URL slug are required.')
      }

      if (editingProductId) {
        await apiRequest(`/catalog/products/${editingProductId}`, token, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })

        productWasSaved = true
      } else {
        const createdProduct = await apiRequest('/catalog/products', token, {
          method: 'POST',
          body: JSON.stringify(payload),
        })

        savedProductId = createdProduct?.id
        productWasSaved = true

        if (!savedProductId && selectedImage) {
          const refreshedProducts = await apiRequest(
            '/catalog/products/manage?limit=500&offset=0',
            token,
          )

          const matchingProduct = Array.isArray(refreshedProducts)
            ? refreshedProducts.find((product) => product.sku === payload.sku)
            : null

          savedProductId = matchingProduct?.id
        }
      }

      if (selectedImage && role === 'admin') {
        if (!savedProductId) {
          throw new Error(
            'The product was saved, but its ID could not be found. Edit the product and try uploading the image again.',
          )
        }

        setUploadingImage(true)

        try {
          await uploadProductImage(savedProductId, selectedImage, token)
        } finally {
          setUploadingImage(false)
        }
      }

      closeProductForm()

      setNotice(
        role === 'manager'
          ? 'Product saved as inactive and without pricing. An administrator can complete its publication details.'
          : selectedImage
            ? 'Product and image saved successfully.'
            : editingProductId
              ? 'Product updated successfully.'
              : 'Product created successfully.',
      )

      await loadProducts(token)
    } catch (err) {
      if (productWasSaved) {
        closeProductForm()
        await loadProducts(token)
        setError(
          `The product was saved, but the image or final step failed: ${err.message} You can edit the product and try again.`,
        )
      } else {
        setError(err.message || 'Unable to save this product.')
      }
    } finally {
      setSavingProduct(false)
      setUploadingImage(false)
    }
  }

  async function toggleProductStatus(product) {
    if (!canManageProductStatus) {
      setError('Only administrators can change product publication status.')
      return
    }

    const action = product.is_active ? 'archive' : 'activate'

    const confirmed = window.confirm(
      `Are you sure you want to ${action} "${product.name}"?`,
    )

    if (!confirmed) return

    setError('')
    setNotice('')

    try {
      await apiRequest(`/catalog/products/${product.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          is_active: !product.is_active,
        }),
      })

      setNotice(
        product.is_active
          ? 'Product archived. It will no longer appear in the public store.'
          : 'Product activated. It can now appear in the public store.',
      )

      await loadProducts(token)
    } catch (err) {
      setError(err.message || 'Unable to update product status.')
    }
  }

  const totalOnHand = stock.reduce(
    (total, item) => total + Number(item.quantity_on_hand || 0),
    0,
  )

  const totalReserved = stock.reduce(
    (total, item) => total + Number(item.reserved_quantity || 0),
    0,
  )

  const totalAvailable = stock.reduce(
    (total, item) => total + Number(item.available_quantity || 0),
    0,
  )

  const lowStockItems = stock.filter(
    (item) => getStockStatus(item) === 'low_stock',
  )

  const outOfStockItems = stock.filter(
    (item) => getStockStatus(item) === 'out_of_stock',
  )

  const attentionItems = [...outOfStockItems, ...lowStockItems]

  const filteredProducts = products.filter((product) => {
    const matchesSearch = [
      product.name,
      product.sku,
      product.slug,
    ].join(' ').toLowerCase().includes(productSearch.toLowerCase())

    const matchesStatus = productStatus === 'all'
      || (productStatus === 'active' && product.is_active)
      || (productStatus === 'inactive' && !product.is_active)

    const matchesCategory = productCategory === 'all'
      || String(product.category_id) === productCategory

    return matchesSearch && matchesStatus && matchesCategory
  })

  const activeProductCount = products.filter((product) => product.is_active).length
  const inactiveProductCount = products.length - activeProductCount

  if (!token || !user) {
    return (
      <main className="zq-admin zq-admin-login-page">
        <section className="zq-login-card">
          <div className="zq-admin-brand">
            <img
              className="zq-brand-logo"
              src="/zq-logo.jpg"
              alt="ZQ Health & Beauty"
            />
            <span className="zq-brand-caption">MANAGEMENT</span>
          </div>

          <div className="zq-login-heading">
            <span className="zq-eyebrow">STAFF & OWNER PORTAL</span>
            <h1>Welcome back.</h1>
            <p>Sign in to access your authorised workspace.</p>
          </div>

          {error && (
            <div className="zq-alert zq-alert-error" role="alert">
              {error}
            </div>
          )}

          <form className="zq-login-form" onSubmit={handleLogin}>
            <label htmlFor="owner-email">Email address</label>
            <input
              id="owner-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              autoComplete="username"
              required
            />

            <label htmlFor="owner-password">Password</label>
            <input
              id="owner-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              autoComplete="current-password"
              required
            />

            <button
              className="zq-primary-button zq-login-button"
              type="submit"
              disabled={loginLoading}
            >
              {loginLoading ? 'Signing in...' : 'Sign in to dashboard'}
            </button>
          </form>

          <p className="zq-login-footnote">
            Secure access for authorised ZQ team members.
          </p>
        </section>
      </main>
    )
  }

  return (
    <main className="zq-admin">
      <aside className="zq-sidebar">
        <div className="zq-admin-brand">
          <img
            className="zq-brand-logo"
            src="/zq-logo.jpg"
            alt="ZQ Health & Beauty"
          />
          <span className="zq-brand-caption">MANAGEMENT</span>
        </div>

        <div className="zq-sidebar-section">
          <span className="zq-sidebar-label">WORKSPACE</span>

          <button
            className={`zq-nav-button ${activeView === 'overview' ? 'active' : ''}`}
            onClick={() => openView('overview')}
          >
            <span className="zq-nav-icon">⌂</span>
            Overview
          </button>

          <button
            className={`zq-nav-button ${activeView === 'products' ? 'active' : ''}`}
            onClick={openProducts}
          >
            <span className="zq-nav-icon">▣</span>
            Products
          </button>

          {canManageCatalog && (
            <>
              <button
                className={`zq-nav-button ${activeView === 'categories' ? 'active' : ''}`}
                onClick={() => openCatalog('categories')}
              >
                <span className="zq-nav-icon">▤</span>
                Categories
              </button>

              <button
                className={`zq-nav-button ${activeView === 'brands' ? 'active' : ''}`}
                onClick={() => openCatalog('brands')}
              >
                <span className="zq-nav-icon">◇</span>
                Brands
              </button>
            </>
          )}

          <button
            className={`zq-nav-button ${activeView === 'inventory' ? 'active' : ''}`}
            onClick={() => openView('inventory')}
          >
            <span className="zq-nav-icon">▦</span>
            Inventory
          </button>

          {canViewMovements && (
            <button
              className={`zq-nav-button ${activeView === 'activity' ? 'active' : ''}`}
              onClick={() => openView('activity')}
            >
              <span className="zq-nav-icon">↻</span>
              Stock activity
            </button>
          )}
        </div>

        {canViewSuppliers && (
          <button
            className={`zq-nav-button ${activeView === 'suppliers' ? 'active' : ''}`}
            onClick={() => openView('suppliers')}
          >
            <span className="zq-nav-icon">♧</span>
            Suppliers
          </button>
        )}

        {canManageInventory && (
          <button
            className={`zq-nav-button ${activeView === 'purchase-orders' ? 'active' : ''}`}
            onClick={() => openView('purchase-orders')}
          >
            <span className="zq-nav-icon">PO</span>
            Purchase Orders
          </button>
        )}

        {canViewSalesOrders && (
          <button
            className={`zq-nav-button ${activeView === 'sales-orders' ? 'active' : ''}`}
            onClick={() => openView('sales-orders')}
          >
            <span className="zq-nav-icon">SO</span>
            Sales Orders
          </button>
        )}

        {canManagePayments && (
          <button
            className={`zq-nav-button ${activeView === 'payments' ? 'active' : ''}`}
            onClick={() => openView('payments')}
          >
            <span className="zq-nav-icon">PM</span>
            Payments
          </button>
        )}

        {canManageStaff && (
          <button
            className={`zq-nav-button ${activeView === 'staff' ? 'active' : ''}`}
            onClick={() => openView('staff')}
          >
            <span className="zq-nav-icon">ST</span>
            Staff Management
          </button>
        )}

        <div className="zq-sidebar-bottom">
          <div className="zq-account-card">
            <div className="zq-account-avatar">
              {(user.email || 'A').charAt(0).toUpperCase()}
            </div>

            <div className="zq-account-copy">
              <strong>{ROLE_LABELS[role] || 'Team member'}</strong>
              <span>{user.email}</span>
            </div>
          </div>

          <button className="zq-logout-button" onClick={handleLogout}>
            Sign out
          </button>
        </div>
      </aside>

      <section className="zq-admin-main">
        <header className="zq-topbar">
          <div>
            <span className="zq-eyebrow">ZQ MANAGEMENT</span>
            <h1>
              {activeView === 'overview' && 'Business overview'}
              {activeView === 'products' && 'Product management'}
              {activeView === 'categories' && 'Category management'}
              {activeView === 'brands' && 'Brand management'}
              {activeView === 'inventory' && 'Inventory management'}
              {activeView === 'activity' && 'Stock activity'}
              {activeView === 'suppliers' && 'Supplier management'}
              {activeView === 'purchase-orders' && 'Purchase order management'}
              {activeView === 'sales-orders' && 'Sales order management'}
              {activeView === 'payments' && 'Payment management'}
              {activeView === 'staff' && 'Staff management'}
            </h1>
          </div>

          <button
            className="zq-refresh-button"
            onClick={refreshCurrentView}
            disabled={loading || productLoading || catalogLoading}
          >
            <span>↻</span>
            {loading || productLoading || catalogLoading
              ? 'Refreshing...'
              : 'Refresh data'}
          </button>
        </header>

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

        {activeView === 'staff' && canManageStaff ? (
          <StaffManagement
            key={staffRefreshKey}
            token={token}
            onDataChanged={() => loadDashboard(token)}
          />
        ) : activeView === 'payments' && canManagePayments ? (
          <PaymentManagement
            key={paymentRefreshKey}
            token={token}
            refreshKey={paymentRefreshKey}
            onDataChanged={() => loadDashboard(token)}
          />
        ) : activeView === 'sales-orders' && canViewSalesOrders ? (
          <SalesOrderManagement
            key={salesOrderRefreshKey}
            token={token}
            refreshKey={salesOrderRefreshKey}
            readOnly={!canManageSalesOrders}
            onDataChanged={() => loadDashboard(token)}
          />
        ) : activeView === 'purchase-orders' && canManageInventory ? (
          <PurchaseOrderManagement
            key={purchaseOrderRefreshKey}
            token={token}
            refreshKey={purchaseOrderRefreshKey}
            onDataChanged={() => loadDashboard(token)}
          />
        ) : activeView === 'suppliers' && canViewSuppliers ? (
          <SupplierManagement
            key={supplierRefreshKey}
            token={token}
            products={products}
            readOnly={!canManageSuppliers}
          />
        ) : activeView === 'categories' || activeView === 'brands' ? (
          catalogLoading ? (
            <div className="zq-loading-panel">
              <div className="zq-loader" />
              <p>Loading catalogue information...</p>
            </div>
          ) : canManageCatalog ? (
            <CatalogManagement
              token={token}
              type={activeView}
              categories={categories}
              brands={brands}
              onDataChanged={() => loadCatalogData(token)}
            />
          ) : null
        ) : activeView === 'products' ? (
          <section className="zq-products-workspace">
            <section className="zq-stat-grid zq-product-stat-grid">
              <article className="zq-stat-card">
                <span>Total products</span>
                <strong>{formatNumber(products.length)}</strong>
                <small>Products in your catalogue</small>
              </article>

              <article className="zq-stat-card">
                <span>Active products</span>
                <strong>{formatNumber(activeProductCount)}</strong>
                <small>Visible in the public store</small>
              </article>

              <article className="zq-stat-card zq-stat-warning">
                <span>Inactive products</span>
                <strong>{formatNumber(inactiveProductCount)}</strong>
                <small>Hidden from the public store</small>
              </article>
            </section>

            {showProductForm && canManageProducts && (
              <section className="zq-panel zq-product-form-panel">
                <div className="zq-panel-heading">
                  <div>
                    <span className="zq-eyebrow">
                      {editingProductId ? 'UPDATE CATALOGUE' : 'NEW CATALOGUE ITEM'}
                    </span>
                    <h2>{editingProductId ? 'Edit product' : 'Add a product'}</h2>
                    <p>
                      {role === 'manager'
                        ? 'Add product information. An administrator will set pricing and publication status.'
                        : 'Enter the product information below.'}
                    </p>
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

                <form className="zq-product-form" onSubmit={saveProduct}>
                  <div className="zq-product-form-grid">
                    <div className="zq-form-field">
                      <label htmlFor="product-name">Product name *</label>
                      <input
                        id="product-name"
                        value={productForm.name}
                        onChange={(event) => {
                          const name = event.target.value
                          setProductForm((current) => ({
                            ...current,
                            name,
                            slug: editingProductId
                              ? current.slug
                              : makeSlug(name),
                          }))
                        }}
                        placeholder="e.g. Daily Moisturising Cream"
                        required
                      />
                    </div>

                    <div className="zq-form-field">
                      <label htmlFor="product-sku">SKU *</label>
                      <input
                        id="product-sku"
                        value={productForm.sku}
                        onChange={(event) => updateProductField('sku', event.target.value)}
                        placeholder="e.g. ZQ-SKIN-001"
                        required
                      />
                    </div>

                    <div className="zq-form-field">
                      <label htmlFor="product-slug">URL slug *</label>
                      <input
                        id="product-slug"
                        value={productForm.slug}
                        onChange={(event) => updateProductField('slug', makeSlug(event.target.value))}
                        placeholder="daily-moisturising-cream"
                        required
                      />
                    </div>

                    <div className="zq-form-field">
                      <label htmlFor="product-category">Category *</label>
                      <select
                        id="product-category"
                        value={productForm.category_id}
                        onChange={(event) => updateProductField('category_id', event.target.value)}
                        required
                      >
                        <option value="">Select a category</option>
                        {categories.filter((category) => category.is_active).map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="zq-form-field">
                      <label htmlFor="product-brand">Brand</label>
                      <select
                        id="product-brand"
                        value={productForm.brand_id}
                        onChange={(event) => updateProductField('brand_id', event.target.value)}
                      >
                        <option value="">No brand</option>
                        {brands.filter((brand) => brand.is_active).map((brand) => (
                          <option key={brand.id} value={brand.id}>
                            {brand.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {role === 'admin' && (
                      <>
                        <div className="zq-form-field">
                          <label htmlFor="product-price">Selling price (ZAR) *</label>
                          <input
                            id="product-price"
                            type="number"
                            min="0"
                            step="0.01"
                            value={productForm.price}
                            onChange={(event) => updateProductField('price', event.target.value)}
                            required
                          />
                        </div>

                        <div className="zq-form-field">
                          <label htmlFor="product-compare-price">Compare-at price (ZAR)</label>
                          <input
                            id="product-compare-price"
                            type="number"
                            min="0"
                            step="0.01"
                            value={productForm.compare_at_price}
                            onChange={(event) => updateProductField('compare_at_price', event.target.value)}
                            placeholder="Optional"
                          />
                        </div>
                      </>
                    )}
                  </div>

                  {canManageProductImages && (
                    <div className="zq-image-upload-section">
                      <div className="zq-form-field">
                        <label htmlFor="product-image-file">Product image</label>
                        <input
                          id="product-image-file"
                          className="zq-image-file-input"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleImageSelection}
                          disabled={savingProduct}
                        />
                        <small className="zq-field-help">
                          JPEG, PNG or WebP. Maximum file size: 5 MB.
                        </small>
                      </div>

                      {imagePreview ? (
                        <div className="zq-image-preview">
                          <img src={imagePreview} alt="Product preview" />
                          <div className="zq-image-preview-copy">
                            <strong>
                              {selectedImage ? 'New image selected' : 'Current product image'}
                            </strong>
                            <span>
                              {selectedImage
                                ? `${selectedImage.name} · ${(selectedImage.size / (1024 * 1024)).toFixed(2)} MB`
                                : 'This image is currently saved for the product.'}
                            </span>
                            {selectedImage && (
                              <button
                                type="button"
                                className="zq-table-action"
                                onClick={removeSelectedImage}
                                disabled={savingProduct}
                              >
                                Remove selected image
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="zq-image-empty">
                          <span className="zq-image-empty-mark">＋</span>
                          <strong>No product image selected</strong>
                          <span>Choose an image to see its preview here.</span>
                        </div>
                      )}

                      <div className="zq-form-field zq-image-url-field">
                        <label htmlFor="product-image">Or use an image URL</label>
                        <input
                          id="product-image"
                          type="url"
                          value={productForm.image_url}
                          onChange={(event) => {
                            updateProductField('image_url', event.target.value)
                            if (!selectedImage) {
                              setImagePreview(event.target.value)
                            }
                          }}
                          placeholder="https://example.com/image.jpg"
                          disabled={Boolean(selectedImage)}
                        />
                        <small className="zq-field-help">
                          Select a file above to upload it directly, or provide an existing image URL.
                        </small>
                      </div>
                    </div>
                  )}

                  <div className="zq-form-field zq-description-field">
                    <label htmlFor="product-description">Description</label>
                    <textarea
                      id="product-description"
                      rows="4"
                      value={productForm.description}
                      onChange={(event) => updateProductField('description', event.target.value)}
                      placeholder="Describe the product..."
                    />
                  </div>

                  <div className="zq-product-options">
                    {role === 'admin' && (
                      <label className="zq-checkbox-label">
                        <input
                          type="checkbox"
                          checked={productForm.is_active}
                          onChange={(event) => updateProductField('is_active', event.target.checked)}
                        />
                        <span>Active — visible in the public store</span>
                      </label>
                    )}

                    <label className="zq-checkbox-label">
                      <input
                        type="checkbox"
                        checked={productForm.is_featured}
                        onChange={(event) => updateProductField('is_featured', event.target.checked)}
                      />
                      <span>Featured product</span>
                    </label>

                    <label className="zq-checkbox-label">
                      <input
                        type="checkbox"
                        checked={productForm.track_inventory}
                        onChange={(event) => updateProductField('track_inventory', event.target.checked)}
                      />
                      <span>Track inventory</span>
                    </label>
                  </div>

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
                      disabled={savingProduct || uploadingImage}
                    >
                      {uploadingImage
                        ? 'Uploading image...'
                        : savingProduct
                          ? 'Saving product...'
                          : editingProductId
                            ? 'Save changes'
                            : 'Create product'}
                    </button>
                  </div>
                </form>
              </section>
            )}

            <section className="zq-panel">
              <div className="zq-panel-heading zq-inventory-heading">
                <div>
                  <span className="zq-eyebrow">PRODUCT CATALOGUE</span>
                  <h2>All products</h2>
                  <p>
                    {canManageProducts
                      ? 'Manage product details and catalogue information.'
                      : 'View active products in the catalogue.'}
                  </p>
                </div>

                {canManageProducts && (
                  <button
                    className="zq-primary-button"
                    onClick={startNewProduct}
                    disabled={showProductForm}
                  >
                    + Add product
                  </button>
                )}
              </div>

              <div className="zq-product-filters">
                <input
                  className="zq-search-input"
                  value={productSearch}
                  onChange={(event) => setProductSearch(event.target.value)}
                  placeholder="Search name or SKU..."
                  aria-label="Search products"
                />

                {canManageCatalog && (
                  <>
                    <select
                      value={productStatus}
                      onChange={(event) => setProductStatus(event.target.value)}
                      aria-label="Filter products by status"
                    >
                      <option value="all">All statuses</option>
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>

                    <select
                      value={productCategory}
                      onChange={(event) => setProductCategory(event.target.value)}
                      aria-label="Filter products by category"
                    >
                      <option value="all">All categories</option>
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>

              {productLoading ? (
                <div className="zq-loading-panel">
                  <div className="zq-loader" />
                  <p>Loading products...</p>
                </div>
              ) : (
                <div className="zq-table-wrap">
                  <table className="zq-table zq-products-table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>SKU</th>
                        <th>Category</th>
                        <th>Price</th>
                        <th>Status</th>
                        {canManageProducts && <th>Actions</th>}
                      </tr>
                    </thead>

                    <tbody>
                      {filteredProducts.map((product) => {
                        const category = categories.find(
                          (entry) => entry.id === product.category_id,
                        )

                        return (
                          <tr key={product.id}>
                            <td>
                              <div className="zq-product-table-name">
                                {product.image_url ? (
                                  <img
                                    src={product.image_url}
                                    alt=""
                                    loading="lazy"
                                  />
                                ) : (
                                  <div className="zq-product-placeholder">ZQ</div>
                                )}

                                <div>
                                  <strong>{product.name}</strong>
                                  <span>
                                    {product.is_featured ? 'Featured' : 'Standard product'}
                                  </span>
                                </div>
                              </div>
                            </td>

                            <td>{product.sku}</td>
                            <td>{category?.name || 'Uncategorised'}</td>

                            <td>
                              <strong>
                                {formatPrice(product.price, product.currency_code)}
                              </strong>
                              {product.compare_at_price != null && (
                                <span className="zq-compare-price">
                                  {formatPrice(product.compare_at_price, product.currency_code)}
                                </span>
                              )}
                            </td>

                            <td>
                              <span className={`zq-status ${product.is_active ? 'healthy' : 'low'}`}>
                                {product.is_active ? 'Active' : 'Inactive'}
                              </span>
                            </td>

                            {canManageProducts && (
                              <td>
                                <div className="zq-product-actions">
                                  <button
                                    className="zq-table-action"
                                    onClick={() => startEditProduct(product)}
                                    disabled={showProductForm}
                                  >
                                    Edit
                                  </button>

                                  {canManageProductStatus && (
                                    <button
                                      className="zq-table-action"
                                      onClick={() => toggleProductStatus(product)}
                                      disabled={showProductForm}
                                    >
                                      {product.is_active ? 'Archive' : 'Activate'}
                                    </button>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>

                  {filteredProducts.length === 0 && (
                    <div className="zq-empty-state">
                      <strong>
                        {products.length === 0
                          ? 'No products have been added yet'
                          : 'No matching products'}
                      </strong>
                      <p>
                        {products.length === 0
                          ? 'Products will appear here when they are added to the catalogue.'
                          : 'Try changing your search or filters.'}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </section>
          </section>
        ) : loading && stock.length === 0 ? (
          <div className="zq-loading-panel">
            <div className="zq-loader" />
            <p>Loading your business information...</p>
          </div>
        ) : (
          <>
            {activeView === 'overview' && (
              <>
                <section className="zq-welcome-panel">
                  <div>
                    <span className="zq-eyebrow">YOUR BUSINESS AT A GLANCE</span>
                    <h2>Good to have you back.</h2>
                    <p>
                      Here is an overview of your current stock across both
                      sales channels.
                    </p>
                  </div>
                  <div className="zq-welcome-decoration">ZQ</div>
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
                    <small>Units available for sale</small>
                  </article>

                  <article className="zq-stat-card">
                    <span>Reserved stock</span>
                    <strong>{formatNumber(totalReserved)}</strong>
                    <small>Units held for orders</small>
                  </article>

                  <article className="zq-stat-card zq-stat-warning">
                    <span>Low-stock records</span>
                    <strong>{formatNumber(lowStockItems.length)}</strong>
                    <small>Above zero, at or below reorder level</small>
                  </article>

                  <article className="zq-stat-card zq-stat-warning">
                    <span>Out-of-stock records</span>
                    <strong>{formatNumber(outOfStockItems.length)}</strong>
                    <small>No available units</small>
                  </article>
                </section>

                <section className="zq-content-grid">
                  <article className="zq-panel">
                    <div className="zq-panel-heading">
                      <div>
                        <span className="zq-eyebrow">STOCK OVERVIEW</span>
                        <h2>Inventory locations</h2>
                      </div>
                      <button
                        className="zq-text-button"
                        onClick={() => openView('inventory')}
                      >
                        View inventory
                      </button>
                    </div>

                    {locations.length === 0 ? (
                      <div className="zq-empty-state">
                        <strong>No active locations found</strong>
                        <p>Your inventory locations will appear here.</p>
                      </div>
                    ) : (
                      <div className="zq-location-list">
                        {locations.map((location) => {
                          const locationStock = stock.filter(
                            (item) => Number(item.location_id) === Number(location.id),
                          )

                          const available = locationStock.reduce(
                            (sum, item) => sum + Number(item.available_quantity || 0),
                            0,
                          )

                          const onHand = locationStock.reduce(
                            (sum, item) => sum + Number(item.quantity_on_hand || 0),
                            0,
                          )

                          return (
                            <div className="zq-location-row" key={location.id}>
                              <div className="zq-location-symbol">▦</div>

                              <div className="zq-location-copy">
                                <strong>{location.name}</strong>
                                <span>
                                  {location.channel === 'online_store'
                                    ? 'Online store'
                                    : 'Physical store'}
                                  {' · '}
                                  {location.code}
                                </span>
                              </div>

                              <div className="zq-location-numbers">
                                <strong>{formatNumber(available)}</strong>
                                <span>of {formatNumber(onHand)} available</span>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </article>

                  <article className="zq-panel">
                    <div className="zq-panel-heading">
                      <div>
                        <span className="zq-eyebrow">NEEDS ATTENTION</span>
                        <h2>Stock needing attention</h2>
                      </div>
                      <span className="zq-count-pill">
                        {attentionItems.length}
                      </span>
                    </div>

                    {attentionItems.length === 0 ? (
                      <div className="zq-empty-state">
                        <strong>Everything looks good</strong>
                        <p>
                          No stock records are currently out of stock or at their reorder level.
                        </p>
                      </div>
                    ) : (
                      <div className="zq-low-stock-list">
                        {attentionItems.slice(0, 8).map((item) => {
                          const location = locations.find(
                            (entry) => Number(entry.id) === Number(item.location_id),
                          )

                          const product = getProductById(products, item.product_id)
                          const stockStatus = getStockStatus(item)
                          const isOutOfStock = stockStatus === 'out_of_stock'

                          return (
                            <div className="zq-low-stock-row" key={item.id}>
                              <div>
                                <strong>
                                  {getProductDisplayName(products, item.product_id)}
                                </strong>

                                <span>
                                  {product?.sku ? `${product.sku} · ` : ''}
                                  {location?.name || `Location #${item.location_id}`}
                                </span>

                                <span className={`zq-status ${isOutOfStock ? 'low' : 'warning'}`}>
                                  {isOutOfStock ? 'Out of stock' : 'Low stock'}
                                </span>
                              </div>

                              <div className="zq-low-stock-value">
                                <strong>
                                  {formatNumber(item.available_quantity)} left
                                </strong>
                                <span>
                                  Reorder at {formatNumber(item.reorder_level)}
                                </span>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}

                    {attentionItems.length > 8 && (
                      <p className="zq-field-help">
                        Showing 8 of {formatNumber(attentionItems.length)} records needing attention. View inventory for the full list.
                      </p>
                    )}

                    {attentionItems.length > 0 && (
                      <button
                        className="zq-text-button"
                        onClick={() => openView('inventory')}
                      >
                        View inventory
                      </button>
                    )}
                  </article>
                </section>

                {canViewMovements && (
                  <section className="zq-panel zq-recent-panel">
                    <div className="zq-panel-heading">
                      <div>
                        <span className="zq-eyebrow">LATEST UPDATES</span>
                        <h2>Recent stock activity</h2>
                      </div>

                      <button
                        className="zq-text-button"
                        onClick={() => openView('activity')}
                      >
                        View all activity
                      </button>
                    </div>

                    <MovementTable
                      movements={movements.slice(0, 5)}
                      locations={locations}
                      products={products}
                    />
                  </section>
                )}
              </>
            )}

            {activeView === 'inventory' && (
              <InventoryManagement
                token={token}
                locations={locations}
                stock={stock}
                readOnly={!canManageInventory}
                onDataChanged={() => loadDashboard(token)}
              />
            )}

            {activeView === 'activity' && canViewMovements && (
              <section className="zq-panel">
                <div className="zq-panel-heading">
                  <div>
                    <span className="zq-eyebrow">INVENTORY HISTORY</span>
                    <h2>Stock movement history</h2>
                    <p>Recent recorded changes to your inventory.</p>
                  </div>
                </div>

                <MovementTable
                  movements={movements}
                  locations={locations}
                  products={products}
                />

                {movements.length === 0 && (
                  <div className="zq-empty-state">
                    <strong>No stock activity yet</strong>
                    <p>
                      Inventory movements will appear here when stock is recorded or changed.
                    </p>
                  </div>
                )}
              </section>
            )}
          </>
        )}

        <footer className="zq-admin-footer">
          <span>ZQ Health & Beauty</span>
          <span>Advanced behind the scenes. Simple on the surface.</span>
        </footer>
      </section>
    </main>
  )
}

function MovementTable({ movements, locations, products }) {
  if (!movements.length) {
    return (
      <div className="zq-empty-state">
        <strong>No recent activity</strong>
        <p>New stock movements will appear here.</p>
      </div>
    )
  }

  return (
    <div className="zq-table-wrap">
      <table className="zq-table">
        <thead>
          <tr>
            <th>Activity</th>
            <th>Product</th>
            <th>Location</th>
            <th>Quantity change</th>
            <th>Date</th>
          </tr>
        </thead>

        <tbody>
          {movements.map((movement) => {
            const location = locations.find(
              (entry) => Number(entry.id) === Number(movement.location_id),
            )

            const product = getProductById(products, movement.product_id)

            return (
              <tr key={movement.id}>
                <td>
                  <strong>
                    {String(movement.movement_type || 'Update').replaceAll('_', ' ')}
                  </strong>
                </td>

                <td>
                  <div>
                    <strong>
                      {getProductDisplayName(products, movement.product_id)}
                    </strong>

                    {product?.sku && (
                      <span className="zq-field-help">
                        {product.sku}
                      </span>
                    )}
                  </div>
                </td>

                <td>{location?.name || `Location #${movement.location_id}`}</td>

                <td>
                  <span className={
                    Number(movement.quantity_change) < 0
                      ? 'zq-change-negative'
                      : 'zq-change-positive'
                  }>
                    {Number(movement.quantity_change) > 0 ? '+' : ''}
                    {formatNumber(movement.quantity_change)}
                  </span>
                </td>

                <td>{formatDate(movement.created_at)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export default AdminApp
