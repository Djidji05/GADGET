import { defineStore } from 'pinia'
import { ref, computed, nextTick } from 'vue'
import { authService } from '@/services/api'
import { inactivityTracker } from '@/services/inactivity'
import type { User, LoginCredentials, RegisterData, ProfileUpdateData, PasswordChangeData } from '@/types'

export const useAuthStore = defineStore('auth', () => {
  // State
  const user = ref<User | null>(null)
  const token = ref<string | null>(null)
  const isLoading = ref(false)
  const isReady = ref(false)
  const error = ref<string | null>(null)

  // Getters
  const isAuthenticated = computed(() => !!token.value)
  const isAdmin = computed(() => ['admin', 'gestionnaire'].includes(user.value?.role?.toLowerCase() || ''))
  const userRole = computed(() => user.value?.role || 'guest')

  // Actions
  const login = async (credentials: LoginCredentials) => {
    try {
      isLoading.value = true
      error.value = null

      const response = await authService.login(credentials)

      // Axios returns data in response.data
      const data = response.data

      // Gestion de la double authentification (2FA)
      if (data?.require2FA) {
        return { success: false, require2FA: true, email: data.email || credentials.email, preAuthToken: data.preAuthToken, message: data.message }
      }

      // Vérifier le rôle de l'utilisateur
      const role = data.user?.role?.toLowerCase()
      if (!['admin', 'gestionnaire'].includes(role)) {
        authService.logout()
        error.value = 'Identifiants invalides'
        return { success: false, error: error.value }
      }

      // Sauvegarder les données
      token.value = data.token
      user.value = data.user as any

      // Persister dans localStorage
      authService.setUser(data.user, data.token)

      // Démarrer le suivi d'activité
      inactivityTracker.start()

      return { success: true, data: data }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { error?: string } } }
      error.value = errorResponse.response?.data?.error || 'Erreur lors de la connexion'
      return { success: false, error: error.value }
    } finally {
      isLoading.value = false
    }
  }

  const verify2FA = async (email: string, code: string, preAuthToken?: string) => {
    try {
      isLoading.value = true
      error.value = null

      const response = await authService.verify2FA({ email, code, preAuthToken })
      const data = response.data

      const role = data.user?.role?.toLowerCase()
      if (!['admin', 'gestionnaire'].includes(role)) {
        authService.logout()
        error.value = 'Accès réservé aux administrateurs et gestionnaires'
        return { success: false, error: error.value }
      }

      token.value = data.token
      user.value = data.user as any
      authService.setUser(data.user, data.token)
      inactivityTracker.start()

      return { success: true, data }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { error?: string } } }
      error.value = errorResponse.response?.data?.error || 'Code 2FA invalide ou expiré'
      return { success: false, error: error.value }
    } finally {
      isLoading.value = false
    }
  }

  const register = async (userData: RegisterData) => {
    try {
      isLoading.value = true
      error.value = null

      const response = await authService.register(userData)

      // Axios returns data in response.data
      const data = response.data

      // Sauvegarder les données
      token.value = data.token
      user.value = data.user as any

      // Persister dans localStorage
      authService.setUser(data.user, data.token)

      return { success: true, data: data }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { error?: string } } }
      error.value = errorResponse.response?.data?.error || 'Erreur lors de l\'inscription'
      return { success: false, error: error.value }
    } finally {
      isLoading.value = false
    }
  }

  const logout = () => {
    user.value = null
    token.value = null
    error.value = null
    authService.logout()
    localStorage.removeItem('auth-store') // Forcer la suppression de l'état persistant Pinia

    // Arrêter le suivi d'activité
    inactivityTracker.stop()
  }

  const updateProfile = async (userData: ProfileUpdateData) => {
    try {
      isLoading.value = true
      error.value = null

      const response = await authService.updateProfile(userData)

      // Mettre à jour l'utilisateur
      user.value = (response.data?.user as any) || null

      return { success: true, data: response }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { error?: string } } }
      error.value = errorResponse.response?.data?.error || 'Erreur lors de la mise à jour'
      return { success: false, error: error.value }
    } finally {
      isLoading.value = false
    }
  }

  const changePassword = async (passwordData: PasswordChangeData) => {
    try {
      isLoading.value = true
      error.value = null

      const response = await authService.changePassword(passwordData)

      return { success: true, data: response }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { error?: string } } }
      error.value = errorResponse.response?.data?.error || 'Erreur lors du changement de mot de passe'
      return { success: false, error: error.value }
    } finally {
      isLoading.value = false
    }
  }

  const checkAuth = () => {
    // Lire depuis le store Pinia persist (clé 'auth-store')
    // La persistance est gérée par pinia-plugin-persistedstate
    // Cette fonction sert de fallback si le store n'est pas encore hydraté
    return !!(token.value && user.value)
  }

  const refreshProfile = async () => {
    try {
      const response = await authService.getProfile()
      user.value = (response.data?.user as any) || null
      return { success: true, data: response }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { error?: string } } }
      error.value = errorResponse.response?.data?.error || 'Erreur lors du rafraîchissement'
      return { success: false, error: error.value }
    }
  }

  const clearError = () => {
    error.value = null
  }

  const refreshToken = async () => {
    try {
      const tokenString = await authService.refreshToken()
      if (tokenString) {
        token.value = tokenString
      }
      return { success: true }
    } catch (err: unknown) {
      const errorResponse = err as { response?: { data?: { error?: string } } }
      error.value = errorResponse.response?.data?.error || 'Erreur lors du rafraîchissement'
      return { success: false, error: error.value }
    }
  }

  // Initialiser l'auth au chargement du store (avec déduplication des appels concurrents)
  let initPromise: Promise<void> | null = null

  const init = async () => {
    if (isReady.value) return
    if (initPromise) return initPromise

    initPromise = (async () => {
      isLoading.value = false
      clearError()

      const isAuth = checkAuth()

      if (isAuth) {
        try {
          const result = await refreshProfile()
          if (!result.success) {
            logout()
          } else {
            inactivityTracker.start()
          }
        } catch {
          logout()
        }
      }

      await nextTick()
      isReady.value = true
    })().finally(() => {
      initPromise = null
    })

    return initPromise
  }

  return {
    // State
    user,
    token,
    isLoading,
    isReady,
    error,

    // Getters
    isAuthenticated,
    isAdmin,
    userRole,

    // Actions
    login,
    verify2FA,
    register,
    logout,
    updateProfile,
    changePassword,
    checkAuth,
    refreshProfile,
    refreshToken,
    clearError,
    init
  }
}, {
  persist: {
    key: 'auth-store',
    storage: localStorage,
    paths: ['user', 'token']
  } as any
})
