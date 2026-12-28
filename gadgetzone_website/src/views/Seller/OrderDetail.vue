<template>
  <div class="w-full md:pt-4 pb-12">
    <div class="flex flex-col md:flex-row gap-6 md:items-start">
      <!-- Sidebar (Desktop Only) -->
      <SellerSidebar />

      <!-- Main Content Area -->
      <div class="flex-1 min-h-screen bg-gray-50 rounded-3xl overflow-hidden shadow-sm md:shadow-md md:mx-0 pb-40 md:pb-28 relative">


    <!-- Top Navigation (Mobile only — desktop uses global navbar) -->
    <div class="md:hidden bg-white sticky top-0 z-30 px-4 py-2 shadow-sm border-b border-gray-100 flex items-center gap-3">
        <button @click="router.back()" class="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100">
            <i class="fas fa-arrow-left text-gray-600"></i>
        </button>
        <div class="flex-1">
            <h1 class="text-lg font-bold text-gray-900" v-if="order">Commande #{{ order.order_number }}</h1>
            <div v-else class="h-6 w-32 bg-gray-200 rounded animate-pulse"></div>
        </div>
    </div>

    <!-- Desktop Back Button -->
    <div class="hidden md:flex items-center gap-3 mb-6">
        <button @click="router.back()" class="w-9 h-9 flex items-center justify-center rounded-xl bg-white border border-slate-200 hover:bg-slate-50 transition-colors shadow-sm">
            <i class="fas fa-arrow-left text-slate-600 text-sm"></i>
        </button>
        <div>
            <h1 class="text-2xl font-black text-slate-800 tracking-tight" v-if="order">Commande #{{ order.order_number }}</h1>
            <div v-else class="h-7 w-48 bg-slate-200 rounded-lg animate-pulse"></div>
        </div>
    </div>


    <div v-if="loading" class="flex flex-col items-center justify-center py-20">
        <div class="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-900 mb-4"></div>
        <p class="text-gray-500">Chargement des détails...</p>
    </div>

    <div v-else-if="!order" class="p-8 text-center text-gray-500">
        <p>Commande introuvable.</p>
        <button @click="router.back()" class="mt-4 text-blue-600 font-bold">Retour aux commandes</button>
    </div>

    <div v-else class="p-4 space-y-4">
        <!-- Status Card -->
        <div class="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 flex justify-between items-center">
            <div>
                <p class="text-xs text-gray-400 font-bold uppercase tracking-wider mb-1">Statut Actuel</p>
                <div class="flex items-center gap-2">
                     <span class="w-2.5 h-2.5 rounded-full"
                        :class="{
                            'bg-orange-500': order.status === 'pending',
                            'bg-blue-600': order.status === 'confirmed',
                            'bg-purple-600': order.status === 'shipped',
                            'bg-green-600': order.status === 'delivered',
                            'bg-red-500': order.status === 'cancelled'
                        }"></span>
                    <span class="font-bold text-gray-900 capitalize text-lg">
                        {{ 
                            order.status === 'pending' ? 'En attente' : 
                            order.status === 'partially_paid' ? 'Paiement Incomplet' : 
                            order.status === 'confirmed' ? 'Confirmé' : 
                            order.status === 'processing' ? 'En préparation' : 
                            order.status === 'shipped' ? 'Expédié' : 
                            order.status === 'delivered' ? 'Livré' : 
                            (order.status === 'cancelled' ? 'Annulé' : 'Inconnu') 
                        }}
                    </span>
                </div>
            </div>
            <div class="text-right text-xs text-gray-400">
                <p>Commandé: {{ formatDate(order.created_at) }}</p>
                <p v-if="order.status === 'delivered' && order.delivered_at" class="text-green-600 mt-1 font-medium">
                    Livré: {{ formatDate(order.delivered_at) }}
                </p>
            </div>
        </div>

        <!-- Delivery Info -->
        <div class="bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
            <h3 class="font-bold text-gray-900 mb-4 flex items-center gap-2">
                <i class="fas fa-map-marker-alt text-blue-900"></i> Livraison
            </h3>
            
            <div class="space-y-4">
                <div class="flex gap-3">
                    <div class="w-10 h-10 rounded-full bg-gray-50 flex items-center justify-center flex-shrink-0">
                        <i class="fas fa-user text-gray-400"></i>
                    </div>
                    <div class="flex-1">
                        <p class="text-xs text-gray-400 uppercase font-bold">Client</p>
                        <p class="font-medium text-gray-900">{{ order.user?.name || 'Client Invité' }}</p>
                        <div class="flex flex-wrap items-center gap-2 mt-2" v-if="clientPhone">
                            <a :href="`tel:${clientPhone}`" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 text-xs font-bold hover:bg-blue-100 transition-colors">
                                <i class="fas fa-phone-alt text-[11px]"></i> {{ clientPhone }}
                            </a>
                            <a :href="whatsappClientUrl" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold hover:bg-emerald-100 transition-colors">
                                <i class="fab fa-whatsapp text-sm"></i> WhatsApp Client
                            </a>
                        </div>
                    </div>
                </div>

                <div class="flex gap-3">
                    <div class="w-10 h-10 rounded-full bg-gray-50 flex items-center justify-center flex-shrink-0">
                        <i class="fas fa-truck text-gray-400"></i>
                    </div>
                    <div>
                        <p class="text-xs text-gray-400 uppercase font-bold">Adresse</p>
                        <p class="font-medium text-gray-900 text-sm leading-relaxed">
                            {{ formattedAddress }}
                        </p>
                        
                        <!-- Reference Point (Phase GPS) -->
                        <div v-if="order.reference_point" class="mt-3 p-3 bg-blue-50 border border-blue-100 rounded-xl">
                            <p class="text-[10px] text-blue-500 font-bold uppercase mb-1">Point de repère</p>
                            <p class="text-xs text-blue-900 font-medium">{{ order.reference_point }}</p>
                        </div>

                        <!-- GPS Button (Phase GPS) -->
                        <div v-if="order.shipping_coordinates" class="mt-3">
                            <a 
                                :href="`https://www.google.com/maps/search/?api=1&query=${order.shipping_coordinates.lat},${order.shipping_coordinates.lng}`" 
                                target="_blank"
                                rel="noopener noreferrer"
                                class="flex items-center justify-center gap-2 w-full py-2.5 bg-green-600 text-white rounded-xl text-xs font-bold shadow-sm hover:bg-green-700 transition-all"
                            >
                                <i class="fas fa-location-arrow"></i>
                                Ouvrir dans Google Maps
                            </a>
                        </div>

                        <!-- Actions Livreur & Bon de Livraison -->
                        <div class="mt-3 flex flex-wrap gap-2 print:hidden">
                            <button
                                type="button"
                                @click="printDeliverySlip"
                                class="flex-1 py-2 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                            >
                                <i class="fas fa-print"></i> Bon de livraison
                            </button>
                            <button
                                v-if="['confirmed', 'processing', 'shipped'].includes((order.status || '').toLowerCase())"
                                type="button"
                                @click="shareDeliveryLink"
                                :disabled="sharingDriverLink"
                                class="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                            >
                                <i class="fab fa-whatsapp"></i>
                                {{ sharingDriverLink ? 'Création...' : 'Lien Livreur (12h)' }}
                            </button>
                        </div>
                    </div>
                </div>

                <!-- Assignation Livreur & Étape de suivi -->
                <div v-if="['confirmed', 'processing', 'shipped'].includes((order.status || '').toLowerCase())" class="pt-4 border-t border-gray-100 print:hidden">
                    <p class="text-xs font-bold text-gray-700 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                        <i class="fas fa-motorcycle text-blue-600"></i> Suivi & Livreur assigné
                    </p>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-2.5">
                        <input v-model="carrierForm.carrier_name" type="text" placeholder="Nom du livreur (ex: Jean Moto)" class="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800" />
                        <input v-model="carrierForm.carrier_phone" type="text" placeholder="Tél. livreur (ex: +509...)" class="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800" />
                    </div>
                    <div class="flex gap-2">
                        <input v-model="carrierForm.note" type="text" placeholder="Note de suivi (ex: Colis parti vers Delmas)" class="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800" />
                        <button type="button" @click="saveTrackingInfo" :disabled="savingTracking" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50">
                            {{ savingTracking ? '...' : 'Envoyer' }}
                        </button>
                    </div>
                </div>
            </div>
        </div>

        <!-- Payment Summary Badge -->
        <div class="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div class="flex items-center gap-2">
                <i class="fas fa-wallet text-blue-600"></i>
                <span class="font-bold text-gray-700">Paiement :</span>
                <span class="font-semibold text-gray-900">{{ formattedPaymentMethod }}</span>
            </div>
            <div>
                <span class="text-gray-500">Payé : </span>
                <span class="font-bold" :class="Number(order.total_paid || 0) >= Number(order.total_amount || 0) - 0.01 ? 'text-emerald-600' : 'text-amber-600'">
                    {{ formatPrice(Number(order.total_paid || 0)) }} / {{ formatPrice(Number(order.total_amount || orderTotal)) }} HTG
                </span>
            </div>
        </div>

        <!-- Order Items -->
        <div class="bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
            <h3 class="font-bold text-gray-900 mb-4 flex items-center gap-2">
                <i class="fas fa-box text-blue-900"></i> Articles ({{ order.items?.length || 0 }})
            </h3>

            <div class="space-y-4 divide-y divide-gray-50">
                <div v-for="item in order.items" :key="item.id" class="pt-4 first:pt-0 flex gap-4">
                    <div class="w-16 h-16 rounded-xl bg-gray-50 border border-gray-100 p-1 flex-shrink-0">
                        <img alt="" :src="item.product?.image_url" class="w-full h-full object-cover rounded-lg mix-blend-multiply" />
                    </div>
                    <div class="flex-1">
                        <div class="flex items-start justify-between gap-2">
                            <p class="font-bold text-gray-900 text-sm line-clamp-2">{{ item.product?.name }}</p>
                            <span class="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-black text-xs whitespace-nowrap">Qté : x{{ item.quantity || 1 }}</span>
                        </div>
                        <div v-if="(item.selected_options || item.selectedOptions)?.color || (item.selected_options || item.selectedOptions)?.size" class="flex flex-wrap gap-1.5 mt-1.5">
                            <span v-if="(item.selected_options || item.selectedOptions)?.color" class="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[11px] font-bold border border-indigo-100">
                                <i class="fas fa-palette mr-1 text-[10px]"></i> Couleur : {{ (item.selected_options || item.selectedOptions).color }}
                            </span>
                            <span v-if="(item.selected_options || item.selectedOptions)?.size" class="inline-flex items-center px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 text-[11px] font-bold border border-purple-100">
                                <i class="fas fa-ruler mr-1 text-[10px]"></i> Taille : {{ (item.selected_options || item.selectedOptions).size }}
                            </span>
                        </div>
                        <div class="flex justify-between items-end mt-2">
                            <div class="text-xs text-gray-400">
                                <span class="line-through">{{ formatPrice(item.price * item.quantity) }}</span>
                                <span class="ml-2 text-red-500 font-bold">-{{ effectiveCommissionRate }}%</span>
                            </div>
                            <div class="text-right">
                                <p class="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Gain Net</p>
                                <p class="font-black text-blue-900 text-lg">
                                    {{ formatPrice((item.price * item.quantity) * (1 - effectiveCommissionRate / 100)) }} 
                                    <span class="text-xs opacity-60">HTG</span>
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Totals -->
            <div class="mt-6 pt-4 border-t border-gray-100 space-y-3">
                <div class="flex justify-between text-sm">
                    <span class="text-gray-500 font-medium">Prix d'origine (Total Brut)</span>
                    <span class="font-bold text-gray-900">{{ formatPrice(orderTotal) }} HTG</span>
                </div>
                <div class="flex justify-between text-sm">
                    <span class="text-gray-500 font-medium whitespace-nowrap">Commission ({{ effectiveCommissionRate }}%)</span>
                    <span class="font-bold text-red-500">- {{ formatPrice(Math.max(0, orderTotal - netSellerTotal)) }} HTG</span>
                </div>
                <div class="flex justify-between items-center text-xl font-black pt-4 border-t border-gray-100 mt-2">
                    <span class="text-gray-900">Gain Net</span>
                    <div class="text-right">
                        <span class="text-blue-600 block leading-none">{{ formatPrice(netSellerTotal) }} <span class="text-xs opacity-60">HTG</span></span>
                        <span class="text-[10px] text-emerald-500 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-100 uppercase tracking-tighter mt-1 inline-block">Vérification Terminée</span>
                    </div>
                </div>
            </div>
        </div>



    <!-- Order History Timeline -->
    <div class="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 mt-6">
        <h3 class="font-bold text-gray-900 mb-4 flex items-center gap-2">
            <i class="fas fa-history text-blue-900"></i> Historique
        </h3>
        
        <div class="relative pl-4 border-l-2 border-gray-100 space-y-6">
            <!-- Timeline Items -->
            <template v-if="order && order.logs && order.logs.length > 0">
                <div v-for="log in order.logs" :key="log.id" class="relative">
                    <div class="absolute -left-[21px] top-1 h-3 w-3 rounded-full border-2 border-white" 
                            :class="getLogColor(log.new_status)"></div>
                    
                    <div class="text-sm">
                        <p class="font-bold text-gray-900 capitalize">
                            {{ getStatusText(log.new_status) }}
                        </p>
                        <p class="text-xs text-gray-500 mb-1">
                            {{ formatDate(log.created_at) }}
                        </p>
                        <p class="text-xs text-gray-600">
                            Par: <span class="font-semibold">{{ log.actor?.name || 'Système' }}</span>
                        </p>
                    </div>
                </div>
            </template>

            <!-- Fallback Dates if no logs (Legacy/System) -->
            <div v-else class="space-y-6">
                    <div v-if="order.created_at" class="relative">
                    <div class="absolute -left-[21px] top-1 h-3 w-3 rounded-full bg-gray-400 border-2 border-white"></div>
                    <div class="text-sm">
                        <p class="font-bold text-gray-900">Création</p>
                        <p class="text-xs text-gray-500">{{ formatDate(order.created_at) }}</p>
                    </div>
                </div>
                <div v-if="order.confirmed_at" class="relative">
                    <div class="absolute -left-[21px] top-1 h-3 w-3 rounded-full bg-blue-500 border-2 border-white"></div>
                    <div class="text-sm">
                        <p class="font-bold text-gray-900">Confirmée</p>
                        <p class="text-xs text-gray-500">{{ formatDate(order.confirmed_at) }}</p>
                    </div>
                </div>
                <div v-if="order.shipped_at" class="relative">
                    <div class="absolute -left-[21px] top-1 h-3 w-3 rounded-full bg-purple-500 border-2 border-white"></div>
                    <div class="text-sm">
                        <p class="font-bold text-gray-900">Expédiée</p>
                        <p class="text-xs text-gray-500">{{ formatDate(order.shipped_at) }}</p>
                    </div>
                </div>
                <div v-if="order.delivered_at" class="relative">
                    <div class="absolute -left-[21px] top-1 h-3 w-3 rounded-full bg-green-500 border-2 border-white"></div>
                    <div class="text-sm">
                        <p class="font-bold text-gray-900">Livrée</p>
                        <p class="text-xs text-gray-500">{{ formatDate(order.delivered_at) }}</p>
                    </div>
                </div>
            </div>
        </div>
    </div>
    </div>

    <!-- Fixed Bottom Actions -->
    <div v-if="order" class="fixed md:absolute bottom-0 left-0 right-0 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t border-gray-100 shadow-[0_-5px_20px_rgba(0,0,0,0.05)] z-50 flex gap-3 print:hidden">
        
        <template v-if="order.status && (order.status.toLowerCase() === 'pending' || order.status.toLowerCase() === 'payment_pending')">
            <div class="flex-1 py-3 px-3 rounded-xl bg-amber-50 text-amber-700 font-semibold text-xs flex items-center justify-center border border-amber-100">
                <i class="fas fa-clock mr-2"></i> En attente de paiement client
            </div>
            <button @click="updateStatus('cancelled')" class="px-5 py-3.5 rounded-xl bg-red-50 text-red-600 font-bold text-sm hover:bg-red-100 transition-colors">
                Annuler
            </button>
        </template>
        
        <template v-else-if="order.status.toLowerCase() === 'partially_paid'">
            <div class="w-full text-center py-3 bg-red-50 text-red-700 rounded-2xl font-bold text-sm border border-red-100">
                <i class="fas fa-exclamation-triangle mr-2"></i> Paiement Incomplet - NE PAS EXPÉDIER
            </div>
        </template>

        <template v-else-if="order.status.toLowerCase() === 'confirmed'">
             <button @click="updateStatus('processing')" class="w-full py-3.5 rounded-xl bg-indigo-600 text-white font-bold text-sm shadow-lg shadow-indigo-200 active:scale-[0.98] transition-all flex items-center justify-center gap-2">
                <i class="fas fa-boxes"></i> Préparer commande
            </button>
        </template>

        <template v-else-if="order.status.toLowerCase() === 'processing'">
             <button @click="updateStatus('shipped')" class="w-full py-3.5 rounded-xl bg-purple-600 text-white font-bold text-sm shadow-lg shadow-purple-200 active:scale-[0.98] transition-all flex items-center justify-center gap-2">
                <i class="fas fa-shipping-fast"></i> Expédier
            </button>
        </template>

        <template v-else-if="order.status.toLowerCase() === 'shipped'">
             <router-link to="/seller/my-qr?tab=scanner" class="w-full py-3.5 rounded-xl bg-green-600 text-white font-bold text-sm shadow-lg shadow-green-200 active:scale-[0.98] transition-all flex items-center justify-center gap-2">
                <i class="fas fa-qrcode"></i> Scanner le QR client pour livrer
            </router-link>
        </template>
        
        <div v-else-if="order.status.toLowerCase() === 'delivered'" class="w-full text-center py-3 bg-green-50 text-green-700 rounded-2xl font-bold text-sm border border-green-100">
            <i class="fas fa-check-circle mr-2"></i> Commande terminée et livrée
        </div>
        <div v-else-if="order.status.toLowerCase() === 'cancelled'" class="w-full text-center py-3 bg-red-50 text-red-700 rounded-2xl font-bold text-sm border border-red-100">
            <i class="fas fa-times-circle mr-2"></i> Commande annulée
        </div>
        <div v-else class="w-full text-center text-gray-400 text-xs">
            Statut: {{ order.status }}
        </div>

    </div>

    </div> <!-- Close Main Content Flex-1 -->
  </div> <!-- Close Flex Row -->
