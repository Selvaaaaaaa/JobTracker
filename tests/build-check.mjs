import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { env } from 'node:process'

for (const dir of ['client/dist', 'backend/dist']) {
  for (const path of readdirSync(dir, { recursive: true })) {
    if (!/\.(c?js|html)$/.test(path)) continue
    const text = readFileSync(join(dir, path), 'utf8')
    assert.doesNotMatch(
      text,
      /fixture=101|isolated-test-api|@example\.test|Email and authentication simulated|jobtracker_local|JobTrackerLocal|\/local\/session/,
    )
  }
}
env.JOBTRACKER_ORIGIN = 'https://example.test'
env.USER_POOL_ID = 'ap-south-1_example'
env.USER_POOL_CLIENT_ID = 'testclient'
env.TABLE_NAME = 'unused-test-table'
env.CONTROL_TABLE_NAME = 'unused-control-table'
const { handler } = createRequire(import.meta.url)('../backend/dist/index.cjs')
{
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
    ['/export/page', 'POST'],
    ['/cleanup', 'POST'],
    ['/password-reset', 'POST'],
    ['/account', 'DELETE'],
    ['/logout', 'POST'],
  ]
  // Exercise the compiled Lambda without AWS credentials, SDK calls or network traffic.
  for (const [path, methods] of routes) {
    for (const method of methods.split(' ')) {
      for (const authorizer of [undefined, { jwt: { claims: { sub: 'simulated' } } }]) {
        const result = await handler({
          version: '2.0',
          rawPath: '/api/v1' + path,
          rawQueryString: '',
          headers: { 'x-jobtracker': '1', cookie: 'fixture=101', origin: env.JOBTRACKER_ORIGIN },
          requestContext: { http: { method }, authorizer },
        })
        assert.equal(result.statusCode, 401, method + ' ' + path)
        assert.match(result.headers['Cache-Control'], /no-store/)
        assert.deepEqual(JSON.parse(result.body), { error: 'Sign in required.' })
      }
    }
  }
}
