<template>
  <div class="checkout-page bg-[#fafafa] dark:bg-gray-950 min-h-screen text-gray-800 dark:text-gray-200 pb-8 transition-colors duration-300">
    <!-- Minimalist Premium Header -->
    <header class="bg-white/80 dark:bg-gray-900/80 backdrop-blur-md border-b border-gray-100 dark:border-gray-800 py-4 px-6 sticky top-0 z-50 select-none">
      <div class="container mx-auto flex items-center justify-between max-w-5xl">
        <!-- Logo -->
        <router-link to="/" class="flex items-center gap-2">
          <img src="/pwa-192x192.png" alt="Panyem" class="w-7 h-7 rounded-lg object-cover" />
          <span class="text-lg font-black uppercase tracking-wider text-black dark:text-white">Pan<span class="text-blue-600">yem</span></span>
        </router-link>

        <!-- Steps Progress Text -->
        <div class="hidden sm:flex items-center gap-4 text-[10px] font-bold tracking-widest text-gray-400 dark:text-gray-500">
          <span class="text-gray-300 dark:text-gray-700">1. PANIER</span>
          <span class="text-gray-300 dark:text-gray-700">/</span>
          <span class="text-blue-600 dark:text-blue-400 font-extrabold">2. LIVRAISON & PAIEMENT</span>
          <span class="text-gray-300 dark:text-gray-700">/</span>
          <span>3. CONFIRMATION</span>
        </div>

        <!-- Cancel button -->
        <button
          @click="router.push('/cart')"
          class="flex items-center gap-1 text-gray-400 hover:text-red-500 font-bold transition-all duration-200 text-[10px] uppercase tracking-wider"
        >
          <i class="las la-times text-sm"></i>
          <span>{{ $t('common.cancel') }}</span>
        </button>
      </div>
    </header>

    <!-- Main Container -->
    <div class="container mx-auto px-4 py-8 max-w-5xl">
      <!-- Loading State -->
      <div v-if="isInitializing" class="flex flex-col items-center justify-center py-24 space-y-4">
        <div class="w-10 h-10 border-4 border-blue-600/20 border-t-blue-600 rounded-full animate-spin"></div>
        <p class="text-xs font-bold uppercase tracking-widest text-gray-400">Chargement de votre commande...</p>
      </div>

      <!-- Empty Cart State -->
      <div
        v-else-if="items.length === 0"
        class="max-w-md mx-auto my-12 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-8 text-center shadow-sm space-y-5"
      >
        <div class="w-16 h-16 mx-auto rounded-2xl bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 flex items-center justify-center">
          <i class="las la-shopping-cart text-3xl"></i>
        </div>
        <div>
          <h1 class="text-lg font-black text-gray-900 dark:text-white uppercase tracking-tight">Votre panier est vide</h1>
          <p class="text-xs text-gray-500 dark:text-gray-400 mt-1">
            Ajoutez des articles à votre panier pour procéder à la validation de commande.
          </p>
        </div>
        <div class="flex flex-col sm:flex-row gap-3 justify-center pt-2">
          <router-link
            to="/cart"
            class="px-5 py-3 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            Retour au panier
          </router-link>
          <router-link
            to="/products"
            class="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-bold uppercase tracking-wider text-white transition-colors"
          >
            Découvrir les produits
          </router-link>
        </div>
      </div>

      <!-- Checkout Content -->
      <template v-else>
        <!-- Title Page & Welcome info -->
        <div class="mb-8">
          <h1 class="text-2xl font-black tracking-tight text-gray-900 dark:text-white uppercase">Validation de commande</h1>
          <p v-if="authStore.customer" class="text-xs text-gray-500 dark:text-gray-400 mt-1">
            Connecté en tant que
            <span class="font-bold text-gray-700 dark:text-gray-300">{{ authStore.customer?.firstName }} {{ authStore.customer?.lastName }}</span>
            ({{ authStore.customer?.email }})
          </p>
        </div>

        <!-- Collapsible Mobile Order Summary -->
        <div class="lg:hidden bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 mb-6 rounded-2xl overflow-hidden shadow-sm">
          <div
            @click="showMobileSummary = !showMobileSummary"
            class="p-4 flex justify-between items-center cursor-pointer"
          >
            <div class="flex items-center gap-2 font-bold text-xs uppercase tracking-wider text-gray-700 dark:text-gray-100">
              <i class="las la-shopping-bag text-blue-600 text-lg"></i>
              <span>{{ showMobileSummary ? 'Masquer le récapitulatif' : 'Afficher le récapitulatif' }}</span>
              <i class="las" :class="showMobileSummary ? 'la-angle-up' : 'la-angle-down'"></i>
            </div>
            <div class="font-black text-sm text-blue-600 dark:text-blue-400">
              {{ formatPrice(total) }}
            </div>
          </div>

          <!-- Mobile Accordion Content -->
          <div v-if="showMobileSummary" class="border-t border-gray-100 dark:border-gray-800 p-4 space-y-4 bg-gray-50/50 dark:bg-gray-900/50">
            <div class="space-y-2 text-xs">
              <div class="flex justify-between text-gray-500 dark:text-gray-400">
                <span>{{ totalItemsCount }} Article(s)</span>
                <span class="font-semibold text-gray-900 dark:text-gray-100">{{ formatPrice(subtotal) }}</span>
              </div>
              <div class="flex justify-between text-gray-500 dark:text-gray-400">
                <span>Livraison</span>
                <span v-if="loadingShipping" class="text-gray-400">Calcul...</span>
                <span v-else-if="shippingError" class="text-red-500 font-bold">Erreur</span>
                <span v-else-if="shippingFee === 0" class="text-green-600 font-bold uppercase">Gratuit</span>
                <span v-else class="font-semibold text-gray-900 dark:text-gray-100">{{ formatPrice(shippingFee) }}</span>
              </div>
              <div v-if="promoDiscount > 0" class="flex justify-between text-green-600 dark:text-green-400 font-bold">
                <span>Code promo ({{ activePromoCode }})</span>
                <span>- {{ formatPrice(promoDiscount) }}</span>
              </div>
              <div v-if="pointsDiscount > 0" class="flex justify-between text-green-600 font-bold">
                <span>Réduction Fidélité</span>
                <span>- {{ formatPrice(pointsDiscount) }}</span>
              </div>
            </div>

            <!-- Mobile Promo Input -->
            <div class="pt-2 border-t border-gray-200 dark:border-gray-800">
              <div class="flex gap-2">
                <input
                  v-model="promoCodeInput"
                  type="text"
                  placeholder="Code promo"
                  class="premium-input !py-2 text-xs uppercase"
                  @keyup.enter="applyPromo"
                />
                <button
                  type="button"
                  @click="applyPromo"
                  :disabled="applyingPromo || !promoCodeInput.trim()"
                  class="px-4 py-2 rounded-xl bg-gray-900 dark:bg-blue-600 text-white text-xs font-bold uppercase tracking-wider disabled:opacity-40 shrink-0 hover:opacity-90 transition"
                >
                  {{ applyingPromo ? '...' : 'Appliquer' }}
                </button>
              </div>
              <p v-if="activePromoCode" class="mt-2 text-[10px] font-bold text-green-600 dark:text-green-400 flex items-center gap-1">
                <i class="las la-tag"></i>
                <span>Code actif : {{ activePromoCode }}</span>
              </p>
            </div>

            <div class="border-t border-gray-200 dark:border-gray-800 my-2"></div>

            <!-- Items List -->
            <div class="space-y-3 max-h-48 overflow-y-auto">
              <div v-for="item in items" :key="item.id" class="flex gap-3 text-xs items-center">
                <img
                  :src="item.product.image || '/placeholder-product.svg'"
                  :alt="item.product.name"
                  class="w-10 h-10 object-cover border border-gray-100 dark:border-gray-800 shrink-0 rounded-lg"
                />
                <div class="flex-1 min-w-0">
                  <h4 class="font-bold text-gray-900 dark:text-gray-100 truncate">{{ item.product.name }}</h4>
                  <p class="text-gray-500 mt-0.5">Quantité : <span class="font-semibold text-gray-700 dark:text-gray-300">{{ item.quantity }}</span></p>
                </div>
                <span class="font-bold text-gray-800 dark:text-gray-200 shrink-0">{{ formatPrice(item.subtotal ?? item.product.price * item.quantity) }}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          <!-- Left Column: Checkout Forms -->
          <div class="lg:col-span-2 space-y-6">

            <!-- Shipping Address Section -->
            <div class="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-6 rounded-2xl shadow-sm">
              <div
                @click="showShippingForm = !showShippingForm"
                class="flex justify-between items-center cursor-pointer select-none border-b pb-4 border-gray-100 dark:border-gray-800 mb-6"
              >
                <h3 class="text-sm font-black uppercase tracking-wider text-gray-900 dark:text-white flex items-center gap-2">
                  <span class="w-5 h-5 bg-blue-100 dark:bg-blue-950 text-blue-600 dark:text-blue-400 rounded-full flex items-center justify-center text-[10px]">1</span>
                  <span>Adresse de livraison</span>
                </h3>
                <i class="las text-gray-400" :class="showShippingForm ? 'la-angle-up' : 'la-angle-down'"></i>
              </div>

              <!-- Shipping Inputs Form Body -->
              <div class="space-y-5">
                <!-- Saved Addresses Selector -->
                <div v-if="savedAddresses.length > 0" class="mb-4">
                  <label class="premium-label">Utiliser une adresse sauvegardée</label>
                  <select
                    v-model="selectedAddressId"
                    class="premium-input font-bold rounded-xl"
                  >
                    <option value="new">+ Saisir une nouvelle adresse de livraison</option>
                    <option v-for="addr in savedAddresses" :key="addr.id" :value="addr.id">
                      {{ addr.street }}, {{ addr.city }} ({{ addr.country }}) {{ addr.is_default ? '★ Par défaut' : '' }}
                    </option>
                  </select>
                </div>

                <!-- Selected Address Display Card -->
                <div v-if="selectedAddressId !== 'new'" class="bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700 rounded-xl p-4 mb-4 relative">
                  <div class="flex items-start gap-3">
                    <div class="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/50 flex items-center justify-center shrink-0">
                      <i class="las la-map-marker-alt text-xl text-blue-600 dark:text-blue-400"></i>
                    </div>
                    <div class="min-w-0 flex-1">
                      <h4 class="font-bold text-gray-900 dark:text-white text-sm">{{ shippingInfo.firstName }} {{ shippingInfo.lastName }}</h4>
                      <p class="text-xs text-gray-600 dark:text-gray-300 mt-1 leading-relaxed">{{ shippingInfo.street }}</p>
                      <p class="text-xs text-gray-600 dark:text-gray-300">{{ shippingInfo.city }}, {{ shippingInfo.country }}</p>
                      <p v-if="shippingInfo.referencePoint" class="text-[11px] text-gray-500 dark:text-gray-400 mt-1 italic">
                        Repère : {{ shippingInfo.referencePoint }}
                      </p>
                      <p v-if="shippingInfo.phone" class="text-[10px] font-bold text-gray-500 dark:text-gray-400 mt-2 flex items-center gap-1 uppercase tracking-wider">
                        <i class="las la-phone"></i> {{ shippingInfo.phone }}
                      </p>
                    </div>
                  </div>
                </div>

                <!-- Other Shipping Inputs Form - Hidden when a saved address is selected -->
                <div v-show="showShippingForm && selectedAddressId === 'new'" class="space-y-4">
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label class="premium-label">Prénom *</label>
                      <input
                        v-model="shippingInfo.firstName"
                        type="text"
                        required
                        placeholder="Votre prénom"
                        class="premium-input"
                      />
                    </div>
                    <div>
                      <label class="premium-label">Nom de famille *</label>
                      <input
                        v-model="shippingInfo.lastName"
                        type="text"
                        required
                        placeholder="Votre nom"
                        class="premium-input"
                      />
                    </div>
                  </div>

                  <!-- Address Lookup / Search Input -->
                  <div class="relative">
                    <label class="premium-label">Adresse physique *</label>
                    <div class="relative flex items-center">
                      <input
                        v-model="shippingInfo.street"
                        type="text"
                        required
                        placeholder="Numéro, rue, quartier..."
                        class="premium-input pr-10"
                      />
                      <i class="las la-map-marker absolute right-3.5 text-blue-600 dark:text-blue-400 text-lg"></i>
                    </div>
                  </div>

                  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label class="premium-label">Ville *</label>
                      <input
                        v-model="shippingInfo.city"
                        type="text"
                        required
                        placeholder="Ex: Pétion-Ville, Cap-Haïtien..."
                        class="premium-input"
                      />
                    </div>
                    <div>
                      <label class="premium-label">Pays *</label>
                      <input
                        v-model="shippingInfo.country"
                        type="text"
                        required
                        placeholder="Pays"
                        class="premium-input"
                      />
                    </div>
                  </div>

                  <!-- GPS Autocomplete Button -->
                  <div class="pt-2">
                    <button
                      type="button"
                      @click="captureGPS"
                      class="w-full bg-gray-50 dark:bg-gray-800/50 hover:bg-gray-100 dark:hover:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 text-xs font-bold py-3 transition-all duration-200 rounded-xl flex items-center justify-center gap-2"
                    >
                      <i class="las la-crosshairs text-blue-600 dark:text-blue-400 text-base"></i>
                      <span>Géolocaliser ma position par GPS</span>
                    </button>
                    <div v-if="shippingInfo.coordinates" class="mt-2.5 text-[10px] text-green-600 dark:text-green-400 font-bold uppercase tracking-wider flex items-center gap-1.5 justify-center">
                      <i class="las la-check-circle text-sm"></i>
                      <span>Coordonnées GPS capturées : {{ shippingInfo.coordinates.lat.toFixed(5) }}, {{ shippingInfo.coordinates.lng.toFixed(5) }}</span>
                    </div>
                  </div>

                  <!-- Haiti Reference Point Detail -->
                  <div>
                    <label class="premium-label">Repère ou instructions de livraison (Spécifique Haïti)</label>
                    <textarea
                      v-model="shippingInfo.referencePoint"
                      rows="2"
                      placeholder="Ex: Près de la station-service, portail métallique vert, face à l'école..."
                      class="premium-input rounded-xl"
                    ></textarea>
                  </div>
                </div>

                <!-- Shipping Calculation Error Alert -->
                <div v-if="shippingError" class="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 p-4 rounded-xl text-xs font-semibold flex flex-wrap items-center justify-between gap-3 mt-4">
                  <div class="flex items-center gap-2">
                    <i class="las la-exclamation-circle text-lg shrink-0"></i>
                    <span>{{ shippingError }}</span>
                  </div>
                  <button
                    type="button"
                    @click="calculateShipping"
                    :disabled="loadingShipping"
                    class="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold uppercase tracking-wider transition disabled:opacity-50"
                  >
                    Réessayer
                  </button>
                </div>

                <!-- Undeliverable Alert (Always visible if undeliverable, regardless of address selection) -->
                <div v-else-if="!isDeliverable" class="bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/50 text-red-700 dark:text-red-400 p-4 rounded-xl text-xs font-semibold space-y-1 mt-4">
                  <p class="font-black flex items-center gap-1.5 uppercase tracking-wide">
                    <i class="las la-exclamation-triangle text-base"></i>
                    <span>Destination non desservie</span>
                  </p>
                  <p>Les boutiques suivantes ne peuvent pas livrer à <strong>{{ shippingInfo.city }}</strong> :</p>
                  <ul v-if="undeliverableStores.length > 0" class="list-disc pl-5 font-black">
                    <li v-for="storeName in undeliverableStores" :key="storeName">{{ storeName }}</li>
                  </ul>
                  <p class="italic text-[10px] mt-1 text-red-500 dark:text-red-400/80">
                    Veuillez renseigner une autre ville ou modifier votre panier.
                  </p>
                </div>
              </div>
            </div>

            <!-- Contact Details Section -->
            <div class="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-6 rounded-2xl shadow-sm">
              <h3 class="text-sm font-black uppercase tracking-wider text-gray-900 dark:text-white mb-6 border-b pb-4 border-gray-100 dark:border-gray-800 flex items-center gap-2">
                <span class="w-5 h-5 bg-blue-100 dark:bg-blue-950 text-blue-600 dark:text-blue-400 rounded-full flex items-center justify-center text-[10px]">2</span>
                <span>Contact & Notification</span>
              </h3>

              <div class="space-y-4">
                <div>
                  <label class="premium-label">Numéro de téléphone WhatsApp (Pour le suivi) *</label>
                  <input
                    v-model="shippingInfo.phone"
                    type="tel"
                    required
                    placeholder="Ex: +509 3700 0000"
                    class="premium-input font-bold text-blue-600 dark:text-blue-400"
                  />
                </div>
                <p class="text-[10px] text-gray-500 dark:text-gray-400">
                  Les mises à jour de livraison vous seront envoyées sur ce numéro WhatsApp ainsi qu'à l'adresse
                  <strong>{{ authStore.customer?.email }}</strong>.
                </p>
              </div>
            </div>

            <!-- Loyalty Points Section -->
            <div v-if="loyaltyStore.account && loyaltyStore.account.points_balance >= 100" class="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-6 rounded-2xl shadow-sm">
              <h3 class="text-xs font-black uppercase tracking-widest text-gray-400 mb-4 border-b pb-3 border-gray-100 dark:border-gray-800">
                Fidélité & Réductions
              </h3>

              <div class="flex justify-between items-center text-xs font-bold mb-4 bg-gray-50 dark:bg-gray-950 p-3 rounded-xl">
                <span class="text-gray-500">Vos points de fidélité :</span>
                <span class="text-gray-900 dark:text-white">{{ loyaltyStore.account.points_balance }} pts (valeur : {{ formatPrice(loyaltyStore.account.redeem_value) }})</span>
              </div>

              <div class="flex items-center gap-3">
                <input
                  type="checkbox"
                  v-model="usePoints"
                  id="apply_points_box"
                  class="premium-checkbox"
                />
                <label for="apply_points_box" class="text-xs text-gray-700 dark:text-gray-300 font-bold cursor-pointer select-none">
                  Utiliser mes points pour économiser
                  <span class="text-blue-600 dark:text-blue-400">{{ formatPrice(applicablePointsDiscount) }}</span>
                  (coûte {{ pointsToUseForMax }} pts)
                </label>
              </div>
            </div>

            <!-- Payment Methods Section -->
            <div class="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-6 rounded-2xl shadow-sm">
              <h3 class="text-sm font-black uppercase tracking-wider text-gray-900 dark:text-white mb-6 border-b pb-4 border-gray-100 dark:border-gray-800 flex items-center gap-2">
                <span class="w-5 h-5 bg-blue-100 dark:bg-blue-950 text-blue-600 dark:text-blue-400 rounded-full flex items-center justify-center text-[10px]">3</span>
                <span>Mode de paiement</span>
              </h3>

              <!-- Payment Selector Tabs -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <!-- MonCash -->
                <div
                  @click="paymentMethod = 'moncashwise'"
                  class="relative border cursor-pointer p-5 transition-all duration-200 rounded-2xl flex flex-col justify-between h-28 bg-gray-50/20 dark:bg-gray-900/20"
                  :class="paymentMethod === 'moncashwise' ? 'border-2 border-blue-600 dark:border-blue-500 shadow-sm' : 'border-gray-200 dark:border-gray-800 hover:border-gray-300'"
                >
                  <div class="flex justify-between items-start w-full">
                    <img src="/images/moncash.png" alt="MonCash" class="h-6 object-contain" />
                    <span class="w-4 h-4 rounded-full border border-gray-300 dark:border-gray-700 flex items-center justify-center shrink-0">
                      <span v-if="paymentMethod === 'moncashwise'" class="w-2.5 h-2.5 bg-blue-600 dark:bg-blue-500 rounded-full"></span>
                    </span>
                  </div>
                  <div>
                    <h4 class="font-extrabold text-xs text-gray-900 dark:text-gray-100">Payer par MonCash</h4>
                    <p class="text-[9px] text-gray-400 mt-1">Transaction locale haïtienne en Gourdes via Starbee.</p>
                  </div>
                </div>

                <!-- Stripe -->
                <div
                  @click="paymentMethod = 'visa'"
                  class="relative border cursor-pointer p-5 transition-all duration-200 rounded-2xl flex flex-col justify-between h-28 bg-gray-50/20 dark:bg-gray-900/20"
                  :class="paymentMethod === 'visa' ? 'border-2 border-blue-600 dark:border-blue-500 shadow-sm' : 'border-gray-200 dark:border-gray-800 hover:border-gray-300'"
                >
                  <div class="flex justify-between items-start w-full">
                    <div class="flex items-center gap-1 text-xl text-gray-600 dark:text-gray-400">
                      <i class="lab la-cc-visa text-blue-600"></i>
                      <i class="lab la-cc-mastercard text-orange-500"></i>
                    </div>
                    <span class="w-4 h-4 rounded-full border border-gray-300 dark:border-gray-700 flex items-center justify-center shrink-0">
                      <span v-if="paymentMethod === 'visa'" class="w-2.5 h-2.5 bg-blue-600 dark:bg-blue-500 rounded-full"></span>
                    </span>
                  </div>
                  <div>
                    <h4 class="font-extrabold text-xs text-gray-900 dark:text-gray-100">Carte Bancaire / Stripe</h4>
                    <p class="text-[9px] text-gray-400 mt-1">Paiements Visa/Mastercard sécurisés en Dollars.</p>
                  </div>
                </div>
              </div>

              <!-- MonCash Information Panel -->
              <div v-if="paymentMethod === 'moncashwise'" class="mt-4 p-4 border border-blue-100 dark:border-blue-900/40 bg-blue-50/30 dark:bg-blue-950/10 text-xs rounded-xl space-y-2">
                <p class="leading-relaxed text-gray-600 dark:text-gray-400">
                  <i class="las la-info-circle text-blue-600 dark:text-blue-400 mr-1.5 text-sm align-middle"></i>
                  Vous serez redirigé vers l'interface sécurisée de <strong>Digicel MonCash</strong> pour confirmer le paiement.
                </p>
                <div v-if="total > 100000" class="mt-2 bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 p-3 rounded-lg text-yellow-800 dark:text-yellow-400">
                  <i class="las la-exclamation-triangle mr-1 text-base"></i>
                  <strong>Paiement en tranches :</strong> Le total dépasse le plafond MonCash (100 000 HTG). Vous paierez une première tranche de <strong>100 000 HTG</strong> maintenant, et le reste ultérieurement depuis "Mes Commandes".
                </div>
              </div>

              <!-- Stripe Information Panel -->
              <div v-if="paymentMethod === 'visa'" class="mt-4 p-4 border border-blue-100 dark:border-blue-900/40 bg-blue-50/30 dark:bg-blue-950/10 text-xs rounded-xl space-y-2">
                <p class="leading-relaxed text-gray-600 dark:text-gray-400">
                  <i class="las la-info-circle text-blue-600 dark:text-blue-400 mr-1.5 text-sm align-middle"></i>
                  Vous allez être redirigé vers la passerelle sécurisée <strong>Stripe Checkout</strong> pour entrer vos détails de carte.
                </p>
                <div class="pt-3.5 border-t border-gray-200 dark:border-gray-800 space-y-1.5">
                  <div class="flex justify-between font-bold text-[10px] text-gray-400 uppercase">
                    <span>Montant (HTG) :</span>
                    <span>{{ formatPrice(total) }}</span>
                  </div>
                  <div class="flex justify-between font-black text-xs text-blue-600 dark:text-blue-400 uppercase tracking-wider">
                    <span>Total Converti :</span>
                    <span>$ {{ usdAmount }} USD</span>
                  </div>
                  <p class="text-[9px] text-gray-500 italic mt-0.5">
                    Taux appliqué : 1 USD = {{ exchangeRate }} HTG
                  </p>
                </div>
              </div>
            </div>

            <!-- Save Address & Preferences -->
            <div class="space-y-3.5 pt-2">
              <div v-if="selectedAddressId === 'new'" class="flex items-start gap-3 select-none">
                <input
                  type="checkbox"
                  v-model="saveAddress"
                  id="save_addr_box"
                  class="premium-checkbox mt-0.5 shrink-0"
                />
                <label for="save_addr_box" class="text-xs text-gray-600 dark:text-gray-400 font-semibold cursor-pointer select-none">
                  Mémoriser cette adresse de livraison pour mes futurs achats.
                </label>
              </div>

              <div class="flex items-start gap-3 select-none">
                <input
                  type="checkbox"
                  v-model="acceptTerms"
                  id="age_check"
                  class="premium-checkbox mt-0.5 shrink-0"
                />
                <label for="age_check" class="text-xs text-gray-600 dark:text-gray-400 font-semibold cursor-pointer select-none">
                  J'accepte les
                  <router-link to="/terms" target="_blank" class="text-blue-600 dark:text-blue-400 underline hover:opacity-80">
                    conditions générales de vente
                  </router-link>
                  de Panyem.
                </label>
              </div>
            </div>

            <!-- Checkout Confirm Button -->
            <div class="pt-4">
              <button
                @click="placeOrder"
                :disabled="isPlacingOrder || !isDeliverable || loadingShipping || !acceptTerms"
                class="w-full bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm sm:text-base uppercase tracking-wider py-5 px-4 rounded-2xl active:scale-[0.99] transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed flex flex-wrap items-center justify-center gap-2 shadow-lg shadow-blue-500/20"
              >
                <span v-if="isPlacingOrder">TRAITEMENT DU PAIEMENT...</span>
                <span v-else-if="loadingShipping">CALCUL DE LA LIVRAISON...</span>
                <span v-else>
                  PAYER MAINTENANT • {{ formatPrice(total) }}
                  <span v-if="paymentMethod === 'visa'" class="text-xs opacity-90 ml-1">($ {{ usdAmount }} USD)</span>
                </span>
                <i class="las la-lock text-xl"></i>
              </button>
              <p class="text-center text-[9px] text-gray-400 dark:text-gray-500 uppercase tracking-widest font-black mt-3 flex items-center justify-center gap-1">
                <i class="las la-shield-alt text-green-500 text-xs"></i>
                <span>Sécurité SSL de niveau bancaire</span>
              </p>
            </div>
          </div>

          <!-- Right Column: Sidebar Order Summary -->
          <div class="lg:col-span-1 space-y-6 lg:sticky lg:top-24">

            <!-- Order Summary Card -->
            <div class="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-6 rounded-2xl shadow-sm">
              <h3 class="text-xs font-black uppercase tracking-widest text-gray-400 mb-6">
                Récapitulatif
              </h3>

              <div class="space-y-3.5 text-xs">
                <div class="flex justify-between text-gray-500 dark:text-gray-400 font-medium">
                  <span>{{ totalItemsCount }} Article(s)</span>
                  <span class="font-bold text-gray-800 dark:text-gray-200">{{ formatPrice(subtotal) }}</span>
                </div>
                <div class="flex justify-between text-gray-500 dark:text-gray-400 font-medium">
                  <span>Frais de livraison</span>
                  <span v-if="loadingShipping" class="text-gray-400">Calcul...</span>
                  <span v-else-if="shippingError" class="text-red-500 font-bold">Erreur</span>
                  <span v-else-if="shippingFee === 0" class="text-green-600 dark:text-green-400 font-extrabold uppercase">Gratuit</span>
                  <span v-else class="font-bold text-gray-800 dark:text-gray-200">{{ formatPrice(shippingFee) }}</span>
                </div>

                <!-- Promo Code Discount -->
                <div v-if="promoDiscount > 0" class="flex justify-between text-green-600 dark:text-green-400 font-extrabold">
                  <span>Code promo ({{ activePromoCode }})</span>
                  <span>- {{ formatPrice(promoDiscount) }}</span>
                </div>

                <!-- Points Discount -->
                <div v-if="pointsDiscount > 0" class="flex justify-between text-green-600 dark:text-green-400 font-extrabold">
                  <span>Réduction fidélité</span>
                  <span>- {{ formatPrice(pointsDiscount) }}</span>
                </div>

                <!-- Desktop Promo Code Input -->
                <div class="pt-3 border-t border-gray-100 dark:border-gray-800">
                  <label class="premium-label">Code promo</label>
                  <div class="flex gap-2">
                    <input
                      v-model="promoCodeInput"
                      type="text"
                      placeholder="Ex: PANYEM10"
                      class="premium-input !py-2 text-xs uppercase"
                      @keyup.enter="applyPromo"
                    />
                    <button
                      type="button"
                      @click="applyPromo"
                      :disabled="applyingPromo || !promoCodeInput.trim()"
                      class="px-3 py-2 rounded-xl bg-gray-900 dark:bg-blue-600 text-white text-[10px] font-bold uppercase tracking-wider disabled:opacity-40 shrink-0 hover:opacity-90 transition"
                    >
                      {{ applyingPromo ? '...' : 'OK' }}
                    </button>
                  </div>
                  <p v-if="activePromoCode" class="mt-2 text-[10px] font-bold text-green-600 dark:text-green-400 flex items-center gap-1">
                    <i class="las la-tag"></i>
                    <span>Code appliqué : {{ activePromoCode }}</span>
                  </p>
                </div>

                <div class="border-t border-gray-100 dark:border-gray-800 my-4"></div>

                <div class="flex justify-between items-baseline font-bold text-gray-900 dark:text-white">
                  <span class="text-xs uppercase tracking-wider">Montant total</span>
                  <div class="text-right">
                    <span class="text-xl font-black text-blue-600 dark:text-blue-400 tracking-tight">{{ formatPrice(total) }}</span>
                  </div>
                </div>

                <!-- Stripe USD display -->
                <div v-if="paymentMethod === 'visa'" class="text-right text-[10px] font-black text-blue-600 dark:text-blue-400 uppercase tracking-wider mt-1">
                  $ {{ usdAmount }} USD
                </div>
              </div>
            </div>

            <!-- Order Details Card (Items List) -->
            <div class="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-6 rounded-2xl shadow-sm">
              <h3 class="text-xs font-black uppercase tracking-widest text-gray-400 mb-4">
                Articles commandés
              </h3>

              <div class="space-y-4 max-h-[320px] overflow-y-auto pr-1">
                <div v-for="item in items" :key="item.id" class="flex gap-3 border-b border-gray-50 dark:border-gray-800 pb-3 last:border-b-0 last:pb-0 items-center">
                  <img
                    :src="item.product.image || '/placeholder-product.svg'"
                    :alt="item.product.name"
                    class="w-12 h-12 object-cover border border-gray-100 dark:border-gray-800 shrink-0 rounded-xl"
                  />
                  <div class="flex-1 min-w-0 text-xs">
                    <h4 class="font-bold text-gray-800 dark:text-gray-100 truncate leading-snug">
                      {{ item.product.name }}
                    </h4>
                    <div v-if="item.selectedOptions?.color || item.selectedOptions?.size" class="flex flex-wrap gap-1 mt-0.5">
                      <span v-if="item.selectedOptions?.color" class="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
                        Couleur : {{ item.selectedOptions.color }}
                      </span>
                      <span v-if="item.selectedOptions?.size" class="px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 text-[10px] font-bold">
                        Taille : {{ item.selectedOptions.size }}
                      </span>
                    </div>
                    <p class="text-[10px] text-gray-500 mt-0.5">Qté : <span class="font-bold text-gray-800 dark:text-gray-200">{{ item.quantity }}</span></p>

                    <div class="flex justify-between items-center mt-1">
                      <span class="font-bold text-gray-800 dark:text-gray-200">{{ formatPrice(item.subtotal ?? item.product.price * item.quantity) }}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Safe Gateway Footer Details -->
            <div class="text-center text-[10px] text-gray-400 font-bold uppercase tracking-wider p-4 select-none">
              <span>Certifié PCI-DSS • Cryptage AES 256 bits</span>
            </div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useCartStore } from '@/stores/cart'
