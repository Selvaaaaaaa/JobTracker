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
        codeSplitting: {
          groups: [
            { name: 'validation', test: /node_modules[\\/]zod[\\/]/ },
            { name: 'oidc', test: /node_modules[\\/]oidc-client-ts[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    fs: {
      allow: ['client', 'shared', 'node_modules'],
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/.aws/**',
        '**/.local-data/**',
        '**/.local-archive/**',
      ],
    },
  },
})
