import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: process.env.AW_CANDIDATE ? 'test-results/candidate/dist' : 'dist',
    target: 'es2022',
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 650,
  },
  server: {
    host: '127.0.0.1',
    port: 5187,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:' + (process.env.AGENTWORKS_PORT || 5186), changeOrigin: true } },
  },
})