import { useAuthStore } from '@/stores/auth'
import { useLoyaltyStore } from '@/stores/loyalty'
import { ordersService, type CreateOrderData } from '@/services/orders'
import api, { addressService, type Address } from '@/services/api'
import { useUiStore } from '@/stores/ui'
import { useSettingsStore } from '@/stores/settings'
import { formatOrderId } from '@/utils/formatters'

const router = useRouter()
const { t } = useI18n()
const cartStore = useCartStore()
const authStore = useAuthStore()
const loyaltyStore = useLoyaltyStore()
const uiStore = useUiStore()
const settingsStore = useSettingsStore()

// State
const isInitializing = ref(true)
const savedAddresses = ref<Address[]>([])
const selectedAddressId = ref<number | 'new'>('new')
const isPlacingOrder = ref(false)
const pendingOrder = ref<{ id: number; totalAmount: number } | null>(null)
const saveAddress = ref(true)
const acceptTerms = ref(true)
const showMobileSummary = ref(false)
const showShippingForm = ref(true)

// Promo state
const promoCodeInput = ref('')
const applyingPromo = ref(false)

// Computed
const items = computed(() => cartStore.items.filter(item => cartStore.selectedItems.has(item.id)))
const totalItemsCount = computed(() => items.value.reduce((acc, item) => acc + item.quantity, 0))
const subtotal = computed(() => items.value.reduce((sum, item) => sum + (item.product.price * item.quantity), 0))

