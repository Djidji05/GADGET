<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import api from '../../services/api';
import { useNotificationsStore } from '../../stores/notifications';
import { useUiStore } from '../../stores/ui';
import { useSSEStore } from '../../stores/sse';
import { Html5Qrcode } from 'html5-qrcode';
import QRCode from 'qrcode';

const router = useRouter();
const notificationsStore = useNotificationsStore();
const uiStore = useUiStore();
const sseStore = useSSEStore();

const store = ref<any>(null);
const loading = ref(true);
const imageError = ref(false);
const activeTab = ref('shop_qr'); // Default to Mon QR

// Scanner State
const scannerActive = ref(false);
const scanning = ref(false);
const scanResult = ref<any>(null);
const scanError = ref<string | null>(null);
const html5QrCode = ref<Html5Qrcode | null>(null);
const scannerId = "qr-reader";
const fileInput = ref<HTMLInputElement | null>(null);
const manualOrderId = ref('');
const manualCode = ref('');

const switchTab = async (tab: 'shop_qr' | 'scanner') => {
    if (activeTab.value === tab) return;
    if (tab === 'shop_qr' && scannerActive.value) {
        await stopScanner();
    }
    activeTab.value = tab;
    if (tab === 'scanner') {
        setTimeout(() => startScanner(), 350);
    }
};

const submitManualDeliveryCode = async () => {
    const token = manualCode.value.trim().toUpperCase();
    if (!token) {
        uiStore.showToast('Veuillez saisir le code de livraison client.', 'warning');
        return;
    }
    const payload = manualOrderId.value.trim()
        ? JSON.stringify({ orderId: manualOrderId.value.trim(), deliveryToken: token })
        : token;
    await onScanSuccess(payload);
    manualCode.value = '';
    manualOrderId.value = '';
};

const fetchStoreData = async () => {
    try {
        loading.value = true;
        const res = await api.get('/vendors/me');
        store.value = res.data;
    } catch (e) {
        console.error("Error fetching store data", e);
    } finally {
        loading.value = false;
    }
};

const storeUrl = computed(() => {
    if (!store.value) return '';
    const origin = window.location.origin;
    return `${origin}/store/${store.value.slug || store.value.id}`;
});

const qrImageUrl = ref('');

watch(storeUrl, async (url) => {
    if (!url) {
        qrImageUrl.value = '';
        return;
    }
    try {
        qrImageUrl.value = await QRCode.toDataURL(url, {
            width: 420,
            margin: 2,
            color: {
                dark: '#1e3a8a',
                light: '#ffffff'
            }
        });
    } catch (e) {
        console.error('QR generation failed', e);
    }
}, { immediate: true });

// Scanner Methods
const startScanner = async () => {
    if (scannerActive.value) return;
    
    scanResult.value = null;
    scanError.value = null;
    scannerActive.value = true;
    
    try {
        // Wait for DOM
        setTimeout(async () => {
            if (!html5QrCode.value) {
                html5QrCode.value = new Html5Qrcode(scannerId);
            }
            
            const config = { 
                fps: 10, 
                qrbox: { width: 250, height: 250 },
                aspectRatio: 1.0
            };
            
            await html5QrCode.value.start(
                { facingMode: "environment" }, 
                config, 
                onScanSuccess,
                onScanFailure
            );
        }, 300);
    } catch (err) {
        console.error("Failed to start scanner", err);
        scanError.value = "Impossible d'accéder à la caméra.";
        scannerActive.value = false;
    }
};

const stopScanner = async () => {
    if (!html5QrCode.value) {
        scannerActive.value = false;
        return;
    }
    try {
        if (html5QrCode.value.isScanning) {
            await html5QrCode.value.stop();
        }
        html5QrCode.value.clear();
    } catch (err) {
        console.error("Failed to stop scanner", err);
    } finally {
        html5QrCode.value = null;
        scannerActive.value = false;
    }
};

const handleFileUpload = async (event: Event) => {
    const target = event.target as HTMLInputElement;
    const files = target.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    if (!file) return;

    if (!html5QrCode.value) {
        html5QrCode.value = new Html5Qrcode(scannerId);
    }

    const scanner = html5QrCode.value;

    try {
        scanning.value = true;
        const decodedText = await scanner.scanFile(file, true);
        onScanSuccess(decodedText);
    } catch (err) {
        console.error("Error scanning file", err);
        scanResult.value = {
            success: false,
            message: "Aucun QR code valide trouvé dans cette image."
        };
    } finally {
        scanning.value = false;
    }
};

