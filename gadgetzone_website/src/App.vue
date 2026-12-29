<script setup lang="ts">
import { defineAsyncComponent, onMounted, onUnmounted, ref, computed, watch } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import AppNavbar from '@/components/layout/AppNavbar.vue'
import AppFooter from '@/components/layout/AppFooter.vue'
import BottomNav from '@/components/layout/BottomNav.vue'
import AnnouncementBar from '@/components/layout/AnnouncementBar.vue'
import GlobalToastContainer from '@/components/ui/GlobalToastContainer.vue'
const AIAssistant = defineAsyncComponent(() => import('@/components/ui/AIAssistant.vue'))
const MobileSearchOverlay = defineAsyncComponent(() => import('@/components/layout/MobileSearchOverlay.vue'))
const SellerBottomNav = defineAsyncComponent(() => import('@/components/layout/SellerBottomNav.vue'))
const GlobalModal = defineAsyncComponent(() => import('@/components/ui/GlobalModal.vue'))
const CookieConsent = defineAsyncComponent(() => import('@/components/ui/CookieConsent.vue'))
import { useAuthStore } from '@/stores/auth'
import { usePersonalizationStore } from '@/stores/personalization'
import { useHistoryStore } from '@/stores/history'
import { useDevice } from '@/composables/useDevice'
import { useUiStore } from '@/stores/ui'
import { useSSEStore } from '@/stores/sse'
import { useLoyaltyStore } from '@/stores/loyalty'
import { useNotificationsStore } from '@/stores/notifications'
import { useThemeStore } from '@/stores/theme'
import { useSettingsStore } from '@/stores/settings'

const authStore = useAuthStore()
const personalizationStore = usePersonalizationStore()
const historyStore = useHistoryStore()
const route = useRoute()
const uiStore = useUiStore()
const sseStore = useSSEStore()
const loyaltyStore = useLoyaltyStore()
const settingsStore = useSettingsStore()
const notificationsStore = useNotificationsStore()
const themeStore = useThemeStore()
const isScrolled = ref(false)

// Device detection
const { isMobile, isTablet, isDesktop } = useDevice()

// Check if current route is an auth page
const isAuthPage = computed(() => {
  return route.path === '/login' || route.path === '/register' || route.path === '/forgot-password' || route.path === '/reset-password' || route.path === '/auth/callback'
})

// Check if current route is a seller page
const isSellerPage = computed(() => {
  return route.path.startsWith('/seller')
})

// Gérer le mode sombre pour la partie vendeur
watch(
  [() => route.path, () => themeStore.isDark],
  ([newPath, isDark]) => {
    if (newPath.startsWith('/seller')) {
      document.documentElement.classList.remove('dark')
    } else {
      if (isDark) {
        document.documentElement.classList.add('dark')
      } else {
        document.documentElement.classList.remove('dark')
      }
    }
  },
  { immediate: true }
)

// Check if current route is the checkout page
const isCheckoutPage = computed(() => {
  return route.path === '/checkout'
})

// Check if current route is the payment success page
const isPaymentSuccessPage = computed(() => {
  return route.name === 'payment-success'
})

// Check if current route is the order detail page
const isOrderDetailPage = computed(() => {
  return route.name === 'order-detail'
})

// Check if current route is the maintenance page
const isMaintenancePage = computed(() => {
  return route.name === 'maintenance'
})

// Check if footer should be shown (only on home page)
const shouldShowFooter = computed(() => {
  return route.name === 'home' || route.path === '/'
})


// Gérer le scroll pour le navbar
const handleScroll = () => {
  isScrolled.value = window.scrollY > 20
}

// PWA Install Prompt State
const deferredPrompt = ref<any>(null)
const showInstallPrompt = ref(false)

const installApp = async () => {
    if (!deferredPrompt.value) return;
    deferredPrompt.value.prompt();
    const { outcome } = await deferredPrompt.value.userChoice;
    console.log(`User response to the install prompt: ${outcome}`);
    if (outcome === 'accepted') {
        showInstallPrompt.value = false;
    }
    deferredPrompt.value = null;
}

import { statsService } from '@/services/api'

let refreshTimer: ReturnType<typeof setInterval> | null = null
let inactivityInterval: ReturnType<typeof setInterval> | null = null
let throttleTimer: number | undefined
const inactivityEvents = ['mousedown', 'keydown', 'touchstart', 'scroll']

const resetActivity = () => {
  localStorage.setItem('lastActivity', Date.now().toString())
}

const throttledReset = () => {
  if (!throttleTimer) {
    resetActivity()
    throttleTimer = window.setTimeout(() => { throttleTimer = undefined }, 1000)
  }
}

const handleBeforeInstallPrompt = (e: Event) => {
  e.preventDefault()
  deferredPrompt.value = e
  showInstallPrompt.value = true
}

// Initialize auth on app load
onMounted(() => {
  authStore.initAuth()
  historyStore.init()
  personalizationStore.loadAds()
  window.addEventListener('scroll', handleScroll)
  handleScroll()

  statsService.track({
    path: route.path,
    referrer: document.referrer || 'Direct'
  })

  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)

  setupInactivityTracking()

  const REFRESH_INTERVAL = 5 * 60 * 1000
  refreshTimer = setInterval(async () => {
    if (authStore.isAuthenticated && document.visibilityState === 'visible') {
      try {
        const { authService } = await import('@/services/auth')
        const newToken = await authService.refreshToken()
        if (newToken) {
          authStore.token = newToken
        }
      } catch {
        // Fallback silencieux si refresh indisponible
      }
      authStore.fetchUserProfile().catch(() => {})
    }
  }, REFRESH_INTERVAL)
})