const activePromoCode = computed(() => cartStore.cart?.promoInfo?.code || '')
const promoDiscount = computed(() => {
  const promoInfo = cartStore.cart?.promoInfo
  if (!promoInfo) return 0
  let rawDiscount = 0
  if (promoInfo.discountAmount != null) {
    rawDiscount = Number(promoInfo.discountAmount) || 0
  } else if (promoInfo.discountType === 'percentage') {
    rawDiscount = Math.round((subtotal.value * (Number(promoInfo.discount) || 0)) / 100)
  } else {
    rawDiscount = Number(promoInfo.discount) || 0
  }
  return Math.max(0, Math.min(subtotal.value, rawDiscount))
})

const usePoints = ref(false)
const pointsDiscount = ref(0)
const pointsToUse = ref(0)

const applicablePointsDiscount = computed(() => {
  if (!loyaltyStore.account) return 0
  const maxDiscount = Math.floor(subtotal.value * 0.5)
  const availableDiscount = Math.floor(loyaltyStore.account.points_balance / 100) * 5
  return Math.min(maxDiscount, availableDiscount)
})
const pointsToUseForMax = computed(() => Math.floor(applicablePointsDiscount.value / 5) * 100)

watch([usePoints, subtotal], () => {
  if (usePoints.value) {
    pointsDiscount.value = applicablePointsDiscount.value
    pointsToUse.value = Math.floor(pointsDiscount.value / 5) * 100
  } else {
    pointsDiscount.value = 0
    pointsToUse.value = 0
  }
})

