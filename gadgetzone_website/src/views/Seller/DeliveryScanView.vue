<template>
  <div class="min-h-screen bg-slate-950 text-white py-8 px-4 flex flex-col items-center justify-center relative overflow-y-auto">
    <!-- Ambient background glow -->
    <div class="pointer-events-none fixed inset-0 overflow-hidden z-0">
      <div class="absolute -top-24 left-1/2 -translate-x-1/2 w-[420px] h-[420px] rounded-full bg-emerald-500/10 blur-3xl"></div>
      <div class="absolute bottom-0 right-0 w-[300px] h-[300px] rounded-full bg-blue-600/10 blur-3xl"></div>
    </div>

    <div class="relative z-10 w-full max-w-md space-y-5">
      <!-- Header -->
      <div class="text-center space-y-2">
        <div class="w-14 h-14 bg-emerald-500/15 border border-emerald-500/30 rounded-2xl flex items-center justify-center text-emerald-400 mx-auto shadow-lg">
          <i class="fas fa-truck-fast text-xl"></i>
        </div>
        <h1 class="text-2xl font-black tracking-tight text-white">Scanner de Livraison</h1>
        <div v-if="storeName" class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-bold text-slate-200">
          <i class="fas fa-store text-emerald-400 text-[11px]"></i>
          <span>{{ storeName }}</span>
        </div>
        <p v-if="expirationText" class="text-[11px] text-slate-400">
          <i class="fas fa-clock mr-1"></i> Valide jusqu'au {{ expirationText }}
        </p>
      </div>

      <!-- Error State (Invalid/Expired Session URL) -->
      <div v-if="sessionError" class="bg-slate-900/90 border border-red-500/30 rounded-3xl p-7 text-center space-y-3 shadow-2xl">
        <div class="w-14 h-14 bg-red-500/15 border border-red-500/30 text-red-400 rounded-2xl flex items-center justify-center mx-auto">
          <i class="fas fa-exclamation-triangle text-xl"></i>
        </div>
        <h3 class="text-lg font-extrabold text-white">Lien de livraison invalide ou expiré</h3>
        <p class="text-xs text-slate-400 leading-relaxed">
          Ce lien de scanner n'est plus valide ou a expiré (validité de 12 heures). Demandez au vendeur de générer un nouveau lien depuis sa commande.
        </p>
      </div>

      <!-- Active Scanner State -->
      <template v-else>
        <!-- Camera Card -->
        <div class="bg-slate-900/90 border border-white/10 rounded-3xl p-4 shadow-2xl space-y-3">
          <div class="flex items-center justify-between px-1">
            <span class="inline-flex items-center gap-2 text-xs font-bold text-slate-200">
              <span class="w-2 h-2 rounded-full" :class="showScanner ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'"></span>
              {{ showScanner ? 'Caméra active' : 'Prêt à scanner' }}
            </span>
            <button
              type="button"
              @click="toggleScanner"
              class="px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5"
              :class="showScanner
                ? 'bg-white/10 hover:bg-white/15 text-slate-200 border border-white/15'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-950/50'"
            >
              <i class="fas" :class="showScanner ? 'fa-video-slash' : 'fa-camera'"></i>
              <span>{{ showScanner ? 'Arrêter' : 'Démarrer caméra' }}</span>
            </button>
          </div>

          <!-- Contained Viewfinder -->
          <div class="relative w-full aspect-square max-h-[280px] mx-auto rounded-2xl overflow-hidden bg-black border border-white/10">
            <div v-show="showScanner" id="runner-qr-reader" class="w-full h-full"></div>

            <div v-if="showScanner" class="absolute inset-0 pointer-events-none flex items-center justify-center p-6">
              <div class="relative w-full h-full max-w-[210px] max-h-[210px]">
                <div class="absolute top-0 left-0 w-9 h-9 border-t-4 border-l-4 border-emerald-400 rounded-tl-2xl"></div>
                <div class="absolute top-0 right-0 w-9 h-9 border-t-4 border-r-4 border-emerald-400 rounded-tr-2xl"></div>
                <div class="absolute bottom-0 left-0 w-9 h-9 border-b-4 border-l-4 border-emerald-400 rounded-bl-2xl"></div>
                <div class="absolute bottom-0 right-0 w-9 h-9 border-b-4 border-r-4 border-emerald-400 rounded-br-2xl"></div>
                <div class="absolute left-3 right-3 h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_12px_rgba(52,211,153,0.9)] animate-runner-scan"></div>
              </div>
            </div>

            <div v-else class="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center p-6 text-center">
              <div class="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mb-3">
                <i class="fas fa-qrcode text-emerald-400 text-2xl"></i>
              </div>
              <p class="text-xs text-slate-300 font-medium mb-3">Scannez le QR code du client à la remise du colis</p>
              <button
                type="button"
                @click="toggleScanner"
                class="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors shadow-lg shadow-emerald-950/60"
              >
                <i class="fas fa-camera mr-1.5"></i> Ouvrir la caméra
              </button>
            </div>
          </div>
        </div>

        <!-- Manual Code Card -->
        <div class="bg-slate-900/90 border border-white/10 rounded-3xl p-5 shadow-xl space-y-3">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center">
              <i class="fas fa-keyboard text-xs"></i>
            </div>
            <div>
              <label class="block text-xs font-bold text-white" for="token-input">Ou saisir le code manuellement</label>
              <p class="text-[11px] text-slate-400">Code affiché sur la commande du client</p>
            </div>
          </div>

          <div class="flex gap-2">
            <input
              id="token-input"
              v-model="manualToken"
              type="text"
              placeholder="Ex: A1B2C3D4E5"
              class="flex-1 bg-slate-950/80 border border-white/15 rounded-xl py-3 px-4 text-xs font-mono font-bold uppercase tracking-wider text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors"
            />
            <button
              type="button"
              @click="submitToken"
              :disabled="!manualToken.trim() || isValidating"
              class="px-5 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold uppercase tracking-wider shadow-md transition-all flex items-center gap-2"
            >
              <i v-if="isValidating" class="fas fa-circle-notch animate-spin"></i>
              <span>Valider</span>
            </button>
          </div>
        </div>

        <!-- Status Message -->
        <div v-if="statusMessage" class="p-4 rounded-2xl text-xs font-bold text-center flex items-center justify-center gap-2" :class="statusClass">
          <i class="fas text-sm" :class="statusIcon"></i>
          <span>{{ statusMessage }}</span>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed } from 'vue';