onUnmounted(() => {
  window.removeEventListener('scroll', handleScroll)
  window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
  inactivityEvents.forEach((event) => {
    window.removeEventListener(event, throttledReset)
  })
  if (refreshTimer) clearInterval(refreshTimer)
  if (inactivityInterval) clearInterval(inactivityInterval)
  if (throttleTimer) clearTimeout(throttleTimer)
  sseUnsubs.forEach(fn => fn())
  sseUnsubs = []
  sseStore.disconnect()
})

let sseUnsubs: Array<() => void> = []

// Connecter SSE quand l'utilisateur se connecte (sans accumuler les listeners)
watch(() => authStore.isAuthenticated, (isAuth) => {
  sseUnsubs.forEach(fn => fn())
  sseUnsubs = []
  if (isAuth) {
    sseStore.connect()
    notificationsStore.setupPushNotifications()
    sseUnsubs.push(
      sseStore.onEvent('points_earned', (data) => {
        loyaltyStore.addPendingPoints(data.points)
        uiStore.showToast(`🌟 +${data.points} points fidélité gagnés !`, 'success')
      }),
      sseStore.onEvent('new_order', () => {
        uiStore.showToast('📦 Nouvelle commande reçue !', 'success')
      })
    )
  } else {
    sseStore.disconnect()
  }
}, { immediate: true })

const setupInactivityTracking = () => {
  const INACTIVITY_LIMIT = 6 * 60 * 60 * 1000 // 6 hours

  const checkInactivity = () => {
    const lastActivity = parseInt(localStorage.getItem('lastActivity') || '0', 10)
    if (lastActivity && Date.now() - lastActivity > INACTIVITY_LIMIT) {
      if (authStore.isAuthenticated) {
        authStore.logout()
      }
    }
  }

  inactivityEvents.forEach((event) => {
    window.addEventListener(event, throttledReset, { passive: true })
  })

  checkInactivity()
  inactivityInterval = setInterval(checkInactivity, 60000)
}
</script>

<template>
  <div class="min-h-screen flex flex-col bg-gray-50 dark:bg-gray-950 dark:text-gray-100 transition-colors duration-300 overflow-x-clip">
    <!-- PWA Install Banner -->
    <div v-if="showInstallPrompt && route.name === 'home' && !isMaintenancePage" class="bg-blue-600 text-white px-4 py-3 flex items-center justify-between shadow-md relative z-50">
      <div class="flex items-center gap-3">
        <div class="w-10 h-10 bg-white rounded-xl shadow-sm border border-blue-500 overflow-hidden flex items-center justify-center">
          <img src="/pwa-192x192.png" alt="Panyem" class="w-full h-full object-cover" />
        </div>
        <div>
          <h4 class="font-bold text-sm leading-tight">Panyem E-commerce</h4>
          <p class="text-xs text-blue-100">Rapide, léger et sécurisé</p>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <button @click="installApp" class="bg-white text-blue-600 px-4 py-1.5 rounded-full text-xs font-bold shadow-sm hover:scale-105 transition-transform uppercase tracking-wider">
          Installer
        </button>
        <button @click="showInstallPrompt = false" class="text-white hover:text-blue-200">
          <i class="las la-times ml-2 text-xl"></i>
        </button>
      </div>
    </div>

    <!-- Show announcement bar on desktop here (on mobile/tablet it is rendered inside the fixed mobile header) -->
    <AnnouncementBar v-if="isDesktop && route.name === 'home' && !isAuthPage && !isSellerPage && !isCheckoutPage && !isPaymentSuccessPage && !isMaintenancePage" key="announcement-bar" />
    <AppNavbar v-if="!isAuthPage && !isSellerPage && !isCheckoutPage && !isPaymentSuccessPage && !isMaintenancePage" key="app-navbar" :transparent="!isScrolled" />

    <main class="min-h-[85vh] flex-1">
      <RouterView v-slot="{ Component }">
        <KeepAlive :include="['HomeView', 'ProductsView', 'StoreView', 'PromotionsView']" :max="6">
          <component :is="Component" />
        </KeepAlive>
      </RouterView>
    </main>

    <!-- Show footer conditionally -->
    <AppFooter v-if="shouldShowFooter" />
    
    <!-- Bottom Navigation (hidden on auth, seller and checkout pages) -->
    <BottomNav v-if="!isAuthPage && !isSellerPage && !isCheckoutPage && !isOrderDetailPage && !route.meta.hideBottomNav" />
    <SellerBottomNav v-if="isSellerPage && !route.meta.hideBottomNav && uiStore.isSellerNavVisible" />

    <!-- Global UI Components -->
    <GlobalToastContainer />
    <GlobalModal />
    
    <!-- AI Assistant -->
    <AIAssistant />

    <!-- Cookie Consent -->
    <CookieConsent />

    <!-- Mobile Search Overlay (global, plein écran) -->
    <MobileSearchOverlay />
  </div>
</template>

<style>
/* Mobile padding for bottom nav */
  /* Removed global padding-bottom to fix gray strip */

/* Custom animations */
@keyframes pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.5;
  }
}

.animate-pulse {
  animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
}

/* Custom scrollbar */
::-webkit-scrollbar {
  width: 8px;
}

::-webkit-scrollbar-track {
  background: #f1f1f1;
}

::-webkit-scrollbar-thumb {
  background: #888;
  border-radius: 4px;
}

::-webkit-scrollbar-thumb:hover {
  background: #555;
}

/* Focus styles */
.focus-ring:focus {
  outline: 2px solid #3b82f6;
  outline-offset: 2px;
}

/* Loading states */
.skeleton {
  background: linear-gradient(90deg, #f0f0f0 25%, #e0e0e0 50%, #f0f0f0 75%);
  background-size: 200% 100%;
  animation: loading 1.5s infinite;
}

@keyframes loading {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}
</style>