const paymentMethod = ref('moncashwise')
const shippingInfo = ref({
  firstName: '',
  lastName: '',
  street: '',
  city: '',
  country: 'Haïti',
  phone: '',
  referencePoint: '',
  coordinates: null as { lat: number; lng: number } | null,
})

const shippingFee = ref(0)
const loadingShipping = ref(false)
const shippingError = ref('')
const isDeliverable = ref(true)
const undeliverableStores = ref<string[]>([])

let shippingDebounceTimer: ReturnType<typeof setTimeout> | null = null
let shippingRequestId = 0

const calculateShipping = async () => {
  const reqId = ++shippingRequestId

  if (items.value.length === 0 || !shippingInfo.value.city.trim()) {
    shippingFee.value = 0
    shippingError.value = ''
    isDeliverable.value = true
    undeliverableStores.value = []
    loadingShipping.value = false
    return
  }

  try {
    loadingShipping.value = true
    shippingError.value = ''
    const response = await api.post('/orders/calculate-shipping', {
      items: items.value.map(item => ({
        productId: item.productId,
        quantity: item.quantity
      })),
      shippingAddress: {
        city: shippingInfo.value.city.trim()
      }
    })
    if (reqId !== shippingRequestId) return

    shippingFee.value = Number(response.data.shippingFee) || 0
    isDeliverable.value = response.data.deliverable !== false

    const storesList: string[] = []
    if (response.data.breakdown) {
      Object.values(response.data.breakdown).forEach((b: any) => {
        if (b.deliverable === false) {
          storesList.push(b.storeName || 'Vendeur')
        }
      })
    }
    undeliverableStores.value = storesList
  } catch (e) {
    if (reqId !== shippingRequestId) return
    console.error('Failed to calculate shipping', e)
    shippingFee.value = 0
    isDeliverable.value = false
    undeliverableStores.value = []
    shippingError.value = 'Impossible de calculer les frais de livraison pour le moment.'
  } finally {
    if (reqId === shippingRequestId) {
      loadingShipping.value = false
    }
  }
}

