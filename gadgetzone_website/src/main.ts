import './assets/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createHead } from '@vueuse/head'

import App from './App.vue'
import router from './router'
import i18n from './i18n'

// Désactiver la restauration native du navigateur qui saute en bas de page au refresh avant chargement asynchrone
if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual'
}
if (typeof window !== 'undefined' && !window.location.hash) {
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
}

const app = createApp(App)
const head = createHead()

app.use(createPinia())
app.use(router)
app.use(i18n)
app.use(head)

app.mount('#app')

// 🎨 Non-blocking FontAwesome loader (loaded lazily on user interaction or after 5s)
if (typeof window !== 'undefined') {
  let fontAwesomeLoaded = false
  const loadFontAwesome = () => {
    if (fontAwesomeLoaded) return
    fontAwesomeLoaded = true
    import('@fortawesome/fontawesome-free/css/all.min.css')
  }

  ['touchstart', 'scroll', 'mousemove', 'keydown'].forEach(event => {
    window.addEventListener(event, loadFontAwesome, { once: true, passive: true })
  })

  setTimeout(loadFontAwesome, 5000)
}

// 📱 PWA — Enregistrement/Désenregistrement du Service Worker
if ('serviceWorker' in navigator) {
    if (import.meta.env.DEV) {
        // En développement, désenregistrer les anciens service workers pour éviter de casser HMR / WebSockets
        navigator.serviceWorker.getRegistrations().then(registrations => {
            for (const registration of registrations) {
                registration.unregister().then(success => {
                    if (success) console.log('🧹 Ancien Service Worker de dev désenregistré pour libérer HMR.');
                });
            }
        });
    } else {
        // En production, enregistrer le service worker
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('/sw.js').then(
                reg => console.log('✅ Service Worker enregistré:', reg.scope),
                err => console.warn('⚠️ Service Worker non enregistré:', err)
            )
        })
    }
}
