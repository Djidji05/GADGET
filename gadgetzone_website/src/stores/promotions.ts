import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { promotionsService, type Banner, type Promotion } from '@/services/promotions'
import { normalizeImageUrl } from '@/utils/urlHelper'

const normalizeBannerItem = (b: any) => ({
  ...b,
  image: normalizeImageUrl(b.image || b.image_url)
})

export const usePromotionsStore = defineStore('promotions', () => {
  // State — démarre vide (aucune bannière ou promo mock avant la réponse API)
  const activeBanners = ref<Banner[]>([])
  const activePromotions = ref<Promotion[]>([])
  const hasLoadedBanners = ref(false)
  const hasLoadedPromotions = ref(false)
  const activeRequests = ref(0)
  const isLoading = computed(() => activeRequests.value > 0)

  const startLoading = () => { activeRequests.value++ }
  const stopLoading = () => { activeRequests.value = Math.max(0, activeRequests.value - 1) }
  const error = ref<string | null>(null)

  // Getters
  const hasActiveBanners = computed(() => activeBanners.value.length > 0)
  const hasActivePromotions = computed(() => activePromotions.value.length > 0)

  // Actions
  const loadActiveBanners = async () => {
    try {
      startLoading()
      error.value = null

      const banners = await promotionsService.getActiveBanners()
      if (Array.isArray(banners)) {
        activeBanners.value = banners.map(normalizeBannerItem)
      } else {
        activeBanners.value = []
      }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { message?: string } } }
      error.value = errorResponse.response?.data?.message || 'Impossible de charger les bannières'
      activeBanners.value = []
    } finally {
      hasLoadedBanners.value = true
      stopLoading()
    }
  }

  const loadActivePromotions = async () => {
    try {
      startLoading()
      error.value = null

      const promotions = await promotionsService.getActivePromotions()
      if (Array.isArray(promotions)) {
        activePromotions.value = promotions
      } else {
        activePromotions.value = []
      }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { message?: string } } }
      error.value = errorResponse.response?.data?.message || 'Impossible de charger les promotions'
      activePromotions.value = []
    } finally {
      hasLoadedPromotions.value = true
      stopLoading()
    }
  }

  const validatePromoCode = async (code: string, cartTotal: number) => {
    try {
      startLoading()
      error.value = null
      return await promotionsService.validatePromoCode(code, cartTotal)
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { message?: string; error?: string } } }
      const msg = errorResponse.response?.data?.message || errorResponse.response?.data?.error || 'Code promo invalide ou expiré'
      error.value = msg
      return { valid: false, discount: 0, message: msg }
    } finally {
      stopLoading()
    }
  }

  const getProductPromotion = (productId: number) => {
    if (!Array.isArray(activePromotions.value)) {
      return null
    }

    return (
      activePromotions.value.find(
        (promo) =>
          promo.isActive &&
          (!promo.applicableProducts || promo.applicableProducts.includes(productId)),
      ) || null
    )
  }

  const clearError = () => {
    error.value = null
  }

  const loadAllPromotionsData = async () => {
    await Promise.all([loadActiveBanners(), loadActivePromotions()])
  }

  return {
    activeBanners,
    activePromotions,
    hasLoadedBanners,
    hasLoadedPromotions,
    isLoading,
    error,
    hasActiveBanners,
    hasActivePromotions,
    loadActiveBanners,
    loadActivePromotions,
    validatePromoCode,
    getProductPromotion,
    clearError,
    loadAllPromotionsData,
  }
})
