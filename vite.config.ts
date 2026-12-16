import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig({
  root: 'client',
  base: '/app/',
  plugins: [react(), tailwind()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'validation', test: /node_modules[\\/]zod[\\/]/ }] },
      },
    },
  },
  server: {
    fs: {
      allow: ['client', 'shared', 'node_modules'],
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.catalystrc'],
    },
  },
})
