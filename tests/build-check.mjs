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
  const r = await globalThis.fetch('http://127.0.0.1:' + server.address().port + '/profile', {
    headers: { 'X-JobTracker': '1', Cookie: 'fixture=101' },
  })
  assert.equal(r.status, 401)
  assert.match(r.headers.get('cache-control'), /no-store/)
} finally {
  server.closeAllConnections()
  server.close()
}
