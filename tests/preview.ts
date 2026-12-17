import { resolve } from 'node:path'
import { defineConfig, mergeConfig } from 'vite'
import config from '../vite.config.ts'
import { api } from '../backend/src/http.ts'
import { memory } from './memory.ts'
import { fixtureOrigin as origin, fixturePort } from './fixture-origin.ts'
const handle = api(memory(), origin)
export default mergeConfig(
  config,
  defineConfig({
    resolve: { alias: [{ find: /^\.\/auth$/, replacement: resolve('tests/local-auth.ts') }] },
    server: { host: '127.0.0.1', port: fixturePort, strictPort: true, cors: false },
    plugins: [
      {
        name: 'isolated-test-api',
        transformIndexHtml(html) {
          return html.replace(
            '<body>',
            '<body><div role="note" style="padding:6px;text-align:center;background:#fff1c6;color:#493000;position:relative;z-index:1">Local demo · Synthetic data only · Email and authentication simulated</div>',
          )
        },
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.headers.host !== new URL(origin).host) {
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
  }),
)
