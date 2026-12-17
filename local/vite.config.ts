import { resolve } from 'node:path'
import { defineConfig, mergeConfig, type ViteDevServer } from 'vite'
import config from '../vite.config.ts'
import { localHttp } from './auth.ts'
import { seedLocal } from './credentials.ts'
import {
  copyLegacyDeletionMarkers,
  createLocalTable,
  localClient,
  localControl,
  localTable,
} from './db.ts'

export default defineConfig(async () => {
  const { raw, document } = localClient()
  await createLocalTable(raw, localTable)
  await createLocalTable(raw, localControl)
  await copyLegacyDeletionMarkers(document)
  await seedLocal(document)
  const handle = localHttp(document)
  return mergeConfig(config, {
    resolve: { alias: [{ find: /^\.\/auth$/, replacement: resolve('local/browser-auth.ts') }] },
    server: {
      host: '127.0.0.1',
      port: 5174,
      strictPort: true,
      cors: false,
      headers: { 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' },
      fs: { allow: ['local'] },
    },
    plugins: [
      {
        name: 'jobtracker-local-server',
        apply: 'serve',
        configureServer(server: ViteDevServer) {
          server.middlewares.use((req, res, next) => {
            if (req.headers.host !== '127.0.0.1:5174') {
              res.writeHead(403).end()
              return
            }
            if (req.url?.startsWith('/api/v1/')) {
              void handle(req, res)
              return
            }
            next()
          })
        },
      },
    ],
  })
})
