import { createServer, IncomingMessage } from 'node:http'
import { Socket } from 'node:net'
import { Workspace } from '../functions/jobtracker_api/src/store'
import { once } from 'node:events'
import { afterAll, beforeAll, it, expect, describe, vi } from 'vitest'
import { api } from '../functions/jobtracker_api/src/http'
import { memory } from './memory'
import { blank, today, entry } from '../shared/model'
import { metrics } from '../shared/metrics'

const auth = memory(),
  origin = 'https://example.test'
const server = createServer(api(auth, origin))
const a = '101',
  b = '202',
  accounts: Record<string, string> = {}
let url = ''
async function call(
  user: string,
  path: string,
  method = 'GET',
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const response = await fetch(url + path, {
    method,
    headers: {
      Origin: origin,
      Cookie: 'fixture=' + user,
      'X-JobTracker': '1',
      'X-Workspace': accounts[user] ?? '',
      'Content-Type': 'application/json',
      'If-Match': '1',
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  expect(response.headers.get('cache-control')).toContain('no-store')
  return { code: response.status, text: await response.text() }
}
const key = crypto.randomUUID(),
  path = '/applications/' + key
const data = {
  ...blank('2025-01-01'),
  company: 'Private B',
  title: 'Engineer',
  notes: '=privateFormula',
  email: 'b@example.test',
  status: 'Offer Received',
}
it('hides interrupted deletions and retries only the remaining private revisions', async () => {
  const req = new IncomingMessage(new Socket())
  req.headers.cookie = 'fixture=101'
  const { db } = await memory()(req)
  const workspace = new Workspace(db)
  const fields = entry.parse(data)
  const id = await workspace.create(fields)
  const other = await workspace.create(fields)
  await workspace.update(id, 1, { status: 'Applied' }, 'Private timeline')
  const remove = db.remove
  db.remove = async (table, ids) => {
    await remove(table, ids.slice(0, 1))
    throw new Error('Interrupted')
  }
  await expect(workspace.delete(id, 2)).rejects.toThrow('Interrupted')
  expect((await workspace.read()).map((app) => app.id)).toEqual([other])
  await expect(workspace.one(id)).rejects.toMatchObject({ status: 404 })
  await expect(workspace.create(fields, id)).rejects.toMatchObject({ status: 409 })
  db.remove = remove
  await workspace.delete(id, 2)
  await workspace.delete(id, 2)
  await expect(workspace.create(fields, id)).rejects.toMatchObject({ status: 409 })
  // Simulate an in-flight insert that passed the initial check before deletion.
  await expect(workspace.commit(id, 1, fields)).rejects.toMatchObject({ status: 409 })
  expect(await db.read('Application_Revisions', id)).toEqual([
    expect.objectContaining({ Kind: 'delete', Changes: '{}', Change_Note: ' ' }),
  ])
  expect((await workspace.one(other)).version).toBe(1)
})
beforeAll(async () => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No port')
  url = 'http://127.0.0.1:' + address.port + '/api/v1'
  for (const user of [a, b]) {
    accounts[user] = JSON.parse((await call(user, '/profile')).text).account
    expect(
      (
        await call(user, '/profile', 'POST', {
          username: 'account' + user,
          displayName: 'person' + user,
          timeZone: 'Asia/Kolkata',
        })
      ).code,
    ).toBe(201)
  }
  expect((await call(b, '/applications', 'POST', data, { 'Idempotency-Key': key })).code).toBe(201)
})
afterAll(() => {
  server.closeAllConnections()
  server.close()
})
describe('authorization via HTTP with isolated mock identities and database', () => {
  it.each([
    [path, 'GET'],
    [path, 'PATCH'],
    [path, 'DELETE'],
    [path + '/history', 'GET'],
    [path + '/status', 'PATCH'],
  ])('denies other owner %s %s', async (p, method) => {
    const r = await call(a, p, method, method === 'PATCH' ? { status: 'Applied' } : undefined)
    expect(r.code).toBe(404)
  })
  it.each(['/profile', '/dashboard', '/analytics', '/applications', '/export'])(
    'only returns the current workspace at %s',
    async (p) => {
      const r = await call(a, p)
      expect(r.code).toBe(200)
      expect(r.text).not.toMatch(/Private B|person202|privateFormula|b@example/)
      if (p === '/analytics' || p === '/dashboard') expect(JSON.parse(r.text).total).toBe(0)
      expect((await call(a, p + '?owner=' + b)).code).toBe(400)
    },
  )
  it.each([
    '/profile',
    '/dashboard',
    '/analytics',
    '/applications',
    '/export',
    path,
    path + '/history',
  ])('denies anonymous access to %s', async (p) => {
    expect((await call('', p)).code).toBe(401)
  })
  it('blocks mass assignment, invalid identifiers, cross-site requests, stale workspace and duplicate inserts', async () => {
    expect((await call(b, path, 'PATCH', { Owner_ID: a })).code).toBe(422)
    expect((await call(a, '/applications/invalid')).code).toBe(422)
    expect(
      (await call(a, '/applications', 'GET', undefined, { Origin: 'https://other.test' })).code,
    ).toBe(403)
    expect((await call(a, '/export', 'GET', undefined, { 'X-Workspace': accounts[b] })).code).toBe(
      401,
    )
    expect((await call(b, '/applications', 'POST', data, { 'Idempotency-Key': key })).code).toBe(
      409,
    )
    expect(
      (
        await call(a, '/profile', 'PATCH', {
          username: 'ACCOUNT202',
          displayName: 'A',
          timeZone: 'UTC',
        })
      ).code,
    ).toBe(409)
  })
  it('exports CSV with dangerous prefixes escaped', async () => {
    expect((await call(b, '/export')).text).toContain('"\'=privateFormula"')
  })
  it('records one transition under concurrent edits', async () => {
    const result = await Promise.all(
      ['Shortlisted', 'Rejected'].map((status) =>
        call(b, path + '/status', 'PATCH', { status, note: 'Checked' }),
      ),
    )
    expect(result.map((r) => r.code).sort()).toEqual([200, 409])
    const history = JSON.parse((await call(b, path + '/history')).text)
    expect(history).toHaveLength(2)
    expect(history[1].from).toBe('Offer Received')
    expect(history[1].to).toBe(JSON.parse((await call(b, path)).text).status)
    expect(JSON.parse((await call(b, '/analytics')).text).offers).toBe(1)
  })
  it('failure during change does not commit a partial event or leak error details', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = createServer(
      api(async (req) => {
        const id = await auth(req)
        id.db.insert = async () => {
          throw new Error('sensitive')
        }
        return id
      }, origin),
    )
    broken.listen(0, '127.0.0.1')
    await once(broken, 'listening')
    const address = broken.address()
    if (!address || typeof address === 'string') throw new Error()
    const saved = url
    try {
      url = 'http://127.0.0.1:' + address.port + '/api/v1'
      const r = await call(
        b,
        path + '/status',
        'PATCH',
        { status: 'Joined', note: 'secret' },
        { 'If-Match': '2' },
      )
      expect(r.code).toBe(503)
      expect(r.text).not.toMatch(/sensitive|secret/)
      expect(JSON.parse((await call(b, path + '/history')).text)).toHaveLength(2)
    } finally {
      url = saved
      broken.closeAllConnections()
      broken.close()
      spy.mockRestore()
    }
  })
  it('checks email and identity for account erasure', async () => {
    expect((await call(a, '/account', 'DELETE', { confirm: '202@example.test' })).code).toBe(422)
    expect((await call(b, '/account', 'DELETE', { confirm: '202@example.test' })).code).toBe(200)
    expect((await call(b, '/profile')).code).toBe(401)
    expect((await call(a, '/profile')).code).toBe(200)
  })
})
it('distinguishes calendar dates, rejects unsafe links and handles empty analytics', () => {
  expect(today('Asia/Kolkata', new Date('2026-01-01T20:00Z'))).toBe('2026-01-02')
  expect(entry.safeParse({ ...data, url: 'javascript:alert(1)' }).success).toBe(false)
  expect(entry.safeParse({ ...data, applied: '2026-02-29' }).success).toBe(false)
  expect(metrics([], '2026-01-02').total).toBe(0)
})