</div> <!-- Close Container -->
</template>

<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '@/services/api';
import SellerSidebar from '@/components/seller/SellerSidebar.vue';
import { useUiStore } from '@/stores/ui';

const route = useRoute();
const router = useRouter();
const uiStore = useUiStore();
const loading = ref(true);
const order = ref<any>(null);

const fetchOrder = async () => {
    loading.value = true;
    try {
        const id = route.params.id;
        // Assuming we have an endpoint for single order details. 
        // If not, we might need to fetch all and find, OR implement the endpoint.
        // Based on typical REST patterns, /vendors/me/orders/:id shoudl exist or be created.
        // For now I will try to fetch it.
        console.log("Fetching order", id);
        const res = await api.get(`/vendors/me/orders/${id}`);
        console.log("Direct fetch result:", res.data);
        if (res.data && res.data.id) {
            order.value = res.data;
        } else {
            throw new Error("Empty data");
        }
    } catch (e) {
        console.error("Failed to load order directly", e);
        // Fallback: try to find in list
        try {
            console.log("Attempting fallback fetch...");
            const allRes = await api.get('/vendors/me/orders', { params: { limit: 100 } });
            console.log("Fallback list:", allRes.data.orders);
            const found = allRes.data.orders.find((o: any) => String(o.id) === String(route.params.id));
            if (found) {
                console.log("Found in fallback:", found);
                order.value = found;
            } else {
                console.warn("Not found in fallback list");
            }
        } catch (err) {
            console.error("Fallback fetch failed", err);
        }
    } finally {
        loading.value = false;
    }
};

