import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

function fontDisplaySwapPlugin() {
  return {
    name: 'font-display-swap-plugin',
    transform(code: string, id: string) {
      if (id.endsWith('.css') || id.includes('.css?')) {
        let updated = code.replace(/font-display\s*:\s*(block|auto|fallback|optional)/gi, 'font-display: swap');
        updated = updated.replace(/@font-face\s*\{(?!\s*font-display:)/gi, '@font-face { font-display: swap; ');
        return updated;
      }
    },
    generateBundle(_options: any, bundle: any) {
      for (const file in bundle) {
        if (file.endsWith('.css')) {
          const chunk = bundle[file];
          if (chunk.type === 'asset' && typeof chunk.source === 'string') {
            let updated = chunk.source.replace(/font-display\s*:\s*(block|auto|fallback|optional)/gi, 'font-display: swap');
            updated = updated.replace(/@font-face\s*\{(?!\s*font-display:)/gi, '@font-face { font-display: swap; ');
            chunk.source = updated;
          }
        }
      }
    }
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    fontDisplaySwapPlugin(),
    vue(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        secure: false,
      },
      '/uploads': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        secure: false,
      }
    }
  },
  esbuild: {
    drop: mode === 'production' ? ['console', 'debugger'] : []
  },
  build: {
    modulePreload: true,
    cssCodeSplit: true,
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('chart.js') || id.includes('vue-chartjs')) {
              return 'charts';
            }
            if (id.includes('@fortawesome')) {
              return 'icons';
            }
            if (id.includes('axios') || id.includes('vue-i18n')) {
              return 'vendor-utils';
            }
          }
        }
      }
    }
  }
}))
