import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'path'

export default defineConfig(({ mode }) => ({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5174,
    host: true,
    hmr: {
      clientPort: 5174,
      host: 'localhost',
      overlay: false
    }
  },
  esbuild: {
    drop: mode === 'production' ? ['debugger'] : []
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (
              id.includes('/node_modules/vue/') ||
              id.includes('/node_modules/@vue/') ||
              id.includes('/node_modules/vue-router/') ||
              id.includes('/node_modules/pinia/')
            ) {
              return 'vue-core';
            }
            if (id.includes('apexcharts') || id.includes('chart.js') || id.includes('jsvectormap')) {
              return 'charts';
            }
            if (id.includes('jspdf') || id.includes('html2canvas') || id.includes('canvg')) {
              return 'pdf-utils';
            }
            if (id.includes('html5-qrcode') || id.includes('zxing')) {
              return 'qr-utils';
            }
            if (id.includes('flatpickr')) {
              return 'date-utils';
            }
            return 'vendor';
          }
        }
      }
    }
  },
}))