const orderTotal = computed(() => {
    if (!order.value || !order.value.items) return 0;
    return order.value.items.reduce((acc: number, item: any) => acc + (item.price * item.quantity), 0);
});

const effectiveCommissionRate = computed(() => {
    if (order.value?.seller_commission_rate !== undefined && order.value?.seller_commission_rate !== null) {
        return Number(order.value.seller_commission_rate);
    }
    return Number(order.value?.items?.[0]?.product?.category?.commission_rate ?? 5);
});

const netSellerTotal = computed(() => {
    if (order.value?.seller_net_amount !== undefined && order.value?.seller_net_amount !== null && Number(order.value.seller_net_amount) > 0) {
        return Number(order.value.seller_net_amount);
    }
    return Math.round(orderTotal.value * (1 - effectiveCommissionRate.value / 100));
});

const formattedPaymentMethod = computed(() => {
    const raw = order.value?.payment_method;
    if (!raw) return 'Non spécifié';
    if (typeof raw === 'string' && raw.startsWith('{')) {
        try {
            const parsed = JSON.parse(raw);
            return parsed.type || parsed.method || parsed.name || raw;
        } catch {
            return raw;
        }
    }
    return typeof raw === 'object' ? (raw.type || raw.method || 'Paiement') : String(raw);
});

