import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useAuthStore } from './auth'
import { api } from '@/services/api'

export const useSSEStore = defineStore('sse', () => {
    const eventSource = ref<EventSource | null>(null)
    const isConnected = ref(false)
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let manualDisconnect = false
    let isConnecting = false

    const listeners = new Map<string, Set<(data: any) => void>>()
    const boundHandlers = new Map<string, (e: MessageEvent) => void>()

    const bindListenerToSource = (es: EventSource, eventName: string) => {
        if (boundHandlers.has(eventName)) return
        const handler = (e: MessageEvent) => {
            try {
                const parsed = JSON.parse(e.data)
                listeners.get(eventName)?.forEach((cb) => cb(parsed))
            } catch {}
        }
        boundHandlers.set(eventName, handler)
        es.addEventListener(eventName, handler)
    }

    const connect = async () => {
        const authStore = useAuthStore()
        if (!authStore.isAuthenticated || !authStore.token) return
        if (eventSource.value || isConnecting) return

        isConnecting = true
        manualDisconnect = false
        if (reconnectTimer) {
            clearTimeout(reconnectTimer)
            reconnectTimer = null
        }

        const baseUrl = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '')
        let url = `${baseUrl}/sse/stream`
        try {
            const ticketRes = await api.post('/sse/ticket')
            if (ticketRes.data?.ticket) {
                url = `${baseUrl}/sse/stream?ticket=${encodeURIComponent(ticketRes.data.ticket)}`
            }
        } catch {
            // Fallback sur cookie HttpOnly uniquement si la demande de ticket échoue
        } finally {
            isConnecting = false
        }

        // Vérifier que l'utilisateur ne s'est pas déconnecté pendant l'attente du ticket
        if (manualDisconnect || !authStore.isAuthenticated || eventSource.value) return

        const es = new EventSource(url, { withCredentials: true })
        eventSource.value = es
        boundHandlers.clear()

        // Re-bind all registered event listeners to the new EventSource
        for (const eventName of listeners.keys()) {
            bindListenerToSource(es, eventName)
        }

        es.addEventListener('connected', () => {
            isConnected.value = true
        })

        es.onerror = () => {
            isConnected.value = false
            es.close()
            eventSource.value = null
            boundHandlers.clear()
            if (!manualDisconnect) {
                reconnectTimer = setTimeout(connect, 10_000)
            }
        }
    }

    const disconnect = () => {
        manualDisconnect = true
        if (reconnectTimer) {
            clearTimeout(reconnectTimer)
            reconnectTimer = null
        }
        eventSource.value?.close()
        eventSource.value = null
        boundHandlers.clear()
        isConnected.value = false
    }

    const onEvent = (eventName: string, callback: (data: any) => void) => {
        if (!listeners.has(eventName)) {
            listeners.set(eventName, new Set())
        }
        listeners.get(eventName)!.add(callback)

        if (eventSource.value) {
            bindListenerToSource(eventSource.value, eventName)
        }

        return () => {
            listeners.get(eventName)?.delete(callback)
        }
    }

    return { isConnected, connect, disconnect, onEvent, eventSource }
})
