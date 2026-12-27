import { defineStore } from 'pinia'
import { notificationsService, type Notification } from '../services/notifications'
import { useAuthStore } from './auth'

export const useNotificationsStore = defineStore('notifications', {
    state: () => ({
        notifications: [] as Notification[],
        unreadCount: 0,
        isLoading: false,
        error: null as string | null
    }),

    actions: {
        playSound() {
            try {
                const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
                if (!AudioCtx) return
                const ctx = new AudioCtx()
                const osc = ctx.createOscillator()
                const gain = ctx.createGain()
                osc.type = 'sine'
                osc.frequency.setValueAtTime(880, ctx.currentTime)
                osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.12)
                gain.gain.setValueAtTime(0.08, ctx.currentTime)
                gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25)
                osc.connect(gain)
                gain.connect(ctx.destination)
                osc.start()
                osc.stop(ctx.currentTime + 0.26)
                osc.onended = () => ctx.close().catch(() => {})
            } catch {
                // Ignore autoplay policy or unsupported AudioContext errors
            }
        },

        async fetchNotifications(silent = false) {
            try {
                const previousUnreadCount = this.unreadCount
                if (!silent) {
                    this.isLoading = true
                    this.error = null
                }
                const data = await notificationsService.getNotifications()
                this.notifications = data.notifications
                this.unreadCount = data.unreadCount

                // Play sound and refresh profile if new unread notifications arrive (only if not silent)
                if (!silent && this.unreadCount > previousUnreadCount) {
                    this.playSound()

                    // Refresh user profile to catch role changes (like vendor approval)
                    try {
                        const authStore = useAuthStore()
                        if (authStore.isAuthenticated) {
                            await authStore.fetchUserProfile()
                        }
                    } catch (authErr) {
                        console.error('Failed to refresh profile on notification:', authErr)
                    }
                }
            } catch (err: any) {
                if (!silent) {
                    this.error = 'Erreur lors du chargement des notifications'
                }
                // Ne pas logger en console les erreurs 401 (non connecté) ou si c'est un refresh de fond
                if (!silent && err.response?.status !== 401) console.error(err)
            } finally {
                if (!silent) {
                    this.isLoading = false
                }
            }
        },

        async markAsRead(id: number) {
            try {
                await notificationsService.markAsRead(id)
                const notification = this.notifications.find(n => n.id === id)
                if (notification && notification.status === 'unread') {
                    notification.status = 'read'
                    this.unreadCount = Math.max(0, this.unreadCount - 1)
                }
            } catch (err) {
                console.error('Erreur lors du marquage de la notification:', err)
            }
        },

        async markAllAsRead() {
            try {
                await notificationsService.markAllAsRead()
                this.notifications.forEach(n => n.status = 'read')
                this.unreadCount = 0
            } catch (err) {
                console.error('Erreur lors du marquage de toutes les notifications:', err)
            }
        },

        async deleteNotification(id: number) {
            try {
                await notificationsService.deleteNotification(id)
                this.notifications = this.notifications.filter(n => n.id !== id)
                // Recalculate unreadCount if deleted notification was unread
                this.unreadCount = this.notifications.filter(n => n.status === 'unread').length
            } catch (err) {
                console.error('Erreur lors de la suppression de la notification:', err)
            }
        },

        async setupPushNotifications() {
            if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
                console.log('Push notifications are not supported on this browser.')
                return
            }

            try {
                // Wait for the Service Worker to be ready
                const reg = await navigator.serviceWorker.ready
                
                // Get VAPID public key
                const publicKey = await notificationsService.getVapidKey()
                if (!publicKey) return

                // Check permission status
                let permission = Notification.permission
                if (permission === 'default') {
                    permission = await Notification.requestPermission()
                }

                if (permission !== 'granted') {
                    console.log('Notification permission not granted.')
                    return
                }

                // Convert base64 VAPID key
                const padding = '='.repeat((4 - publicKey.length % 4) % 4)
                const base64 = (publicKey + padding).replace(/\-/g, '+').replace(/_/g, '/')
                const rawData = window.atob(base64)
                const outputArray = new Uint8Array(rawData.length)
                for (let i = 0; i < rawData.length; ++i) {
                    outputArray[i] = rawData.charCodeAt(i)
                }

                // Subscribe on the push manager
                const subscription = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: outputArray
                })

                const subJson = subscription.toJSON()
                await notificationsService.subscribePush({
                    endpoint: subJson.endpoint,
                    keys: {
                        p256dh: subJson.keys?.p256dh,
                        auth: subJson.keys?.auth
                    }
                })

                console.log('✅ Push notification subscription successful')
            } catch (err) {
                console.error('❌ Failed to setup push notifications:', err)
            }
        }
    }
})