const scheduleShippingCalculation = () => {
  if (shippingDebounceTimer) {
    clearTimeout(shippingDebounceTimer)
  }
  shippingDebounceTimer = setTimeout(() => {
    calculateShipping()
  }, 350)
}

watch(() => shippingInfo.value.city, () => {
  scheduleShippingCalculation()
})

watch(items, () => {
  calculateShipping()
}, { deep: true })

// Reset pendingOrder whenever any order-affecting field changes
watch(
  [
    () => shippingInfo.value.street,
    () => shippingInfo.value.city,
    () => shippingInfo.value.phone,
    usePoints,
    paymentMethod,
    activePromoCode,
    items
  ],
  () => {
    pendingOrder.value = null
  },
  { deep: true }
)

const total = computed(() => {
  return Math.max(0, subtotal.value + shippingFee.value - promoDiscount.value - pointsDiscount.value)
})

const exchangeRate = computed(() => Number(settingsStore.general.usd_exchange_rate) || 135)
const usdAmount = computed(() => {
  return (total.value / exchangeRate.value).toFixed(2)
})

// Methods
const formatPrice = (price: number) => {
  const num = Number(price || 0)
  if (!Number.isFinite(num)) return '0 HTG'
  return `${Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} HTG`
}

const applyPromo = async () => {
  const code = promoCodeInput.value.trim().toUpperCase()
  if (!code || applyingPromo.value) return
  try {
    applyingPromo.value = true
    await cartStore.applyPromoCode(code)
    uiStore.showToast(`Code promo ${code} appliqué avec succès !`, 'success')
    promoCodeInput.value = ''
  } catch (err: any) {
    const msg = err.response?.data?.message || err.response?.data?.error || 'Code promo invalide ou expiré.'
    uiStore.showToast(msg, 'error')
  } finally {
    applyingPromo.value = false
  }
}

