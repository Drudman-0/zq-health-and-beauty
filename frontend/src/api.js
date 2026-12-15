
const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || '/api'
).replace(/\/+$/, '')

async function apiRequest(endpoint) {
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
  })

  if (!response.ok) {
    let message = `API request failed (${response.status})`

    try {
      const errorData = await response.json()
      message = errorData.detail || message
    } catch {
      // Keep the original error message.
    }

    throw new Error(message)
  }

  return response.json()
}

export function getProducts(options = {}) {
  const params = new URLSearchParams()

  if (options.categoryId) {
    params.set('category_id', options.categoryId)
  }

  if (options.search) {
    params.set('search', options.search)
  }

  if (options.featuredOnly) {
    params.set('featured_only', 'true')
  }

  if (options.limit) {
    params.set('limit', String(options.limit))
  }

  const query = params.toString()

  return apiRequest(`/catalog/products${query ? `?${query}` : ''}`)
}

export function getCategories() {
  return apiRequest('/catalog/categories')
}

export function getBrands() {
  return apiRequest('/catalog/brands')
}

export function getProduct(productId) {
  return apiRequest(`/catalog/products/${productId}`)
}

export function getBackendHealth() {
  return apiRequest('/health')
}
