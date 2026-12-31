import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': `${import.meta.dirname}/src`,
    },
  },
  build: {
    // The remaining entry chunk is vendor code (Supabase client,
    // React, date-fns) that cannot be split further; route-level
    // chunks are already lazy-loaded. Gzip payload is ~165 kB.
    chunkSizeWarningLimit: 650,
  },
})
