<template>
  <div class="min-h-screen flex flex-col justify-center items-center bg-gray-50 dark:bg-gray-950 px-4 py-10 relative">
    <!-- LOGIN FORM -->
    <div class="w-full max-w-md bg-white dark:bg-gray-900 rounded-3xl shadow-xl p-8 md:p-10 animate-fade-in-up border dark:border-gray-800">
        
        <!-- Logo/Brand -->
        <div class="mb-8">
          <h1 class="text-3xl font-bold text-gray-900 dark:text-white mb-2">
            {{ is2FAPending ? 'Vérification' : 'Bon retour sur Panyem !' }}
          </h1>
          <p class="text-gray-500 dark:text-gray-400">
            {{ is2FAPending ? `Un code a été envoyé à ${form.email}` : 'Veuillez entrer vos identifiants.' }}
          </p>
        </div>
  
        <!-- 2FA FORM -->
        <form v-if="is2FAPending" @submit.prevent="handle2FAVerify" class="space-y-6">
          <div v-if="error" class="bg-red-50 text-red-500 text-sm p-3 rounded-xl text-center">
            {{ error }}
          </div>

          <div class="space-y-4">
             <div class="relative">
                <input
                  v-model="faCode"
                  type="text"
                  required
                  maxlength="6"
                  class="w-full text-center py-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 focus:border-blue-500 transition-all text-2xl tracking-[0.5em] font-bold"
                  placeholder="000000"
                />
             </div>
          </div>

          <button
            type="submit"
            :disabled="isLoading || faCode.length < 6"
            class="w-full py-4 bg-[#0A1A2F] dark:bg-blue-600 text-white rounded-2xl font-bold shadow-lg hover:bg-[#152C45] dark:hover:bg-blue-700 transition-all disabled:opacity-70 flex items-center justify-center gap-2"
          >
            <span v-if="isLoading"><i class="fas fa-spinner fa-spin"></i> Vérification...</span>
            <span v-else>Continuer</span>
          </button>

          <button type="button" @click="is2FAPending = false" class="w-full text-sm text-gray-500 dark:text-gray-400 hover:underline">
              Annuler
          </button>
        </form>

        <!-- LOGIN FORM -->
        <form v-else @submit.prevent="handleLogin" class="space-y-6">
          <div v-if="error" class="bg-red-50 text-red-500 text-sm p-3 rounded-xl text-center">
            {{ error }}
          </div>
  
          <!-- Email Input -->
          <div class="space-y-4">
            <div>
              <div class="relative">
                <input
                  id="email"
                  v-model="form.email"
                  type="email"
                  required
                  class="w-full pl-5 pr-12 py-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 focus:border-blue-500 transition-all placeholder-gray-400 dark:placeholder-gray-500"
                  placeholder="Email"
                />
                <span class="absolute right-4 top-1/2 transform -translate-y-1/2 text-gray-400">
                   <i class="far fa-envelope"></i>
                </span>
              </div>
            </div>
  
            <!-- Password Input -->
            <div>
              <div class="relative">
                <input
                  id="password"
                  v-model="form.password"
                  :type="showPassword ? 'text' : 'password'"
                  required
                  class="w-full pl-5 pr-12 py-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 focus:border-blue-500 transition-all placeholder-gray-400 dark:placeholder-gray-500 text-lg tracking-widest"
                  placeholder="Mot de passe"
                />
                 <button type="button" @click="showPassword = !showPassword" class="absolute right-4 top-1/2 transform -translate-y-1/2 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 focus:outline-none">
                   <i :class="['far', showPassword ? 'fa-eye' : 'fa-eye-slash']"></i>
                </button>
              </div>
            </div>
          </div>
  
          <!-- Forgot Password -->
          <div class="flex justify-end">
            <router-link 
              to="/forgot-password" 
              class="text-sm font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
            >
              Mot de passe oublié ?
            </router-link>
          </div>
  
          <!-- Submit Button -->
          <button
            type="submit"
            :disabled="isLoading"
            class="w-full py-4 bg-[#0A1A2F] dark:bg-blue-600 text-white rounded-2xl font-bold shadow-lg hover:bg-[#152C45] dark:hover:bg-blue-700 transition-all disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            <span v-if="isLoading" class="flex items-center gap-2">
               <i class="fas fa-spinner fa-spin"></i> Connexion...
            </span>
            <span v-else>Se connecter</span>
          </button>
  
          <!-- Or Divider -->
          <div class="relative flex py-2 items-center">
              <div class="flex-grow border-t border-gray-200 dark:border-gray-800"></div>
              <span class="flex-shrink-0 mx-4 text-gray-400 dark:text-gray-500 text-sm">Ou connectez-vous avec</span>
              <div class="flex-grow border-t border-gray-200 dark:border-gray-800"></div>
          </div>
  
          <!-- Social Login -->
          <div class="flex justify-center">
             <a :href="googleAuthUrl" class="w-full flex items-center justify-center gap-2 py-3 px-4 border border-gray-200 dark:border-gray-700 rounded-2xl hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
                <i class="fab fa-google text-xl text-red-500"></i>
                <span class="font-medium text-gray-700 dark:text-gray-300">Continuer avec Google</span>
             </a>
          </div>
  
          <!-- Sign Up Link -->
          <div class="text-center mt-6">
             <p class="text-gray-500 dark:text-gray-400 text-sm">
                Pas encore de compte ? 
                <router-link to="/register" class="font-semibold text-[#0A1A2F] dark:text-white hover:underline">
                   S'inscrire
                </router-link>
             </p>
          </div>
        </form>
      </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()