const captureGPS = () => {
  if (!navigator.geolocation) {
    uiStore.showToast("La géolocalisation n'est pas prise en charge par votre navigateur.", 'error')
    return
  }

  uiStore.showToast('Recherche de votre position GPS...', 'info')

  navigator.geolocation.getCurrentPosition(
    (position) => {
      shippingInfo.value.coordinates = {
        lat: position.coords.latitude,
        lng: position.coords.longitude
      }
      uiStore.showToast('Position GPS capturée avec succès !', 'success')
    },
    (error) => {
      console.error('GPS Error', error)
      let msg = "Impossible d'obtenir votre position GPS."
      if (error.code === 1) {
        msg = "Accès à la localisation refusé. Autorisez le GPS dans votre navigateur."
      } else if (error.code === 2) {
        msg = 'Position GPS temporairement indisponible.'
      } else if (error.code === 3) {
        msg = 'Délai dépassé lors de la récupération de votre position GPS.'
      }
      uiStore.showToast(msg, 'warning')
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  )
}

const placeOrder = async () => {
  if (isPlacingOrder.value) return

  const firstName = shippingInfo.value.firstName.trim()
  const lastName = shippingInfo.value.lastName.trim()
  const street = shippingInfo.value.street.trim()
  const city = shippingInfo.value.city.trim()
  const country = shippingInfo.value.country.trim() || 'Haïti'
  const phone = shippingInfo.value.phone.trim()

  if (!firstName || !lastName || !street || !city) {
    showShippingForm.value = true
    uiStore.showToast("Veuillez remplir correctement l'adresse de livraison.", 'warning')
    return
  }

  if (phone.replace(/\D/g, '').length < 8) {
    uiStore.showToast('Veuillez saisir un numéro de téléphone WhatsApp valide (au moins 8 chiffres).', 'warning')
    return
  }

  if (!acceptTerms.value) {
    uiStore.showToast('Veuillez accepter les conditions générales de vente pour continuer.', 'warning')
    return
  }

  if (loadingShipping.value) {
    uiStore.showToast('Veuillez patienter pendant le calcul des frais de livraison.', 'info')
    return
  }

  if (shippingError.value) {
    uiStore.showToast(shippingError.value, 'error')
    return
  }

  if (isDeliverable.value === false) {
    uiStore.showToast('Certains vendeurs ne livrent pas dans votre zone de livraison.', 'error')
    return
  }

  if (items.value.length === 0) {
    uiStore.showToast(t('checkout.empty_cart'), 'error')
    router.push('/cart')
    return
  }

  try {
    isPlacingOrder.value = true

    // Sauvegarder l'adresse si demandé et si c'est une nouvelle adresse
    if (saveAddress.value && selectedAddressId.value === 'new') {
      try {
        await addressService.create({
          street,
          city,
          country,
          whatsapp: phone,
          quartier: city,
          coordinates: shippingInfo.value.coordinates,
          reference_point: shippingInfo.value.referencePoint.trim(),
          is_default: savedAddresses.value.length === 0
        })
      } catch (err) {
        console.warn('Failed to save address:', err)
      }
    }

    // Agrégation par (productId, offerId, color, size) pour préserver les variantes
    const optKey = (opts: any) => {
      if (!opts || typeof opts !== 'object') return ''
      return `${String(opts.color || '').toLowerCase()}|${String(opts.size || '').toLowerCase()}`
    }
    const aggregatedItems = items.value.reduce((acc, item) => {
      const existing = acc.find(
        i =>
          i.productId === item.productId &&
          i.offerId === item.offerId &&
          optKey(i.selectedOptions) === optKey(item.selectedOptions)
      )
      if (existing) {
        existing.quantity += item.quantity
      } else {
        acc.push({
          productId: item.productId,
          offerId: item.offerId,
          quantity: item.quantity,
          selectedOptions: item.selectedOptions || null
        })
      }
      return acc
    }, [] as { productId: number; offerId?: number; quantity: number; selectedOptions?: { color?: string; size?: string } | null }[])

    const orderData: CreateOrderData = {
      userId: authStore.customer?.id || 0,
      items: aggregatedItems,
      shippingAddress: {
        street,
        city,
        postalCode: '00000',
        country,
        phone
      },
      shippingCoordinates: shippingInfo.value.coordinates,
      referencePoint: shippingInfo.value.referencePoint.trim(),
      paymentMethod: {
        type: paymentMethod.value as 'moncashwise' | 'visa',
        details: {},
      },
      promoCode: cartStore.cart?.promoInfo?.code || undefined,
      pointsToUse: pointsToUse.value,
    }

    const order = pendingOrder.value || await ordersService.createOrder(orderData)
    pendingOrder.value = { id: order.id, totalAmount: order.totalAmount }

    if (paymentMethod.value === 'moncashwise') {
      try {
        const orderTotal = order.totalAmount ?? total.value

        const response = await api.post('/paiements/init-moncash', {
          orderId: order.id,
          amount: orderTotal,
          returnUrl: `${window.location.origin}/payment/callback`
        })

        if (response.data.redirectUrl) {
          const safeUrl = (() => {
            try {
              const u = new URL(String(response.data.redirectUrl))
              return u.protocol === 'https:' ? u.href : null
            } catch { return null }
          })()
          if (!safeUrl) {
            uiStore.showToast("Lien de paiement MonCash invalide.", 'error')
            isPlacingOrder.value = false
            return
          }
          try {
            if (window.self !== window.top) {
              window.open(safeUrl, '_blank', 'noopener,noreferrer')
              uiStore.showToast('Paiement ouvert dans un nouvel onglet.', 'info')
            } else {
              window.location.href = safeUrl
            }
          } catch {
            window.open(safeUrl, '_blank', 'noopener,noreferrer')
            uiStore.showToast('Paiement ouvert dans un nouvel onglet.', 'info')
          }
          return
        }
        if (response.data.amountProcessed !== 0) {
          uiStore.showToast("Impossible d'obtenir le lien de paiement MonCash. Veuillez réessayer.", 'error')
          isPlacingOrder.value = false
          return
        }
      } catch (err: any) {
        console.error('MonCash Init Error:', err)
        const msg = err.response?.data?.error || err.message || t('common.error')
        uiStore.showToast(`${t('common.error')} MonCash: ${msg}`, 'error')
        isPlacingOrder.value = false
        return
      }
    }

    if (paymentMethod.value === 'visa') {
      try {
        const orderTotal = order.totalAmount ?? total.value

        const response = await api.post('/paiements/init-stripe', {
          orderId: order.id,
          amount: orderTotal,
          returnUrl: `${window.location.origin}/payment/callback?status=success&transaction_id={CHECKOUT_SESSION_ID}`
        })

        if (response.data.amountProcessed === 0) {
          for (const item of checkoutItems.value) {
            await cartStore.removeFromCart(item.id).catch(() => {})
          }
          router.push(`/payment/success?orderId=${formatOrderId(order.id)}`)
          return
        }

        if (response.data.redirectUrl) {
          const safeUrl = (() => {
            try {
              const u = new URL(String(response.data.redirectUrl))
              return u.protocol === 'https:' ? u.href : null
            } catch { return null }
          })()
          if (!safeUrl) {
            uiStore.showToast("Lien de paiement Stripe invalide.", 'error')
            isPlacingOrder.value = false
            return
          }
          try {
            if (window.self !== window.top) {
              window.open(safeUrl, '_blank', 'noopener,noreferrer')
              uiStore.showToast('Paiement Stripe ouvert dans un nouvel onglet.', 'info')
            } else {
              window.location.href = safeUrl
            }
          } catch {
            window.open(safeUrl, '_blank', 'noopener,noreferrer')
            uiStore.showToast('Paiement Stripe ouvert dans un nouvel onglet.', 'info')
          }
          return
        }
        uiStore.showToast("Impossible d'obtenir le lien de paiement Stripe. Veuillez réessayer.", 'error')
        isPlacingOrder.value = false
        return
      } catch (err: any) {
        console.error('Stripe Init Error:', err)
        const msg = err.response?.data?.error || err.message || t('common.error')
        uiStore.showToast(`${t('common.error')} Stripe: ${msg}`, 'error')
        isPlacingOrder.value = false
        return
      }
    }

    if (checkoutItems.value.length >= cartStore.items.length) {
      await cartStore.clearCart()
    } else {
      for (const item of checkoutItems.value) {
        await cartStore.removeFromCart(item.id).catch(() => {})
      }
    }
    router.push(`/payment/success?orderId=${formatOrderId(order.id)}`)
  } catch (error: any) {
    console.error('Error placing order:', error)
    const msg = error.response?.data?.error || error.message || t('common.error')
    uiStore.showToast(`${t('common.error')}: ${msg}`, 'error')
  } finally {
    isPlacingOrder.value = false
  }
}

// Initialize
onMounted(async () => {
  try {
    if (cartStore.items.length === 0) {
      await cartStore.loadCart()
    }
    if (cartStore.selectedItems.size === 0 && cartStore.items.length > 0) {
      cartStore.selectAll()
    }

    try {
      await settingsStore.fetchGeneralSettings()
    } catch (e) {
      console.warn('Failed to load settings in checkout view:', e)
    }

    if (authStore.customer) {
      const customer = authStore.customer
      shippingInfo.value = {
        ...shippingInfo.value,
        firstName: customer.firstName,
        lastName: customer.lastName,
        phone: customer.phone || '',
      }

      loyaltyStore.fetchLoyalty()
      try {
        const addresses = await addressService.getAll()
        savedAddresses.value = addresses

        const defaultAddr = addresses.find((a: Address) => a.is_default)
        if (defaultAddr) {
          selectedAddressId.value = defaultAddr.id
          fillAddress(defaultAddr)
        } else if (addresses.length > 0) {
          selectedAddressId.value = addresses[0].id
          fillAddress(addresses[0])
        }
      } catch (e) {
        console.error('Failed to load addresses', e)
      }
    }
  } finally {
    isInitializing.value = false
  }
})

onUnmounted(() => {
  if (shippingDebounceTimer) {
    clearTimeout(shippingDebounceTimer)
  }
})

const fillAddress = (addr: Address) => {
  shippingInfo.value.street = addr.street
  shippingInfo.value.city = addr.city
  shippingInfo.value.country = addr.country || 'Haïti'
  if (addr.whatsapp) shippingInfo.value.phone = addr.whatsapp

  if (addr.coordinates) {
    try {
      shippingInfo.value.coordinates = typeof addr.coordinates === 'string'
        ? JSON.parse(addr.coordinates)
        : addr.coordinates
    } catch {
      shippingInfo.value.coordinates = null
    }
  } else {
    shippingInfo.value.coordinates = null
  }

  shippingInfo.value.referencePoint = addr.reference_point || ''
}

watch(selectedAddressId, (newId) => {
  if (newId === 'new') {
    shippingInfo.value.street = ''
    shippingInfo.value.city = ''
    shippingInfo.value.referencePoint = ''
    shippingInfo.value.coordinates = null
    showShippingForm.value = true
  } else {
    const addr = savedAddresses.value.find(a => a.id === newId)
    if (addr) fillAddress(addr)
  }
})
</script>

<style scoped>
.checkout-page {
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

/* Premium modern inputs */
.premium-input {
  border: 1.5px solid #e5e7eb;
  border-radius: 12px;
  padding: 10px 14px;
  font-size: 13px;
  width: 100%;
  box-sizing: border-box;
  background-color: #ffffff;
  color: #1f2937;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
  font-weight: 500;
}

.premium-input:focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.08);
  outline: none;
}

.dark .premium-input {
  background-color: #111827;
  border-color: #374151;
  color: #f3f4f6;
}

.dark .premium-input:focus {
  border-color: #3b82f6;
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.15);
}

.premium-label {
  display: block;
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 1px;
  margin-bottom: 6px;
  color: #4b5563;
}

.dark .premium-label {
  color: #9ca3af;
}

/* Premium checkbox design */
.premium-checkbox {
  appearance: none;
  width: 16px;
  height: 16px;
  border: 1.5px solid #d1d5db;
  border-radius: 4px;
  background-color: #ffffff;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  position: relative;
  transition: background-color 0.1s ease, border-color 0.1s ease;
}

.dark .premium-checkbox {
  border-color: #4b5563;
  background-color: #1f2937;
}

.premium-checkbox:checked {
  background-color: #2563eb;
  border-color: #2563eb;
}

.dark .premium-checkbox:checked {
  background-color: #3b82f6;
  border-color: #3b82f6;
}

.premium-checkbox:checked::after {
  content: "";
  display: block;
  width: 4px;
  height: 8px;
  border: solid white;
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
  margin-bottom: 2px;
}
</style>