const onScanSuccess = async (decodedText: string) => {
    console.log("Scan Result:", decodedText);
    
    if (scannerActive.value) {
        await stopScanner();
    }
    
    try {
        scanning.value = true;
        
        const trimmed = (decodedText || '').trim();
        if (!trimmed) throw new Error("Format QR invalide");

        let payload: { orderId?: string | number; deliveryToken?: string } = {};
        if (trimmed.startsWith('{')) {
            try {
                const parsed = JSON.parse(trimmed);
                payload = {
                    orderId: parsed.orderId || parsed.order_id,
                    deliveryToken: parsed.deliveryToken || parsed.token
                };
            } catch {
                payload = { deliveryToken: trimmed };
            }
        } else if (trimmed.includes('/orders/')) {
            const urlObj = new URL(trimmed, window.location.origin);
            const parts = urlObj.pathname.split('/orders/');
            const parsedId = parts[1]?.split('/')[0];
            const tokenParam = urlObj.searchParams.get('token') || urlObj.searchParams.get('deliveryToken');
            payload = { orderId: parsedId, deliveryToken: tokenParam || trimmed };
        } else {
            payload = { deliveryToken: trimmed };
        }

        // Appeler le vrai endpoint Scan-to-Confirm (/api/delivery/verify-scan)
        const res = await api.post('/delivery/verify-scan', payload);
        const confirmedOrderId = res.data?.order?.id || res.data?.orderId || payload.orderId || '';
        
        scanResult.value = {
            success: true,
            orderId: confirmedOrderId,
            message: res.data?.message || "Livraison confirmée avec succès !"
        };
        
        notificationsStore.fetchNotifications(true);
        
    } catch (err: any) {
        console.error("Scan processing failed", err);
        scanResult.value = {
            success: false,
            message: err.response?.data?.error || err.response?.data?.message || "Erreur lors de la validation de la livraison."
        };
    } finally {
        scanning.value = false;
    }
};

const onScanFailure = (error: any) => {
    // Only log errors that aren't "no QR code found" noise
    // console.warn(`QR error = ${error}`);
};

const shareToWhatsApp = () => {
    const text = `Découvrez ma boutique sur Panyem ! 🚀 Voici le lien : ${storeUrl.value}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
};

const downloadQR = async () => {
    if (!qrImageUrl.value) {
        uiStore.showToast("QR Code non prêt", "warning");
        return;
    }
    try {
        const link = document.createElement('a');
        link.href = qrImageUrl.value;
        link.download = `Panyem-QR-${(store.value?.name || 'Boutique').replace(/\s+/g, '-')}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        uiStore.showToast("QR Code téléchargé !", "success");
    } catch (e) {
        console.error("Download failed", e);
        uiStore.showToast("Erreur lors du téléchargement", "error");
    }
};

const copyToClipboard = async () => {
    try {
        await navigator.clipboard.writeText(storeUrl.value);
        uiStore.showToast('Lien copié !', 'success');
    } catch (e) {
        console.error("Failed to copy", e);
    }
};

const route = useRoute();

watch(() => route.query.tab, (newTab) => {
    if (newTab === 'scanner') {
        switchTab('scanner');
    } else if (activeTab.value !== 'shop_qr') {
        switchTab('shop_qr');
    }
});

onMounted(() => {
    fetchStoreData();
    notificationsStore.fetchNotifications(true);
    
    // Hide main seller bottom nav while on this page to avoid redundancy
    uiStore.isSellerNavVisible = false;

    // Direct access to scanner via query param
    if (route.query.tab === 'scanner') {
        activeTab.value = 'scanner';
        // Small delay to ensure DOM is ready for scanner
        setTimeout(() => {
            startScanner();
        }, 500);
    }
});

onUnmounted(() => {
    if (scannerActive.value) {
        stopScanner();
    }
    // Always restore bottom nav when leaving the page
    uiStore.isSellerNavVisible = true;
});
</script>