import { useRoute } from 'vue-router';
import axios from 'axios';
import { Html5Qrcode } from 'html5-qrcode';

const route = useRoute();

const sessionToken = ref('');
const storeName = ref('');
const expirationText = ref('');
const sessionError = ref(false);

const showScanner = ref(false);
const manualToken = ref('');
const isValidating = ref(false);

const statusMessage = ref('');
const statusType = ref<'success' | 'error' | ''>('');

const statusClass = computed(() => {
  if (statusType.value === 'success') return 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
  if (statusType.value === 'error') return 'bg-red-500/15 text-red-300 border border-red-500/30';
  return '';
});

const statusIcon = computed(() => {
  if (statusType.value === 'success') return 'fa-check-circle';
  if (statusType.value === 'error') return 'fa-exclamation-circle';
  return '';
});

let html5QrCode: Html5Qrcode | null = null;

// Base64URL decoder for client-side token info
const decodeToken = (token: string) => {
  try {
    const base64Url = token.split('.')[1];
    if (!base64Url) return null;
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(window.atob(base64).split('').map(function(c) {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
    }).join(''));
    return JSON.parse(jsonPayload);
  } catch (e) {
    return null;
  }
};

onMounted(() => {
  const token = (route.query.session || route.query.token) as string;
  if (!token) {
    sessionError.value = true;
    return;
  }

  sessionToken.value = token;
  const decoded = decodeToken(token);
  
  if (!decoded || decoded.type !== 'delivery_runner' || !decoded.exp) {
    sessionError.value = true;
    return;
  }

  // Check client-side expiration
  const isExpired = Date.now() >= decoded.exp * 1000;
  if (isExpired) {
    sessionError.value = true;
    return;
  }

  storeName.value = decoded.storeName || 'Boutique du vendeur';
  expirationText.value = new Date(decoded.exp * 1000).toLocaleString('fr-FR');
});

const toggleScanner = () => {
  showScanner.value = !showScanner.value;
  if (showScanner.value) {
    setTimeout(() => {
      startScanner();
    }, 100);
  } else {
    stopScanner();
  }
};

const startScanner = () => {
  html5QrCode = new Html5Qrcode("runner-qr-reader");
  html5QrCode.start(
    { facingMode: "environment" },
    {
      fps: 10,
      qrbox: { width: 250, height: 250 }
    },
    async (decodedText) => {
      console.log(`Scan livreur réussi : ${decodedText}`);
      stopScanner();
      showScanner.value = false;
      await validateToken(decodedText);
    },
    () => {}
  ).catch(err => {
    console.error("Démarrage caméra échoué", err);
    statusMessage.value = "Impossible d'accéder à la caméra.";
    statusType.value = 'error';
    showScanner.value = false;
  });
};

const stopScanner = () => {
  if (html5QrCode && html5QrCode.isScanning) {
    html5QrCode.stop().then(() => {
      html5QrCode = null;
    }).catch(err => {
      console.error("Arrêt caméra échoué", err);
    });
  }
};

const submitToken = async () => {
  if (!manualToken.value.trim()) return;
  await validateToken(manualToken.value.trim());
};

const validateToken = async (deliveryTokenValue: string) => {
  try {
    isValidating.value = true;
    statusMessage.value = '';
    statusType.value = '';

    // Utilisation d'un client axios propre pour cette page publique
    const backendUrl = import.meta.env.VITE_API_URL || (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1' ? '/api' : 'http://localhost:3001/api');
    
    const response = await axios.post(`${backendUrl}/delivery/runner-verify`, {
      sessionToken: sessionToken.value,
      deliveryToken: deliveryTokenValue
    });

    if (response.data && response.data.success) {
      statusMessage.value = `Commande validée et marquée comme livrée avec succès !`;
      statusType.value = 'success';
      manualToken.value = '';
    }
  } catch (error: any) {
    console.error("Validation failed", error);
    const msg = error.response?.data?.error || error.message || "Code ou session de livraison invalide.";
    statusMessage.value = `Erreur : ${msg}`;
    statusType.value = 'error';
  } finally {
    isValidating.value = false;
  }
};

onBeforeUnmount(() => {
  stopScanner();
});
</script>

<style scoped>
#runner-qr-reader :deep(video) {
  object-fit: cover !important;
  width: 100% !important;
  height: 100% !important;
}

@keyframes runner-scan {
  0% { top: 8%; opacity: 0; }
  12% { opacity: 1; }
  88% { opacity: 1; }
  100% { top: 92%; opacity: 0; }
}

.animate-runner-scan {
  animation: runner-scan 2.4s ease-in-out infinite;
}
</style>
