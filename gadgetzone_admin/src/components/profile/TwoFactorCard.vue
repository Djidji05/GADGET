<template>
  <div class="mt-6 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03] lg:p-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex items-start gap-3">
        <div
          class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
          :class="is2FAEnabled ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400' : 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400'"
        >
          <ShieldCheck class="h-6 w-6" />
        </div>
        <div>
          <div class="flex items-center gap-2">
            <h4 class="text-base font-semibold text-gray-800 dark:text-white/90">
              Double Authentification (2FA) — Mon Compte
            </h4>
            <span
              class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold"
              :class="is2FAEnabled
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'"
            >
              {{ is2FAEnabled ? 'Activée' : 'Désactivée' }}
            </span>
          </div>
          <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Protégez votre compte administrateur avec un code à 6 chiffres envoyé par email à chaque connexion.
          </p>
        </div>
      </div>

      <div class="shrink-0">
        <button
          v-if="!is2FAEnabled && step === 'idle'"
          type="button"
          @click="startSetup"
          :disabled="loading"
          class="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 transition-colors"
        >
          <Loader2 v-if="loading" class="h-4 w-4 animate-spin" />
          <ShieldCheck v-else class="h-4 w-4" />
          <span>Activer la 2FA</span>
        </button>

        <button
          v-else-if="is2FAEnabled && step === 'idle'"
          type="button"
          @click="step = 'disabling'"
          class="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-100 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-400 transition-colors"
        >
          <ShieldOff class="h-4 w-4" />
          <span>Désactiver la 2FA</span>
        </button>
      </div>
    </div>

    <!-- Step: Verify Email Code to Enable -->
    <form
      v-if="step === 'verifying'"
      @submit.prevent="confirmEnable"
      class="mt-5 rounded-xl border border-blue-100 bg-blue-50/50 p-4 dark:border-blue-900/40 dark:bg-blue-950/20"
    >
      <p class="text-sm font-medium text-blue-900 dark:text-blue-200">
        Un code de vérification à 6 chiffres a été envoyé à <strong>{{ authStore.user?.email }}</strong>.
      </p>
      <div class="mt-3 flex flex-col gap-3 sm:flex-row">
        <input
          v-model="verificationCode"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          required
          placeholder="Ex: 123456"
          class="w-full sm:w-48 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-center font-mono text-base font-bold tracking-widest text-gray-900 focus:border-blue-500 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-white"
        />
        <div class="flex gap-2">
          <button
            type="submit"
            :disabled="loading || verificationCode.trim().length < 6"
            class="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Loader2 v-if="loading" class="h-4 w-4 animate-spin" />
            <span>Confirmer et activer</span>
          </button>
          <button
            type="button"
            @click="resetState"
            class="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
          >
            Annuler
          </button>
        </div>
      </div>
    </form>

    <!-- Step: Confirm Password to Disable -->
    <form
      v-if="step === 'disabling'"
      @submit.prevent="confirmDisable"
      class="mt-5 rounded-xl border border-red-100 bg-red-50/50 p-4 dark:border-red-900/40 dark:bg-red-950/20"
    >
      <p class="text-sm font-medium text-red-900 dark:text-red-200">
        Saisissez votre mot de passe actuel pour désactiver la double authentification sur votre compte.
      </p>
      <div class="mt-3 flex flex-col gap-3 sm:flex-row">
        <input
          v-model="disablePassword"
          type="password"
          required
          placeholder="Mot de passe actuel"
          class="w-full sm:w-64 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-900 focus:border-red-500 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-white"
        />
        <div class="flex gap-2">
          <button
            type="submit"
            :disabled="loading || !disablePassword"
            class="inline-flex items-center gap-2 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            <Loader2 v-if="loading" class="h-4 w-4 animate-spin" />
            <span>Confirmer la désactivation</span>
          </button>
          <button
            type="button"
            @click="resetState"
            class="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
          >
            Annuler
          </button>
        </div>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { ShieldCheck, ShieldOff, Loader2 } from 'lucide-vue-next'
import { useAuthStore } from '@/stores/auth'
import { useUIStore } from '@/stores/ui'
import { authService } from '@/services/api'

const authStore = useAuthStore()
const uiStore = useUIStore()

const loading = ref(false)
const step = ref<'idle' | 'verifying' | 'disabling'>('idle')
const verificationCode = ref('')
const disablePassword = ref('')

const is2FAEnabled = computed(() => Boolean((authStore.user as any)?.two_factor_enabled))

const syncUser2FAState = (enabled: boolean) => {
  if (authStore.user) {
    ;(authStore.user as any).two_factor_enabled = enabled
    try {
      localStorage.setItem('user_data', JSON.stringify(authStore.user))
    } catch {}
  }
}

const resetState = () => {
  step.value = 'idle'
  verificationCode.value = ''
  disablePassword.value = ''
}

const startSetup = async () => {
  loading.value = true
  try {
    await authService.setup2FA()
    step.value = 'verifying'
    uiStore.addToast('Code de vérification envoyé à votre email.', 'info')
  } catch (err: any) {
    uiStore.addToast(err?.response?.data?.error || 'Erreur lors de l\'envoi du code 2FA.', 'error')
  } finally {
    loading.value = false
  }
}

const confirmEnable = async () => {
  loading.value = true
  try {
    await authService.verifyEnable2FA(verificationCode.value.trim())
    syncUser2FAState(true)
    resetState()
    uiStore.addToast('Double authentification (2FA) activée avec succès !', 'success')
  } catch (err: any) {
    uiStore.addToast(err?.response?.data?.error || 'Code invalide ou expiré.', 'error')
  } finally {
    loading.value = false
  }
}

const confirmDisable = async () => {
  loading.value = true
  try {
    await authService.disable2FA(disablePassword.value)
    syncUser2FAState(false)
    resetState()
    uiStore.addToast('Double authentification (2FA) désactivée.', 'success')
  } catch (err: any) {
    uiStore.addToast(err?.response?.data?.error || 'Mot de passe incorrect.', 'error')
  } finally {
    loading.value = false
  }
}
</script>
