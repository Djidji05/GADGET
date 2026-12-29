import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { productsService, type Product, type Category } from '@/services/products'
import { isValidApiResponse } from '@/services/fallback'

export const useProductsStore = defineStore('products', () => {
  // State
  const products = ref<Product[]>([])
  const categories = ref<Category[]>([])
  const brands = ref<any[]>([])
  const featuredProducts = ref<Product[]>([])
  const newProducts = ref<Product[]>([])
  const bestSellers = ref<Product[]>([])
  const activeVendors = ref<any[]>([])
  const activeRequests = ref(0)
  const isLoading = computed(() => activeRequests.value > 0)
  const isLoadingMore = ref(false)
  const error = ref<string | null>(null)
  const usingFallback = ref(false)
  
  const startLoading = () => { activeRequests.value++ }
  const stopLoading = () => { activeRequests.value = Math.max(0, activeRequests.value - 1) }

  // Pagination
  const currentPage = ref(1)
  const itemsPerPage = ref(20)
  const totalItems = ref(0)

  // Filters
  const searchQuery = ref('')
  const selectedCategory = ref<number | null>(null)
  const selectedBrand = ref<number | null>(null)
  const selectedVendor = ref<number | string | null>(null)
  const productIds = ref<number[] | null>(null)
  const minPrice = ref<number | null>(null)
  const maxPrice = ref<number | null>(null)
  const isPromotions = ref(false)
  const sortBy = ref('relevance')
  const sortOrder = ref<'asc' | 'desc'>('asc')
  const userLat = ref<number | null>(null)
  const userLng = ref<number | null>(null)

  // Getters
  const hasProducts = computed(() => products.value.length > 0)
  const hasCategories = computed(() => categories.value.length > 0)
  const hasFeaturedProducts = computed(() => featuredProducts.value.length > 0)
  const totalPages = computed(() => Math.ceil(totalItems.value / itemsPerPage.value))
  const isUsingFallback = computed(() => usingFallback.value)

  const filteredProducts = computed(() => {
    return products.value
  })

  // Actions
  const loadProducts = async (page = 1, append = false, filters?: { search?: string; category?: number; brand?: number; minPrice?: number; maxPrice?: number }) => {
    try {
      console.log('📦 Loading products... page:', page, 'append:', append)
      if (append) {
        isLoadingMore.value = true
      } else {
        startLoading()
      }
      error.value = null
      usingFallback.value = false

      const resolvedSortBy =
        sortBy.value === 'price'
          ? (sortOrder.value === 'desc' ? 'price_desc' : 'price_asc')
          : (sortBy.value || 'relevance')

      const response = await productsService.getProducts({
        category: filters?.category?.toString() || selectedCategory.value?.toString(),
        brand: filters?.brand?.toString() || selectedBrand.value?.toString(),
        minPrice: filters?.minPrice || minPrice.value || undefined,
        maxPrice: filters?.maxPrice || maxPrice.value || undefined,
        search: filters?.search || searchQuery.value,
        promotions: isPromotions.value,
        vendor: selectedVendor.value || undefined,
        sortBy: resolvedSortBy,
        page,
        limit: itemsPerPage.value,
        lat: userLat.value || undefined,
        lng: userLng.value || undefined,
      })

      // Vérifier si la réponse est valide
      if (isValidApiResponse(response) && response.products && Array.isArray(response.products)) {
        if (append) {
          const existingIds = new Set(products.value.map(p => p.id))
          const newUnique = response.products.filter((p: Product) => !existingIds.has(p.id))
          products.value = [...products.value, ...newUnique]
        } else {
          products.value = response.products
        }

        totalItems.value = response.pagination?.total ?? response.products.length
        currentPage.value = page
      } else {
        throw new Error('Invalid API response')
      }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { message?: string } } }
      error.value =
        errorResponse.response?.data?.message ||
        'Impossible de charger les produits pour le moment.'

      if (!append) {
        products.value = []
        totalItems.value = 0
      }
    } finally {
      if (append) {
        isLoadingMore.value = false
      } else {
        stopLoading()
      }
    }
  }

  const loadProduct = async (id: number | string) => {
    try {
      startLoading()
      error.value = null

      const product = await productsService.getProduct(id)

      if (isValidApiResponse(product) && product.id) {
        return product
      } else {
        throw new Error('Product not found')
      }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { message?: string } } }
      error.value = errorResponse.response?.data?.message || 'Produit non trouvé'
      throw err
    } finally {
      stopLoading()
    }
  }

  const loadCategories = async () => {
    try {
      startLoading()
      error.value = null
      usingFallback.value = false

      const categoriesResponse = await productsService.getCategories()

      if (isValidApiResponse(categoriesResponse) && Array.isArray(categoriesResponse)) {
        categories.value = categoriesResponse
      } else {
        throw new Error('Invalid API response')
      }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { message?: string } } }
      error.value =
        errorResponse.response?.data?.message ||
        'Impossible de charger les catégories'
      categories.value = []
    } finally {
      stopLoading()
    }
  }

  const loadBrands = async () => {
    try {
      console.log('🏷️ Loading brands...')
      startLoading()
      error.value = null
      usingFallback.value = false

      const response = await productsService.getBrands()
      console.log('🏷️ Brands response:', response)

      if (isValidApiResponse(response) && Array.isArray(response)) {
        brands.value = response
        console.log('✅ Brands loaded from API:', response.length)
      } else {
        throw new Error('Invalid API response')
      }
    } catch (err: unknown) {
      console.warn('⚠️ Brands API failed, using fallback')
      // Fallback logic if needed
      brands.value = []
    } finally {
      stopLoading()
    }
  }

  const loadActiveVendors = async () => {
    try {
      console.log('🏪 Loading active vendors...')
      startLoading()
      error.value = null

      const response = await productsService.getVendors()
      console.log('🏪 Vendors response:', response)

      if (isValidApiResponse(response) && Array.isArray(response)) {
        activeVendors.value = response
        console.log('✅ Vendors loaded from API:', response.length)
      } else {
        throw new Error('Invalid API response')
      }
    } catch (err: unknown) {
      console.warn('⚠️ Vendors API failed')
      activeVendors.value = []
    } finally {
      stopLoading()
    }
  }

  const loadFeaturedProducts = async () => {
    try {
      startLoading()
      error.value = null
      usingFallback.value = false

      const response = await productsService.getFeaturedProducts()

      if (isValidApiResponse(response) && Array.isArray(response)) {
        featuredProducts.value = response
      } else if (isValidApiResponse(response) && response.products && Array.isArray(response.products)) {
        featuredProducts.value = response.products
      } else {
        throw new Error('Invalid API response')
      }
    } catch (err: unknown) {
      console.warn('⚠️ Featured products API failed', err)
      const errorResponse = err as { response?: { data?: { message?: string } } }
      error.value =
        errorResponse.response?.data?.message ||
        'Impossible de charger les produits vedettes'

      featuredProducts.value = []
      usingFallback.value = false
    } finally {
      stopLoading()
    }
  }

  const loadNewProducts = async () => {
    try {
      startLoading()
      error.value = null
      usingFallback.value = false

      const response = await productsService.getNewProducts({ limit: 16 })

      if (isValidApiResponse(response) && Array.isArray(response)) {
        newProducts.value = response
      } else if (isValidApiResponse(response) && response.products && Array.isArray(response.products)) {
        newProducts.value = response.products
      } else {
        throw new Error('Invalid API response')
      }
    } catch (err: unknown) {
      console.warn('⚠️ New products API failed', err)
      newProducts.value = []
    } finally {
      stopLoading()
    }
  }

  const loadBestSellers = async () => {
    try {
      const response = await productsService.getBestSellers({ limit: 12 })

      if (isValidApiResponse(response) && response.products && Array.isArray(response.products)) {
        bestSellers.value = response.products
      } else if (isValidApiResponse(response) && Array.isArray(response)) {
        bestSellers.value = response
      } else {
        bestSellers.value = []
      }
    } catch (err: unknown) {
      console.warn('⚠️ Best sellers API failed', err)
      bestSellers.value = []
    }
  }

  const searchProducts = async (query: string) => {
    try {
      console.log('🔍 Searching products:', query)
      startLoading()
      error.value = null

      const results = await productsService.searchProducts(query, userLat.value || undefined, userLng.value || undefined)
      console.log('🔍 Search results:', results)

      if (isValidApiResponse(results) && Array.isArray(results)) {
        return results
      } else {
        throw new Error('Invalid search response')
      }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { message?: string } } }
      error.value = errorResponse.response?.data?.message || 'Recherche indisponible'
      return []
    } finally {
      stopLoading()
    }
  }

  const loadProductsByCategory = async (categoryId: number) => {
    try {
      startLoading()
      error.value = null

      const products = await productsService.getProductsByCategory(categoryId)

      if (isValidApiResponse(products) && Array.isArray(products)) {
        return products
      } else {
        throw new Error('Invalid category response')
      }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { message?: string } } }
      error.value = errorResponse.response?.data?.message || 'Catégorie indisponible'
      return []
    } finally {
      stopLoading()
    }
  }

  const setFilters = (filters: {
    search?: string
    category?: number
    brand?: number
    minPrice?: number
    maxPrice?: number
    sortBy?: string
    sortOrder?: 'asc' | 'desc'
    promotions?: boolean
  }) => {
    if (filters.search !== undefined) searchQuery.value = filters.search
    if (filters.category !== undefined) selectedCategory.value = filters.category
    if (filters.brand !== undefined) selectedBrand.value = filters.brand
    if (filters.minPrice !== undefined) minPrice.value = filters.minPrice
    if (filters.maxPrice !== undefined) maxPrice.value = filters.maxPrice
    if (filters.sortBy !== undefined) sortBy.value = filters.sortBy
    if (filters.sortOrder !== undefined) sortOrder.value = filters.sortOrder
    if (filters.promotions !== undefined) isPromotions.value = filters.promotions
  }

  const setCoordinates = (lat: number | null, lng: number | null) => {
    userLat.value = lat;
    userLng.value = lng;
  }

  const clearError = () => {
    error.value = null
  }

  const setPage = (page: number) => {
    currentPage.value = page
  }

  const resetFilters = () => {
    searchQuery.value = ''
    selectedCategory.value = null
    selectedBrand.value = null
    selectedVendor.value = null
    minPrice.value = null
    maxPrice.value = null
    isPromotions.value = false
    sortBy.value = 'relevance'
    sortOrder.value = 'asc'
  }

  // Pagination computed
  const hasPrevPage = computed(() => currentPage.value > 1)
  const hasNextPage = computed(() => currentPage.value < totalPages.value)

  return {
    // State
    products,
    categories,
    brands,
    featuredProducts,
    newProducts,
    bestSellers,
    activeVendors,
    isLoading,
    isLoadingMore,
    error,
    usingFallback,
    currentPage,
    itemsPerPage,
    totalItems,
    searchQuery,
    selectedCategory,
    selectedBrand,
    selectedVendor,
    productIds,
    minPrice,
    maxPrice,
    isPromotions,
    sortBy,
    sortOrder,
    userLat,
    userLng,

    // Getters
    hasProducts,
    hasCategories,
    hasFeaturedProducts,
    totalPages,
    filteredProducts,
    isUsingFallback,
    hasPrevPage,
    hasNextPage,

    // Actions
    loadProducts,
    loadProduct,
    loadCategories,
    loadBrands,
    loadFeaturedProducts,
    loadNewProducts,
    loadBestSellers,
    loadActiveVendors,
    searchProducts,
    loadProductsByCategory,
    setFilters,
    setCoordinates,
    clearError,
    setPage,
    resetFilters,
  }
})
