<template>
  <div class="h-screen flex items-center justify-center bg-gray-50">
    <div class="text-center">
      <div class="mb-4">
        <i class="fas fa-spinner fa-spin text-4xl text-blue-600"></i>
      </div>
      <h2 class="text-xl font-semibold text-gray-900">Connexion en cours...</h2>
      <p class="text-gray-500 mt-2">Veuillez patienter pendant que nous vous connectons.</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import { authService } from '@/services/auth'
import { api } from '@/services/api'

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()
const cartStore = useCartStore()

onMounted(async () => {
  const code = route.query.code as string
  const error = route.query.error as string

  if (code) {
    window.history.replaceState({}, '', route.path)
  }

  if (code) {
    try {
      // Echanger le code éphémère contre le vrai token JWT
      const response = await api.post('/auth/exchange-one-time-code', { code })
      const authToken = response.data.token
      const customerData = response.data.customer || response.data.user

      authService.saveAuthData({ token: authToken, customer: customerData })
      authStore.token = authToken
      authStore.customer = customerData
      await cartStore.loadCart().catch(() => {})

      router.push('/')
    } catch (err) {
      console.error('Exchange Code Error:', err)
      router.push({ name: 'login', query: { error: 'auth_failed' } })
    }
  } else if (error) {
    router.push({ name: 'login', query: { error } })
  } else {
    router.push({ name: 'login' })
  }
})
</script>