const whatsappClientUrl = computed(() => {
    const digits = (clientPhone.value || '').replace(/[^\d]/g, '');
    const cleanPhone = digits.length === 8 ? `509${digits}` : digits;
    const msg = `Bonjour ${order.value?.user?.name || ''}, concernant votre commande #${order.value?.order_number || order.value?.id} sur Panyem...`;
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`;
});

const carrierForm = ref({
    carrier_name: '',
    carrier_phone: '',
    note: ''
});
const savingTracking = ref(false);
const sharingDriverLink = ref(false);

const saveTrackingInfo = async () => {
    if (!order.value) return;
    savingTracking.value = true;
    try {
        await api.post(`/tracking/${order.value.id}/update`, {
            status: order.value.status,
            description: carrierForm.value.note || `Livreur assigné : ${carrierForm.value.carrier_name || 'Livreur'}`,
            carrier_name: carrierForm.value.carrier_name,
            carrier_phone: carrierForm.value.carrier_phone
        });
        uiStore.showToast('Suivi livreur mis à jour et client notifié !', 'success');
        carrierForm.value.note = '';
        await fetchOrder();
    } catch (e: any) {
        uiStore.showToast(e?.response?.data?.message || e?.response?.data?.error || 'Erreur lors de la mise à jour du suivi', 'error');
    } finally {
        savingTracking.value = false;
    }
};

const shareDeliveryLink = async () => {
    if (!order.value) return;
    sharingDriverLink.value = true;
    try {
        const res = await api.post('/delivery/session');
        const scanUrl = `${window.location.origin}/delivery-scan?token=${res.data.token}`;
        const text = `🚚 Livraison Panyem - Commande #${order.value.order_number || order.value.id}\nClient: ${order.value.user?.name || 'Client'} (${clientPhone.value || 'N/A'})\nAdresse: ${formattedAddress.value}\nLien scanner (12h): ${scanUrl}`;
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    } catch (e: any) {
        uiStore.showToast('Impossible de générer le lien livreur', 'error');
    } finally {
        sharingDriverLink.value = false;
    }
};