<template>
  <div
    class="min-h-screen font-sans relative overflow-y-auto transition-colors duration-300 pb-10"
    :class="activeTab === 'scanner' ? 'bg-slate-950 text-white' : 'bg-gradient-to-b from-slate-50 to-blue-50/40 text-gray-900'"
  >
    <!-- Subtle ambient glow in scanner mode -->
    <div v-if="activeTab === 'scanner'" class="pointer-events-none fixed inset-0 overflow-hidden z-0">
      <div class="absolute -top-24 left-1/2 -translate-x-1/2 w-[420px] h-[420px] rounded-full bg-emerald-500/10 blur-3xl"></div>
      <div class="absolute bottom-0 right-0 w-[300px] h-[300px] rounded-full bg-blue-600/10 blur-3xl"></div>
    </div>

    <div class="relative z-10 max-w-md mx-auto flex flex-col min-h-screen px-4">
      <!-- HEADER -->
      <header class="pt-5 pb-4 flex items-center justify-between">
        <button
          type="button"
          @click="router.push('/seller/dashboard')"
          class="w-10 h-10 flex items-center justify-center rounded-2xl border active:scale-95 transition-all"
          :class="activeTab === 'scanner'
            ? 'bg-white/10 border-white/15 text-white hover:bg-white/15'
            : 'bg-white border-gray-200 text-gray-800 shadow-sm hover:bg-gray-50'"
          aria-label="Retour"
        >
          <i class="fas fa-arrow-left text-sm"></i>
        </button>

        <div class="text-center">
          <h1 class="text-base font-extrabold tracking-tight" :class="activeTab === 'scanner' ? 'text-white' : 'text-gray-900'">
            {{ activeTab === 'scanner' ? 'Scanner de Livraison' : 'Mon QR Boutique' }}
          </h1>
          <p v-if="store?.name" class="text-[11px] font-medium" :class="activeTab === 'scanner' ? 'text-slate-400' : 'text-gray-500'">
            {{ store.name }}
          </p>
        </div>

        <div class="w-10"></div>
      </header>

      <!-- TAB SWITCHER -->
      <div class="mb-5 flex justify-center">
        <div
          class="w-full grid grid-cols-2 p-1 rounded-2xl border"
          :class="activeTab === 'scanner' ? 'bg-slate-900/90 border-white/10' : 'bg-white border-gray-200 shadow-sm'"
        >
          <button
            type="button"
            @click="switchTab('shop_qr')"
            class="py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5"
            :class="activeTab === 'shop_qr'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-600/25'
              : (activeTab === 'scanner' ? 'text-slate-400 hover:text-white' : 'text-gray-600 hover:text-gray-900')"
          >
            <i class="fas fa-store text-xs"></i>
            <span>QR Boutique</span>
          </button>
          <button
            type="button"
            @click="switchTab('scanner')"
            class="py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5"
            :class="activeTab === 'scanner'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/25'
              : 'text-gray-600 hover:text-gray-900'"
          >
            <i class="fas fa-qrcode text-xs"></i>
            <span>Scanner Livraison</span>
          </button>
        </div>
      </div>

      <!-- SCANNER TAB CONTENT -->
      <div v-if="activeTab === 'scanner'" class="flex-1 flex flex-col gap-5 animate-in fade-in">
        <!-- Camera Viewport Card -->
        <div class="bg-slate-900/90 border border-white/10 rounded-3xl p-4 shadow-2xl">
          <div class="flex items-center justify-between mb-3 px-1">
            <span class="inline-flex items-center gap-2 text-xs font-bold text-slate-200">
              <span class="w-2 h-2 rounded-full" :class="scannerActive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'"></span>
              {{ scannerActive ? 'Caméra active' : 'Caméra en pause' }}
            </span>
            <button
              type="button"
              @click="scannerActive ? stopScanner() : startScanner()"
              class="text-[11px] font-bold px-3 py-1 rounded-lg border transition-colors"
              :class="scannerActive
                ? 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10'
                : 'bg-emerald-600 border-emerald-500 text-white hover:bg-emerald-700'"
            >
              <i class="fas mr-1" :class="scannerActive ? 'fa-pause' : 'fa-play'"></i>
              {{ scannerActive ? 'Pause' : 'Démarrer' }}
            </button>
          </div>

          <!-- Contained Camera Frame -->
          <div class="relative w-full aspect-square max-h-[300px] mx-auto rounded-2xl overflow-hidden bg-black border border-white/10">
            <div id="qr-reader" class="w-full h-full"></div>

            <!-- Viewfinder Overlay -->
            <div class="absolute inset-0 pointer-events-none flex items-center justify-center p-6">
              <div class="relative w-full h-full max-w-[220px] max-h-[220px]">
                <div class="absolute top-0 left-0 w-9 h-9 border-t-4 border-l-4 border-emerald-400 rounded-tl-2xl"></div>
                <div class="absolute top-0 right-0 w-9 h-9 border-t-4 border-r-4 border-emerald-400 rounded-tr-2xl"></div>
                <div class="absolute bottom-0 left-0 w-9 h-9 border-b-4 border-l-4 border-emerald-400 rounded-bl-2xl"></div>
                <div class="absolute bottom-0 right-0 w-9 h-9 border-b-4 border-r-4 border-emerald-400 rounded-br-2xl"></div>
                <div
                  v-if="scannerActive"
                  class="absolute left-3 right-3 h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_12px_rgba(52,211,153,0.9)] animate-scan-line"
                ></div>
              </div>
            </div>

            <!-- Placeholder when camera stopped -->
            <div v-if="!scannerActive" class="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center p-6 text-center">
              <div class="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mb-3">
                <i class="fas fa-camera text-slate-400 text-xl"></i>
              </div>
              <p class="text-xs font-semibold text-slate-300 mb-3">Scannez le QR code affiché par le client</p>
              <button
                type="button"
                @click="startScanner"
                class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors shadow-lg shadow-emerald-900/40"
              >
                <i class="fas fa-video mr-1.5"></i> Activer la caméra
              </button>
            </div>
          </div>

          <!-- Camera Error Alert -->
          <div v-if="scanError" class="mt-3 p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs font-medium flex items-center gap-2">
            <i class="fas fa-exclamation-triangle text-amber-400"></i>
            <span>{{ scanError }}</span>
          </div>

          <!-- Upload Image Action -->
          <div class="mt-3 flex items-center justify-between gap-2">
            <p class="text-[11px] text-slate-400">Placez le QR client dans le cadre vert.</p>
            <button
              type="button"
              @click="fileInput?.click()"
              class="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-bold text-white transition-colors"
            >
              <i class="fas fa-image text-emerald-400"></i>
              <span>Importer QR</span>
            </button>
            <input type="file" ref="fileInput" class="hidden" accept="image/*" @change="handleFileUpload" />
          </div>
        </div>

        <!-- Manual Code Fallback Card -->
        <form
          @submit.prevent="submitManualDeliveryCode"
          class="bg-slate-900/90 border border-white/10 rounded-3xl p-5 shadow-xl space-y-3"
        >
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center">
              <i class="fas fa-keyboard text-xs"></i>
            </div>
            <div>
              <h3 class="text-xs font-bold text-white">Saisie manuelle du code</h3>
              <p class="text-[11px] text-slate-400">Si la caméra est indisponible ou floue</p>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2">
            <input
              v-model="manualOrderId"
              type="text"
              placeholder="N° Cmd (opt.)"
              class="col-span-1 bg-slate-950/80 border border-white/15 text-white placeholder-slate-500 rounded-xl px-3 py-2.5 text-xs font-semibold focus:outline-none focus:border-emerald-500 transition-colors"
            />
            <input
              v-model="manualCode"
              type="text"
              placeholder="Code client (ex: A1B2C3D4)"
              class="col-span-2 bg-slate-950/80 border border-white/15 text-white placeholder-slate-500 rounded-xl px-3 py-2.5 text-xs font-mono font-bold uppercase tracking-wider focus:outline-none focus:border-emerald-500 transition-colors"
              required
            />
          </div>

          <button
            type="submit"
            :disabled="!manualCode.trim() || scanning"
            class="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold uppercase tracking-wider transition-all active:scale-[0.98] shadow-lg shadow-emerald-950/50 flex items-center justify-center gap-2"
          >
            <i class="fas fa-check-circle"></i>
            <span>Confirmer la livraison</span>
          </button>
        </form>
      </div>

      <!-- SHOP QR TAB CONTENT -->
      <div v-else class="flex-1 flex flex-col items-center pt-2 animate-in fade-in">
        <div v-if="store" class="w-full bg-white rounded-3xl overflow-hidden shadow-xl shadow-slate-200/60 border border-gray-100">
          <div class="p-7 pb-4 flex flex-col items-center">
            <div class="p-4 bg-white rounded-2xl border-2 border-blue-50 shadow-inner mb-5">
              <img :src="qrImageUrl" alt="QR Code Boutique" class="w-[210px] h-[210px] object-contain" />
            </div>
            <h3 class="text-lg font-black text-gray-900 tracking-tight uppercase text-center">{{ store.name }}</h3>
            <p class="text-gray-500 font-semibold text-xs mt-1 mb-2">{{ store.phone || 'Boutique Panyem' }}</p>
            <button
              type="button"
              @click="copyToClipboard"
              class="mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold hover:bg-blue-100 transition-colors"
            >
              <i class="fas fa-copy text-[10px]"></i> Copier le lien boutique
            </button>
          </div>

          <!-- Ticket Divider -->
          <div class="relative py-2 flex items-center">
            <div class="absolute left-0 -translate-x-1/2 w-7 h-7 rounded-full bg-slate-50 border-r border-gray-100"></div>
            <div class="flex-1 border-t-2 border-dashed border-gray-100"></div>
            <div class="absolute right-0 translate-x-1/2 w-7 h-7 rounded-full bg-slate-50 border-l border-gray-100"></div>
          </div>

          <!-- Actions -->
          <div class="px-6 py-5 grid grid-cols-2 gap-3">
            <button
              type="button"
              @click="shareToWhatsApp"
              class="py-3 px-4 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs flex items-center justify-center gap-2 transition-colors"
            >
              <i class="fab fa-whatsapp text-base"></i>
              <span>Partager</span>
            </button>
            <button
              type="button"
              @click="downloadQR"
              class="py-3 px-4 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center gap-2 transition-colors"
            >
              <i class="fas fa-download text-sm"></i>
              <span>Télécharger</span>
            </button>
          </div>
        </div>

        <div v-if="loading" class="w-full bg-white animate-pulse rounded-3xl h-[440px]"></div>
      </div>
    </div>

    <!-- Verification Loading Overlay -->
    <div v-if="scanning" class="fixed inset-0 bg-slate-950/85 backdrop-blur-md z-[100] flex flex-col items-center justify-center p-8 text-center">
      <div class="w-12 h-12 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mb-5"></div>
      <h4 class="text-white font-black text-lg tracking-tight">Validation en cours...</h4>
      <p class="text-slate-400 text-xs mt-1">Vérification du code de livraison</p>
    </div>

    <!-- Result Modal Overlay -->
    <div v-if="scanResult" class="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-[110] flex items-center justify-center p-5 animate-in fade-in">
      <div class="w-full max-w-sm bg-white rounded-3xl p-7 text-center shadow-2xl animate-in zoom-in">
        <div
          class="w-18 h-18 w-[72px] h-[72px] rounded-2xl flex items-center justify-center mx-auto mb-5 shadow-lg"
          :class="scanResult.success ? 'bg-emerald-500 text-white shadow-emerald-200' : 'bg-red-500 text-white shadow-red-200'"
        >
          <i class="fas text-3xl" :class="scanResult.success ? 'fa-check' : 'fa-times'"></i>
        </div>
        <h4 class="text-gray-900 font-black text-xl tracking-tight mb-2">
          {{ scanResult.success ? 'Livraison confirmée !' : 'Validation refusée' }}
        </h4>
        <p class="text-gray-600 font-medium text-sm leading-relaxed mb-6">{{ scanResult.message }}</p>

        <div class="space-y-2.5">
          <button
            v-if="scanResult.success && scanResult.orderId"
            type="button"
            @click="router.push(`/seller/orders/${scanResult.orderId}`)"
            class="w-full py-3.5 rounded-xl bg-gray-900 hover:bg-black text-white font-bold text-xs uppercase tracking-wider transition-all"
          >
            Voir la commande #{{ scanResult.orderId }}
          </button>
          <button
            type="button"
            @click="scanResult = null; startScanner()"
            class="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs uppercase tracking-wider shadow-md transition-all"
          >
            {{ scanResult.success ? 'Scanner une autre livraison' : 'Réessayer' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Outfit:wght@100..900&display=swap');

.font-sans {
    font-family: 'Outfit', sans-serif;
}

#qr-reader {
    background: black !important;
}

#qr-reader :deep(video) {
    object-fit: cover !important;
    width: 100% !important;
    height: 100% !important;
}

#qr-reader :deep(canvas) {
    display: none !important;
}

/* Hide library's internal UI */
#qr-reader__dashboard, #qr-reader__header_message, #qr-reader__status_span {
    display: none !important;
}

/* Animations */
@keyframes scan-line {
    0% { top: 10%; opacity: 0; }
    10% { opacity: 1; }
    90% { opacity: 1; }
    100% { top: 90%; opacity: 0; }
}
.animate-scan-line {
    animation: scan-line 2.5s ease-in-out infinite;
}

.animate-in { animation-duration: 0.6s; animation-fill-mode: both; }
.fade-in { animation-name: fadeIn; }
.zoom-in { animation-name: zoomIn; }

@keyframes fadeIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
@keyframes zoomIn { from { transform: scale(0.95); opacity: 0; } to { transform: scale(1); opacity: 1; } }
</style>
