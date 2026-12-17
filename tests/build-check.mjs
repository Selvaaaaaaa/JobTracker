import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { env } from 'node:process'

for (const dir of ['client/dist', 'functions/jobtracker_api/dist']) {
  for (const path of readdirSync(dir, { recursive: true })) {
    if (!/\.(js|html)$/.test(path)) continue
    const text = readFileSync(join(dir, path), 'utf8')
    assert.doesNotMatch(
      text,
      /fixture=101|isolated-test-api|@example\.test|Email and authentication simulated/,
    )
  }
}
env.JOBTRACKER_ORIGIN = 'https://example.test'
const handler = createRequire(import.meta.url)('../functions/jobtracker_api')
const server = createServer(handler)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
try {
  const base = 'http://127.0.0.1:' + server.address().port
  const item = '/applications/00000000-0000-4000-8000-000000000001'
  const routes = [
    ['/profile', 'GET POST PATCH'],
    ['/applications', 'GET POST'],
    ['/applications/search', 'POST'],
    [item, 'GET PATCH DELETE'],
    [item + '/status', 'PATCH'],
    [item + '/history', 'GET'],
    ['/dashboard', 'GET'],
    ['/analytics', 'GET POST'],
    ['/export', 'GET'],
    ['/password-reset', 'POST'],
    ['/account', 'DELETE'],
  ]
  // Only exercise the compiled handler on loopback. No Catalyst credentials or network calls.
  for (const prefix of ['', '/api/v1', '/server/jobtracker_api']) {
    for (const [path, methods] of routes) {
      for (const method of methods.split(' ')) {
        const r = await globalThis.fetch(base + prefix + path, {
          method,
          headers: { 'X-JobTracker': '1', Cookie: 'fixture=101', Origin: env.JOBTRACKER_ORIGIN },
        })
        assert.equal(r.status, 401, method + ' ' + prefix + path)
        assert.match(r.headers.get('cache-control'), /no-store/)
        assert.deepEqual(await r.json(), { error: 'Sign in required.' })
      }
    }
  }
} finally {
  server.closeAllConnections()
  server.close()
}