const printDeliverySlip = () => {
    window.print();
};

const updateStatus = async (newStatus: string) => {
    uiStore.confirm({
        title: 'Mettre à jour le statut',
        message: 'Êtes-vous sûr de vouloir changer le statut de cette commande ?',
        onConfirm: async () => {
            try {
                // Use the new single endpoint to update Order + Items
                await api.patch(`/vendors/me/orders/${order.value.id}`, { status: newStatus });

                // Optimistically update local state
                order.value.status = newStatus;
                if (order.value.items) {
                    order.value.items.forEach((i: any) => i.status = newStatus);
                }
                
                // Refresh to be sure
                await fetchOrder();
                uiStore.showToast('Statut mis à jour !', 'success');
            } catch (e: any) {
                console.error("Update failed", e);
                uiStore.showToast(e?.response?.data?.message || e?.response?.data?.error || "Erreur lors de la mise à jour", "error");
            }
        }
    });
};

onMounted(() => {
    fetchOrder();
});

const formattedAddress = computed(() => {
    if (!order.value || !order.value.shipping_address) return 'Adresse non spécifiée';
    try {
        // Try to parse if it looks like JSON
        if (order.value.shipping_address.startsWith('{')) {
            const addr = JSON.parse(order.value.shipping_address);
            // Format it nicely
            return `${addr.street || ''}, ${addr.city || ''}, ${addr.country || ''}`;
        }
        return order.value.shipping_address;
    } catch (e) {
        return order.value.shipping_address;
    }
});

