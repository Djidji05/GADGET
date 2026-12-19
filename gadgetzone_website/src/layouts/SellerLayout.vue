<template>
  <div class="seller-portal-scope">
    <!-- Fixed Left Sidebar (Desktop lg+) -->
    <div class="hidden lg:block">
      <SellerSidebar :isLayout="true" />
      <div class="fixed top-0 left-64 right-0 z-50 h-16">
        <SellerNavbar />
      </div>
    </div>

    <!-- Single Responsive Content Area (avoids double-mounting seller pages) -->
    <div class="lg:ml-64 lg:mt-16 pb-24 lg:pb-0 min-h-screen bg-slate-50 dark:bg-gray-950 transition-colors duration-300 overflow-x-hidden w-full lg:w-auto max-w-full">
      <main class="lg:p-8">
        <router-view></router-view>
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import SellerSidebar from '@/components/seller/SellerSidebar.vue';
import SellerNavbar from '@/components/seller/SellerNavbar.vue';
</script>