const apiBaseUrl = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')
const googleAuthUrl = `${apiBaseUrl}/auth/google`

const isLoading = ref(false)
const error = ref('')

onMounted(() => {
  const errParam = route.query.error as string | undefined
  if (errParam === 'auth_failed' || errParam === 'facebook_failed') {
    error.value = (route.query.message as string) || 'Échec de l\'authentification sociale.'
  } else if (errParam === 'not_configured') {
    error.value = 'Ce mode de connexion n\'est pas configuré sur le serveur.'
  }
  if (route.query.require2FA === 'true' && route.query.email && route.query.preAuthToken) {
    form.value.email = String(route.query.email)
    preAuthToken.value = String(route.query.preAuthToken)
    is2FAPending.value = true
    window.history.replaceState({}, '', route.path)
  }
})
const form = ref({
  email: '',
  password: '',
})
const showPassword = ref(false)

// 2FA State
const is2FAPending = ref(false)
const faCode = ref('')
const preAuthToken = ref('')

const resolveSafeRedirect = (raw: unknown) => {
  if (typeof raw !== 'string') return '/'
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\') || trimmed.startsWith('/login')) {
    return '/'
  }
  try {
    const parsed = new URL(trimmed, window.location.origin)
    return parsed.origin === window.location.origin ? `${parsed.pathname}${parsed.search}${parsed.hash}` : '/'
  } catch {
    return '/'
  }
}

const handleLogin = async () => {
  try {
    isLoading.value = true
    error.value = ''
    const response = await authStore.login(form.value.email, form.value.password)
    
    if ((response as any).require2FA) {
      is2FAPending.value = true
      preAuthToken.value = (response as any).preAuthToken || ''
      return
    }

    router.push(resolveSafeRedirect(route.query.redirect))
  } catch (err: any) {
    error.value = err.response?.data?.message || 'Échec de la connexion'
  } finally {
    isLoading.value = false
  }
}

const handle2FAVerify = async () => {
  try {
    isLoading.value = true
    error.value = ''
    await authStore.verify2FA(form.value.email, faCode.value, preAuthToken.value)
    
    router.push(resolveSafeRedirect(route.query.redirect))
  } catch (err: any) {
    error.value = err.response?.data?.error || 'Code invalide'
  } finally {
    isLoading.value = false
  }
}


</script>

<style scoped>
.animate-fade-in-up {
    animation: fadeInUp 0.5s ease-out;
}

@keyframes fadeInUp {
    from {
        opacity: 0;
        transform: translateY(20px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}
</style>