const clientPhone = computed(() => {
    // 1. Try user phone
    if (order.value?.user?.phone) return order.value.user.phone;
    // 2. Try address phone
    if (order.value?.shipping_address && order.value.shipping_address.startsWith('{')) {
        try {
            const addr = JSON.parse(order.value.shipping_address);
            return addr.phone || '';
        } catch (e) {
            return '';
        }
    }
    return '';
});

const formatPrice = (price: number) => {
  const num = Number(price || 0);
  if (!Number.isFinite(num)) return '0.00';
  const parts = num.toFixed(2).split('.');
  return `${(parts[0] || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}.${parts[1]}`;
};

const formatDate = (date: string) => {
    if (!date) return ''
    const locale = 'fr-HT'
    return new Date(date).toLocaleString(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    })
}

const getStatusText = (status: string) => {
  const texts: Record<string, string> = {
    pending: 'En attente',
    partially_paid: 'Paiement Incomplet',
    confirmed: 'Confirmée',
    processing: 'En préparation',
    shipped: 'Expédiée',
    delivered: 'Livrée',
    cancelled: 'Annulée'
  };
  return texts[status] || status;
};

const getLogColor = (status: string) => {
    switch(status) {
        case 'pending': return 'bg-yellow-500';
        case 'partially_paid': return 'bg-orange-500';
        case 'confirmed': return 'bg-blue-500';
        case 'processing': return 'bg-indigo-500';
        case 'shipped': return 'bg-purple-500';
        case 'delivered': return 'bg-green-500';
        case 'cancelled': return 'bg-red-500';
        default: return 'bg-gray-400';
    }
};
</script>
