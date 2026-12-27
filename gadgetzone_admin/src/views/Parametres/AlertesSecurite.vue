<template>
  <div class="space-y-6">
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2.5">
          <span class="flex h-9 w-9 items-center justify-center rounded-xl bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400">
            <ShieldAlert class="h-5 w-5" />
          </span>
          Alertes de Sécurité
        </h1>
        <p class="text-sm text-gray-500 dark:text-gray-400 mt-1">
          Surveillance en temps réel des tentatives d'authentification et activités suspectes
        </p>
      </div>

      <div class="flex items-center gap-2.5">
        <button
          @click="fetchAlerts"
          :disabled="isLoading"
          class="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700 transition"
        >
          <i class="las la-sync text-base" :class="{ 'animate-spin': isLoading }"></i>
          <span>Actualiser</span>
        </button>
        <button
          v-if="alerts.length > 0"
          @click="resolveAllAlerts"
          :disabled="isResolvingAll"
          class="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50 transition shadow-sm"
        >
          <span v-if="isResolvingAll" class="las la-spinner animate-spin"></span>
          <span>Tout résoudre ({{ count }})</span>
        </button>
      </div>
    </div>

    <!-- KPI Summary -->
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <div class="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <p class="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Total Actives</p>
        <p class="mt-2 text-3xl font-bold text-gray-900 dark:text-white">{{ count }}</p>
      </div>
      <div class="rounded-2xl border border-red-200/70 bg-red-50/40 p-5 dark:border-red-900/40 dark:bg-red-950/20">
        <p class="text-xs font-semibold uppercase tracking-wider text-red-600 dark:text-red-400">Critiques</p>
        <p class="mt-2 text-3xl font-bold text-red-700 dark:text-red-400">{{ criticalCount }}</p>
      </div>
      <div class="rounded-2xl border border-orange-200/70 bg-orange-50/40 p-5 dark:border-orange-900/40 dark:bg-orange-950/20">
        <p class="text-xs font-semibold uppercase tracking-wider text-orange-600 dark:text-orange-400">Moyennes / Info</p>
        <p class="mt-2 text-3xl font-bold text-orange-700 dark:text-orange-400">{{ mediumCount }}</p>
      </div>
    </div>

    <!-- Filters & Search -->
    <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
      <div class="flex items-center gap-2">
        <button
          v-for="tab in severityTabs"
          :key="tab.value"
          @click="selectedSeverity = tab.value"
          :class="[
            'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition',
            selectedSeverity === tab.value
              ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
              : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
          ]"
        >
          {{ tab.label }}
        </button>
      </div>
      <div class="relative w-full sm:w-72">
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Filtrer par IP, email ou description..."
          class="w-full rounded-lg border border-gray-200 bg-gray-50 px-3.5 py-2 text-sm text-gray-900 focus:border-blue-500 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-white"
        />
      </div>
    </div>

    <!-- Loading -->
    <div v-if="isLoading && alerts.length === 0" class="rounded-2xl border border-gray-200 bg-white p-12 text-center dark:border-gray-800 dark:bg-gray-900">
      <i class="las la-spinner animate-spin text-3xl text-blue-600"></i>
      <p class="mt-2 text-sm text-gray-500 dark:text-gray-400">Chargement des alertes de sécurité...</p>
    </div>

    <!-- Empty State -->
    <div
      v-else-if="filteredAlerts.length === 0"
      class="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-10 text-center dark:border-emerald-900/40 dark:bg-emerald-950/20"
    >
      <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-400">
        <i class="las la-shield-alt text-2xl"></i>
      </div>
      <h3 class="mt-3 text-base font-bold text-emerald-900 dark:text-emerald-300">
        {{ alerts.length === 0 ? 'Aucune alerte de sécurité active' : 'Aucune alerte ne correspond à ce filtre' }}
      </h3>
      <p class="mt-1 text-sm text-emerald-700/80 dark:text-emerald-400/80">
        {{ alerts.length === 0 ? 'Toutes les alertes ont été traitées et votre plateforme est calme.' : 'Essayez un autre filtre ou mot-clé.' }}
      </p>
    </div>

    <!-- Alerts List -->
    <div v-else class="space-y-3">
      <div
        v-for="alert in filteredAlerts"
        :key="alert.id"
        class="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm border-l-4 dark:border-gray-800 dark:bg-gray-900"
        :class="alert.severity === 'critical' ? 'border-l-red-600' : 'border-l-orange-500'"
      >
        <div class="flex items-start gap-3.5 min-w-0 flex-1">
          <div class="mt-0.5 shrink-0">
            <i class="las la-shield-alt text-2xl" :class="alert.severity === 'critical' ? 'text-red-600' : 'text-orange-500'"></i>
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <h4 class="font-semibold text-gray-900 dark:text-white">
                {{ formatEventType(alert.event_type) }}
              </h4>
              <span
                class="rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase"
                :class="alert.severity === 'critical'
                  ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300'
                  : 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300'"
              >
                {{ alert.severity }}
              </span>
            </div>
            <p class="mt-1.5 text-sm text-gray-600 dark:text-gray-300 break-words">{{ alert.description }}</p>
            <div class="mt-2.5 flex flex-wrap items-center gap-4 text-xs text-gray-500 dark:text-gray-400">
              <span class="flex items-center gap-1"><i class="las la-network-wired"></i> IP : {{ alert.ip_address }}</span>
              <span class="flex items-center gap-1"><i class="las la-clock"></i> {{ formatDate(alert.created_at) }}</span>
            </div>
          </div>
        </div>
        <div class="shrink-0">
          <button
            @click="resolveAlert(alert.id)"
            :disabled="resolvingId === alert.id"
            class="rounded-lg border border-gray-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700 transition"
          >
            <span v-if="resolvingId === alert.id" class="las la-spinner animate-spin"></span>
            <span v-else>Marquer Résolu</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { ShieldAlert } from 'lucide-vue-next'
