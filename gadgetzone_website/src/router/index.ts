import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'home',
      component: () => import('../views/HomeView.vue'),
      meta: { title: 'Accueil - Panyem' },
    },
    {
      path: '/products',
      name: 'products',
      component: () => import('../views/ProductsView.vue'),
      meta: { title: 'Produits - Panyem' },
    },
    {
      path: '/products/:id',
      name: 'product-detail',
      component: () => import('../views/ProductDetailView.vue'),
      meta: { title: 'Détail Produit - Panyem' },
    },
    {
      path: '/cart',
      name: 'cart',
      component: () => import('../views/CartView.vue'),
      meta: { title: 'Panier - Panyem', hideNavSearch: true },
    },
    {
      path: '/checkout',
      name: 'checkout',
      component: () => import('../views/CheckoutView.vue'),
      meta: {
        title: 'Commande - Panyem',
        requiresAuth: true,
      },
    },
    {
      path: '/login',
      name: 'login',
      component: () => import('../views/auth/LoginView.vue'),
      meta: { title: 'Connexion - Panyem', guestOnly: true },
    },
    {
      path: '/register',
      name: 'register',
      component: () => import('../views/auth/RegisterView.vue'),
      meta: { title: 'Inscription - Panyem', guestOnly: true },
    },
    {
      path: '/forgot-password',
      name: 'forgot-password',
      component: () => import('../views/auth/ForgotPasswordView.vue'),
      meta: { title: 'Mot de passe oublié - Panyem', guestOnly: true },
    },
    {
      path: '/reset-password',
      name: 'reset-password',
      component: () => import('../views/auth/ResetPasswordView.vue'),
      meta: { title: 'Réinitialisation mot de passe - Panyem', guestOnly: true },
    },
    {
      path: '/auth/callback',
      name: 'auth-callback',
      component: () => import('../views/auth/AuthCallback.vue'),
      meta: { title: 'Connexion... - Panyem', guestOnly: true },
    },
    {
      path: '/account',
      name: 'account',
      component: () => import('../views/AccountView.vue'),
      meta: {
        title: 'Mon Compte - Panyem',
        requiresAuth: true,
        hideNavSearch: true,
      },
    },
    {
      path: '/account/history',
      name: 'browsing-history',
      component: () => import('../views/Account/HistoryView.vue'),
      meta: {
        title: 'Historique de navigation - Panyem',
        requiresAuth: true,
      },
    },
    {
      path: '/orders',
      name: 'orders',
      component: () => import('../views/OrdersView.vue'),
      meta: {
        title: 'Mes Commandes - Panyem',
        requiresAuth: true,
      },
    },
    {
      path: '/pay-qr',
      name: 'pay-qr',
      component: () => import('../views/PayQR.vue'),
      meta: {
        title: 'Paiement en Magasin - Panyem',
        requiresAuth: true,
        hideBottomNav: true,
      },
    },
    {
      path: '/orders/:id',
      name: 'order-detail',
      component: () => import('../views/OrderDetailView.vue'),
      meta: {
        title: 'Détail Commande - Panyem',
        requiresAuth: true,
        hideNavSearch: true,
        hideMobileNav: true,
      },
    },
    {
      path: '/wishlist',
      name: 'wishlist',
      component: () => import('../views/WishlistView.vue'),
      meta: {
        title: "Liste d'envies - Panyem",
        requiresAuth: true,
      },
    },
    {
      path: '/delivery/scan',
      name: 'delivery-scan',
      component: () => import('../views/Seller/DeliveryScanView.vue'),
      meta: {
        title: 'Scanner de Livraison - Panyem',
        requiresAuth: false,
        hideNavSearch: true,
        hideBottomNav: true,
        hideMobileNav: true,
      },
    },

    {
      path: '/account/loyalty',
      name: 'loyalty',
      component: () => import('../views/Account/LoyaltyView.vue'),
      meta: {
        title: 'Mes Points Panyem - Panyem',
        requiresAuth: true,
        hideNavSearch: true,
        hideMobileNav: true,
      },
    },
    {
      path: '/notifications',
      name: 'notifications',
      component: () => import('../views/NotificationsView.vue'),
      meta: {
        title: 'Notifications - Panyem',
        requiresAuth: true,
      },
    },
    {
      path: '/addresses',
      name: 'addresses',
      component: () => import('../views/AddressesView.vue'),
      meta: {
        title: 'Mes Adresses - Panyem',
        requiresAuth: true,
        hideNavSearch: true,
        hideBottomNav: true
      },
    },
    {
      path: '/promotions',
      name: 'promotions',
      component: () => import('../views/PromotionsView.vue'),
      meta: { title: 'Promotions - Panyem' },
    },
    {
      path: '/contact',
      name: 'contact',
      component: () => import('../views/ContactView.vue'),
      meta: { title: 'Contact - Panyem', hideBottomNav: true, hideNavSearch: true },
    },
    {
      path: '/report-issue',
      name: 'report-issue',
      component: () => import('../views/ContactView.vue'),
      meta: { title: 'Signaler un problème - Panyem', hideBottomNav: true, hideNavSearch: true },
    },
    {
      path: '/about',
      name: 'about',
      component: () => import('../views/AboutView.vue'),
      meta: { title: 'À Propos - Panyem', hideBottomNav: true, hideNavSearch: true },
    },
    {
      path: '/faq',
      name: 'faq',
      component: () => import('../views/FaqView.vue'),
      meta: { title: 'FAQ - Panyem', hideBottomNav: true, hideNavSearch: true },
    },
    {
      path: '/privacy',
      name: 'privacy',
      component: () => import('../views/PrivacyView.vue'),
      meta: { title: 'Confidentialité - Panyem', hideBottomNav: true, hideNavSearch: true },
    },
    {
      path: '/terms',
      name: 'terms',
      component: () => import('../views/TermsView.vue'),
      meta: { title: 'Conditions - Panyem', hideBottomNav: true, hideNavSearch: true },
    },
    {
      path: '/sitemap',
      name: 'sitemap',
      component: () => import('../views/SitemapView.vue'),
      meta: { title: 'Plan du site - Panyem', hideBottomNav: true, hideNavSearch: true },
    },
    {
      path: '/compare',
      name: 'compare',
      component: () => import('../views/CompareView.vue'),
      meta: { title: 'Comparer les produits - Panyem' },
    },
    {
      path: '/blog',
      name: 'blog',
      component: () => import('../views/BlogView.vue'),
      meta: { title: 'Blog - Panyem' },
    },
    {
      path: '/blog/:id',
      name: 'blog-post',
      component: () => import('../views/BlogPostView.vue'),
      meta: { title: 'Article - Panyem' },
    },
    {
      path: '/page/:slug',
      name: 'static-page',
      component: () => import('../views/StaticPageView.vue'),
      meta: { title: 'Panyem', hideBottomNav: true, hideNavSearch: true },
    },
    {
      path: '/account/disputes',
      name: 'account-disputes',
      component: () => import('../views/Account/Disputes.vue'),
      meta: { title: 'Mes Litiges - Panyem', requiresAuth: true },
    },
    {
      path: '/account/disputes/new',
      name: 'account-dispute-create',
      component: () => import('../views/Account/DisputeCreate.vue'),
      meta: { title: 'Ouvrir un Litige - Panyem', requiresAuth: true, hideBottomNav: true },
    },
    {
      path: '/account/disputes/:id',
      name: 'account-dispute-detail',
      component: () => import('../views/Account/DisputeDetail.vue'),
      meta: { title: 'Détail du Litige - Panyem', requiresAuth: true, hideBottomNav: true },
    },
    {
      path: '/shipping',
      name: 'shipping',
      component: () => import('../views/ShippingView.vue'),
      meta: { title: 'Livraison - Panyem', hideBottomNav: true, hideNavSearch: true },
    },
    {
      path: '/returns',
      name: 'returns',
      component: () => import('../views/ReturnsView.vue'),
      meta: { title: 'Retours - Panyem', hideBottomNav: true, hideNavSearch: true },
    },
    {
      path: '/warranty',
      name: 'warranty',
      component: () => import('../views/WarrantyView.vue'),
      meta: { title: 'Garantie - Panyem', hideBottomNav: true, hideNavSearch: true },
    },
    {
      path: '/payment/success',
      name: 'payment-success',
      component: () => import('../views/payment/PaymentSuccessView.vue'),
      meta: { title: 'Paiement Réussi - Panyem', hideBottomNav: true },
    },
    {
      path: '/payment/cancelled',
      name: 'payment-cancelled',
      component: () => import('../views/payment/PaymentCancelledView.vue'),
      meta: { title: 'Paiement Annulé - Panyem', hideBottomNav: true },
    },
    {
      path: '/payment/callback',
      name: 'payment-callback',
      component: () => import('../views/payment/MonCashCallbackView.vue'),
      meta: { title: 'Vérification du Paiement - Panyem', hideBottomNav: true },
    },
    {
      path: '/become-seller',
      name: 'become-seller',
      component: () => import('../views/BecomeSeller.vue'),
      meta: {
        title: 'Devenir Vendeur - Panyem',
        requiresAuth: true
      },
    },
    {
      path: '/seller',
      redirect: '/seller/dashboard',
      component: () => import('../layouts/SellerLayout.vue'),
      meta: {
        requiresAuth: true,
        requiresSeller: true
      },
      children: [
        {
          path: 'dashboard',
          name: 'seller-dashboard',
          component: () => import('../views/Seller/Dashboard.vue'),
          meta: {
            title: 'Tableau de Bord Vendeur - Panyem',
            requiresAuth: true
          },
        },
        {
          path: 'products',
          name: 'seller-products',
          component: () => import('../views/Seller/Products.vue'),
          meta: {
            title: 'Mes Produits - Panyem',
            requiresAuth: true
          },
        },
        {
          path: 'products/new',
          name: 'seller-add-product',
          component: () => import('../views/Seller/AddProduct.vue'),
          meta: {
            title: 'Ajouter un Produit - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          },
        },
        {
          path: 'products/edit/:id',
          name: 'seller-edit-product',
          component: () => import('../views/Seller/AddProduct.vue'),
          meta: {
            title: 'Modifier un Produit - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          },
        },
        {
          path: 'orders',
          name: 'seller-orders',
          component: () => import('../views/Seller/Orders.vue'),
          meta: {
            title: 'Commandes Vendeur - Panyem',
            requiresAuth: true
          }
        },
        {
          path: 'orders/:id',
          name: 'seller-order-detail',
          component: () => import('../views/Seller/OrderDetail.vue'),
          meta: {
            title: 'Détail Commande - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'reports',
          name: 'seller-reports',
          component: () => import('../views/Seller/Reports.vue'),
          meta: {
            title: 'Rapports Vendeur - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'transactions',
          name: 'seller-transactions',
          component: () => import('../views/Seller/Transactions.vue'),
          meta: {
            title: 'Transactions Vendeur - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'payments',
          name: 'seller-payments',
          component: () => import('../views/Seller/Payments.vue'),
          meta: {
            title: 'Paiements Vendeur - Panyem',
            requiresAuth: true
          }
        },
        {
          path: 'deposits',
          name: 'seller-deposits',
          component: () => import('../views/Seller/Deposits.vue'),
          meta: {
            title: 'Dépôts Vendeur - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'settings',
          name: 'seller-settings',
          component: () => import('../views/Seller/Settings.vue'),
          meta: {
            title: 'Paramètres Vendeur - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'shipping',
          name: 'seller-shipping',
          component: () => import('../views/Seller/ShippingRates.vue'),
          meta: {
            title: 'Tarifs et Zones de Livraison - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'notifications',
          name: 'seller-notifications',
          component: () => import('../views/Seller/Notifications.vue'),
          meta: {
            title: 'Notifications Vendeur - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'messages',
          name: 'seller-messages',
          component: () => import('../views/Seller/Messages.vue'),
          meta: {
            title: 'Messages Vendeur - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'my-qr',
          name: 'seller-my-qr',
          component: () => import('../views/Seller/MyQR.vue'),
          meta: {
            title: 'Mon QR Code - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'academy',
          name: 'seller-academy',
          component: () => import('../views/Seller/SellerAcademy.vue'),
          meta: {
            title: 'Académie Vendeur - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'ambassador',
          name: 'seller-ambassador',
          component: () => import('../views/Ambassador/Dashboard.vue'),
          meta: {
            title: 'Ambassadeur Vendeur - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'help',
          name: 'seller-help',
          component: () => import('../views/Seller/SellerHelp.vue'),
          meta: {
            title: "Centre d'Aide - Panyem",
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'boost',
          name: 'seller-boost',
          component: () => import('../views/Seller/SellerBoost.vue'),
          meta: {
            title: 'Booster Visibilité - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'community',
          name: 'seller-community',
          component: () => import('../views/Seller/SellerCommunity.vue'),
          meta: {
            title: 'Communauté Vendeur - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'trust',
          name: 'seller-trust',
          component: () => import('../views/Seller/SellerTrust.vue'),
          meta: {
            title: 'Confiance & Sécurité - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'services',
          name: 'seller-services',
          component: () => import('../views/Seller/SellerServices.vue'),
          meta: {
            title: 'Nos Services Vendeur - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        },
        {
          path: 'promotions',
          name: 'seller-promotions',
          component: () => import('../views/Seller/Promotions.vue'),
          meta: {
            title: 'Mes Promotions - Panyem',
            requiresAuth: true,
            hideBottomNav: true
          }
        }
      ]
    },
    {
      path: '/store/:id',
      name: 'store-view',
      component: () => import('../views/StoreView.vue'),
      meta: { title: 'Boutique - Panyem', hideNavSearch: true },
    },
    {
      path: '/maintenance',
      name: 'maintenance',
      component: () => import('../views/MaintenanceView.vue'),
      meta: { title: 'Maintenance en cours - Panyem', hideBottomNav: true, hideNavSearch: true },
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('../views/NotFoundView.vue'),
      meta: { title: 'Page Non Trouvée - Panyem' },
    },
  ],
  scrollBehavior(to, from, savedPosition) {
    // Retour / avance navigateur : restaurer la position exacte dès que le DOM atteint la hauteur cible
    if (savedPosition) {
      return new Promise((resolve) => {
        const targetTop = Math.max(0, savedPosition.top || 0)
        const targetLeft = Math.max(0, savedPosition.left || 0)
        const maxAttempts = 25 // ~400-500ms max d'attente pour le contenu asynchrone non mis en cache
        let attempts = 0

        const tryRestore = () => {
          const maxScrollable = Math.max(
            0,
            document.documentElement.scrollHeight - window.innerHeight
          )
          if (maxScrollable >= targetTop || attempts >= maxAttempts) {
            resolve({ left: targetLeft, top: targetTop, behavior: 'instant' as ScrollBehavior })
            return
          }
          attempts++
          requestAnimationFrame(tryRestore)
        }

        requestAnimationFrame(() => requestAnimationFrame(tryRestore))
      })
    }

    if (to.hash) {
      return { el: to.hash, behavior: 'smooth' }
    }

    return { left: 0, top: 0, behavior: 'instant' as ScrollBehavior }
  },
})

import { useUiStore } from '@/stores/ui'
import { useSettingsStore } from '@/stores/settings'

// Navigation guards
router.beforeEach(async (to, from, next) => {
  const authStore = useAuthStore()
  const uiStore = useUiStore()
  const settingsStore = useSettingsStore()

  // Fetch settings in background without blocking initial route render
  if (!settingsStore.hasFetched) {
    settingsStore.fetchGeneralSettings().catch(() => {})
  }

  // Check Maintenance Mode (Only visible to non-admins and if route is not login/admin pages)
  const isMaintenanceActive = settingsStore.general.maintenance_mode === 'true'
  const isAccessibleInMaintenance = to.name === 'maintenance' || to.name === 'login' || to.name === 'auth-callback'
  const isAdmin = authStore.customer?.role === 'admin' || authStore.customer?.role === 'gestionnaire'

  if (isMaintenanceActive && !isAccessibleInMaintenance && !isAdmin) {
    // If we're not an admin, force maintenance page
    return next({ name: 'maintenance' })
  }

  // Optional: Redirect away from maintenance if mode is disabled
  if (!isMaintenanceActive && to.name === 'maintenance') {
    return next({ name: 'home' })
  }

  // Track previous route name
  if (from.name) {
    uiStore.previousRouteName = from.name as string
  }

  // Update page title
  if (to.meta.title) {
    document.title = to.meta.title as string
  }

  // Hydrate auth synchronously if needed
  if (!authStore.isAuthenticated) {
    authStore.initAuth()
  }

  // Check authentication & role requirements
  if (to.meta.requiresAuth && !authStore.isAuthenticated) {
    next({ name: 'login', query: { redirect: to.fullPath } })
  } else if (to.meta.requiresSeller && !['seller', 'admin'].includes(authStore.customer?.role?.toLowerCase() || '')) {
    next({ name: 'become-seller' })
  } else if (to.meta.guestOnly && authStore.isAuthenticated) {
    next({ name: 'home' })
  } else {
    next()
  }
})

// Récupération automatique en cas de chunk JS obsolète après un nouveau déploiement
const handleStaleChunkError = (targetPath?: string) => {
  const key = 'panyem_chunk_reload_at'
  const lastReload = Number(sessionStorage.getItem(key) || '0')
  if (Date.now() - lastReload < 15000) return
  sessionStorage.setItem(key, String(Date.now()))
  if (targetPath && targetPath.startsWith('/') && !targetPath.startsWith('//')) {
    window.location.assign(targetPath)
  } else {
    window.location.reload()
  }
}

router.onError((error, to) => {
  const msg = String((error as any)?.message || error || '')
  if (/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg)) {
    handleStaleChunkError(to?.fullPath)
  }
})

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault()
    handleStaleChunkError()
  })
}

export default router