import { statsService } from '@/services/api'

const alerts = ref<any[]>([])
const count = ref(0)
const isLoading = ref(false)
const resolvingId = ref<string | null>(null)
const isResolvingAll = ref(false)
const selectedSeverity = ref<'all' | 'critical' | 'medium'>('all')
const searchQuery = ref('')
let intervalId: ReturnType<typeof setInterval> | null = null

const severityTabs: Array<{ value: 'all' | 'critical' | 'medium'; label: string }> = [
  { value: 'all', label: 'Toutes' },
  { value: 'critical', label: 'Critiques' },
  { value: 'medium', label: 'Moyennes' },
]

const criticalCount = computed(() => alerts.value.filter((a) => a.severity === 'critical').length)
const mediumCount = computed(() => alerts.value.filter((a) => a.severity !== 'critical').length)

const filteredAlerts = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return alerts.value.filter((a) => {
    if (selectedSeverity.value === 'critical' && a.severity !== 'critical') return false
    if (selectedSeverity.value === 'medium' && a.severity === 'critical') return false
    if (!q) return true
    return (
      String(a.description || '').toLowerCase().includes(q) ||
      String(a.ip_address || '').toLowerCase().includes(q) ||
      String(a.event_type || '').toLowerCase().includes(q)
    )
  })
})

const formatEventType = (type: string) => {
  const map: Record<string, string> = {
    failed_login: 'Échec de connexion',
    rate_limit: 'Limite de requêtes atteinte',
    brute_force: 'Attaque Force Brute',
    suspicious_activity: 'Activité Suspecte',
  }
  return map[type] || String(type || '').replace(/_/g, ' ')
}

const formatDate = (dateString: string) => {
  return new Date(dateString).toLocaleString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

const fetchAlerts = async () => {
  try {
    isLoading.value = true
    const res = await statsService.getSecurityAlerts()
    alerts.value = res.alerts || []
    count.value = res.count || 0
  } catch (error) {
    console.error('Failed to fetch security alerts:', error)
  } finally {
    isLoading.value = false
  }
}

const resolveAlert = async (id: string) => {
  try {
    resolvingId.value = id
    await statsService.resolveSecurityAlert(id)
    alerts.value = alerts.value.filter((a) => a.id !== id)
    count.value = Math.max(0, count.value - 1)
    if (alerts.value.length === 0 && count.value > 0) {
      await fetchAlerts()
    }
  } catch (error) {
    console.error('Failed to resolve alert:', error)
  } finally {
    resolvingId.value = null
  }
}

const resolveAllAlerts = async () => {
  try {
    isResolvingAll.value = true
    await statsService.resolveAllSecurityAlerts()
    alerts.value = []
    count.value = 0
  } catch (error) {
    console.error('Failed to resolve all alerts:', error)
  } finally {
    isResolvingAll.value = false
  }
}

onMounted(() => {
  fetchAlerts()
  intervalId = setInterval(() => {
    if (document.visibilityState === 'visible') fetchAlerts()
  }, 30000)
})

onUnmounted(() => {
  if (intervalId) clearInterval(intervalId)
})
</script>
