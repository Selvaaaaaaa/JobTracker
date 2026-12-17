import { randomUUID } from 'node:crypto'
import { readFile, unlink } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import { once } from 'node:events'
import { DeleteTableCommand } from '@aws-sdk/client-dynamodb'
import { BatchWriteCommand, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { dynamo } from '../backend/src/dynamo'
import { sessionRevocations } from '../backend/src/session'
import { Workspace } from '../backend/src/store'
import { localHttp } from '../local/auth'
import { authKey, passwordDigest } from '../local/credentials'
import { createLocalTable, localClient, localOrigin } from '../local/db'
import { blank, initial } from '../shared/model'

const enabled = process.env.JOBTRACKER_TEST_DYNAMODB === '1'

describe.skipIf(!enabled)('HTTP authentication with DynamoDB Local', { timeout: 15_000 }, () => {
  const table = 'JobTrackerTest' + randomUUID().replaceAll('-', '')
  const control = table + 'Control'
  const candidate = table + 'Restored'
  const { raw, document } = localClient(Number(process.env.JOBTRACKER_TEST_DYNAMODB_PORT ?? '8765'))
  const a = { email: 'integration-a@example.test', id: randomUUID(), password: randomUUID() }
  const b = { email: 'integration-b@example.test', id: randomUUID(), password: randomUUID() }
  const recordId = randomUUID()
  let clock = Date.now()
  let base: string
  let createdTable = false
  let createdControl = false
  let createdCandidate = false
  const server = createServer(localHttp(document, table, () => clock, 3600, control))

  beforeAll(async () => {
    await createLocalTable(raw, table)
    createdTable = true
    await createLocalTable(raw, control)
    createdControl = true
    for (const identity of [a, b]) {
      const salt = randomUUID()
      const digest = await passwordDigest(identity.password, salt)
      await document.send(
        new PutCommand({
          TableName: table,
          Item: {
            ...authKey(identity.email),
            id: identity.id,
            salt,
            digest: digest.toString('hex'),
            generation: 1,
          },
        }),
      )
    }
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('No test server address')
    base = 'http://127.0.0.1:' + address.port + '/api/v1'
  })

  afterAll(async () => {
    if (server.listening) {
      server.closeAllConnections()
      server.close()
    }
    if (createdTable) await raw.send(new DeleteTableCommand({ TableName: table }))
    if (createdControl) await raw.send(new DeleteTableCommand({ TableName: control }))
    if (createdCandidate) await raw.send(new DeleteTableCommand({ TableName: candidate }))
    raw.destroy()
  })

  function call(
    path: string,
    method = 'GET',
    cookie = '',
    account = '',
    body?: unknown,
    extra = {},
  ) {
    const payload = body ? JSON.stringify(body) : undefined
    return new Promise<Response>((finish, reject) => {
      const outgoing = request(
        base + path,
        {
          method,
          headers: {
            Host: '127.0.0.1:5174',
            Origin: localOrigin,
            'X-JobTracker': '1',
            Cookie: cookie,
            'X-Workspace': account,
            ...extra,
            ...(payload
              ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
              : {}),
          },
        },
        (incoming) => {
          let text = ''
          incoming.setEncoding('utf8')
          incoming.on('data', (chunk: string) => {
            text += chunk
          })
          incoming.on('end', () => {
            const headers = new Headers()
            for (const [key, value] of Object.entries(incoming.headers))
              if (value !== undefined)
                headers.set(key, Array.isArray(value) ? value.join(', ') : value)
            const status = incoming.statusCode ?? 500
            finish(new Response(status === 204 ? null : text, { status, headers }))
          })
          incoming.on('error', reject)
        },
      )
      outgoing.on('error', reject)
      outgoing.end(payload)
    })
  }

  async function login(identity: { email: string; password: string }) {
    const response = await call('/local/session', 'POST', '', '', {
      email: identity.email,
      password: identity.password,
    })
    expect(response.status).toBe(204)
    const cookie = response.headers.get('set-cookie')!
    expect(cookie).toMatch(/HttpOnly; SameSite=Strict; Path=\/api\/v1/)
    const session = cookie.split(';')[0]
    const profile = await (await call('/profile', 'GET', session)).json()
    return { session, account: profile.account as string }
  }

  it('rejects anonymous, cross-origin and expired sessions and revokes explicit logout', async () => {
    expect((await call('/profile')).status).toBe(401)
    expect((await call('/profile', 'GET', 'jobtracker_local=' + 'a'.repeat(43))).status).toBe(401)
    const payload = { email: a.email, password: a.password }
    expect(
      (await call('/local/session', 'POST', '', '', payload, { Origin: 'https://example.test' }))
        .status,
    ).toBe(403)
    expect(
      (await call('/local/session', 'POST', '', '', { ...payload, password: 'incorrect' })).status,
    ).toBe(401)
    const { session, account } = await login(a)
    expect((await call('/logout', 'POST', session, account)).status).toBe(200)
    expect((await call('/profile', 'GET', session)).status).toBe(401)
    const next = await login(a)
    clock += 3600_001
    expect((await call('/profile', 'GET', next.session)).status).toBe(401)
  })

  it('isolates workspaces, commits one concurrent status update and drains paged account data', async () => {
    const first = await login(a)
    const second = await login(b)
    for (const [identity, username] of [
      [first, 'alpha_local'],
      [second, 'bravo_local'],
    ] as const) {
      const r = await call('/profile', 'POST', identity.session, identity.account, {
        username,
        displayName: username,
        timeZone: 'UTC',
      })
      expect(r.status).toBe(201)
    }
    const record = { ...blank('2025-01-01'), company: 'Alpha private', title: 'Engineer' }
    const created = await call('/applications', 'POST', first.session, first.account, record, {
      'Idempotency-Key': recordId,
    })
    expect(created.status).toBe(201)
    const path = '/applications/' + recordId
    expect((await call(path, 'GET', second.session, second.account)).status).toBe(404)
    expect(
      (await call(path, 'DELETE', second.session, second.account, undefined, { 'If-Match': '1' }))
        .status,
    ).toBe(404)
    expect((await call(path + '/history', 'GET', second.session, second.account)).status).toBe(404)
    expect(
      await (await call('/export', 'GET', second.session, second.account)).text(),
    ).not.toContain('Alpha private')
    const changes = await Promise.all(
      ['Interview Scheduled', 'Offer Received'].map((status) =>
        call(
          path + '/status',
          'PATCH',
          first.session,
          first.account,
          { status, note: 'Synthetic note' },
          { 'If-Match': '1' },
        ),
      ),
    )
    expect(changes.map((r) => r.status).sort()).toEqual([200, 409])
    expect(
      await (await call(path + '/history', 'GET', first.session, first.account)).json(),
    ).toHaveLength(2)
    const db = dynamo(document, table, control, a.id)
    const current = await db.get(recordId)
    if (!current || current === 'deleted') throw Error('Missing snapshot')
    for (let page = 0; page < 12; page++) {
      await document.send(
        new BatchWriteCommand({
          RequestItems: {
            [table]: Array.from({ length: 21 }, () => {
              const id = randomUUID()
              return {
                PutRequest: {
                  Item: { pk: 'USER#' + a.id, sk: 'APP#' + id, record: { ...current, id } },
                },
              }
            }),
          },
        }),
      )
    }
    expect((await db.list()).length).toBe(253)
    const page = await call('/applications/search', 'POST', first.session, first.account, {
      ...initial,
      page: 13,
    })
    const results = await page.json()
    expect(results.total).toBe(253)
    expect(results.items).toHaveLength(13)
    const filtered = await call('/applications/search', 'POST', first.session, first.account, {
      ...initial,
      term: 'not in workspace',
    })
    expect(await filtered.json()).toMatchObject({ total: 0 })
    const exportParts: string[] = []
    let cursor: string | undefined
    do {
      const chunk = await call(
        '/export/page',
        'POST',
        first.session,
        first.account,
        cursor ? { cursor } : {},
      )
      expect(chunk.status).toBe(200)
      const next: { text: string; cursor?: string } = await chunk.json()
      exportParts.push(next.text)
      expect(next.cursor === undefined || next.cursor !== cursor).toBe(true)
      cursor = next.cursor
    } while (cursor)
    expect(exportParts.length).toBeGreaterThan(4)
    const output = exportParts.join('')
    expect(output.match(/"Alpha private"/g)).toHaveLength(253)
    expect(output.match(/company,title/g)).toHaveLength(1)
    const original = await call('/export', 'GET', first.session, first.account)
    expect(output).toBe(Buffer.from(await original.arrayBuffer()).toString('utf8'))
    clock += 301_000
    expect(
      (await call('/account', 'DELETE', first.session, first.account, { confirm: a.email })).status,
    ).toBe(403)
    const fresh = await login(a)
    expect(
      (await call('/account', 'DELETE', fresh.session, fresh.account, { confirm: b.email })).status,
    ).toBe(422)
    const erase = () =>
      call('/account', 'DELETE', fresh.session, fresh.account, { confirm: a.email })
    expect((await erase()).status).toBe(503)
    expect(await db.list()).toEqual([])
    for (let attempt = 0; attempt < 15; attempt++) {
      const response = await erase()
      if (response.status === 200) break
      expect(response.status).toBe(503)
    }
    expect(await db.list()).toEqual([])
    expect(await db.history(recordId, 2)).toEqual([])
    expect((await call('/profile', 'GET', fresh.session)).status).toBe(401)
    expect((await call('/profile', 'GET', second.session)).status).toBe(200)
  })

  it('uses the development mailbox to reset a password and revoke existing sessions', async () => {
    const { session, account } = await login(b)
    const mailbox = '.local-data/' + b.email + '.reset.json'
    try {
      expect((await call('/password-reset', 'POST', session, account, {})).status).toBe(200)
      const { code } = JSON.parse(await readFile(mailbox, 'utf8'))
      const password = randomUUID()
      expect(
        (await call('/password-reset', 'POST', session, account, { code, password })).status,
      ).toBe(200)
      expect((await call('/profile', 'GET', session)).status).toBe(401)
      expect(
        (await call('/local/session', 'POST', '', '', { email: b.email, password: b.password }))
          .status,
      ).toBe(401)
      const changed = await login({ email: b.email, password })
      expect(
        (
          await call('/password-reset', 'POST', changed.session, changed.account, {
            code,
            password,
          })
        ).status,
      ).toBe(422)
    } finally {
      await unlink(mailbox).catch(() => {})
    }
  })

  it('replays durable cleanup and blocks deleted data restored from a stale snapshot', async () => {
    const user = randomUUID()
    const id = randomUUID()
    const other = randomUUID()
    const account = {
      username: 'recovery_test',
      displayName: 'Synthetic recovery',
      timeZone: 'UTC',
    }
    const payload = { ...blank('2025-01-01'), title: 'Engineer', company: 'Temporary backup' }
    const primary = dynamo(document, table, control, user)
    const workspace = new Workspace(primary)
    await workspace.saveProfile(account, true)
    await workspace.create(payload, id)
    await workspace.create({ ...payload, company: 'Still retained' }, other)
    await createLocalTable(raw, candidate)
    createdCandidate = true
    const stale = dynamo(document, candidate, control, user)
    const quarantined = new Workspace(stale)
    await quarantined.saveProfile(account, true)
    await quarantined.create(payload, id)
    await quarantined.create({ ...payload, company: 'Still retained' }, other)
    // The hide transaction commits, then the original process disappears.
    await primary.markDeleted(id, 1)
    const restarted = dynamo(document, table, control, user)
    await expect(restarted.pendingDeletion()).resolves.toBe(id)
    await expect(quarantined.one(id)).rejects.toMatchObject({ status: 404 })
    expect((await stale.list()).map((row) => row.id)).toEqual([other])
    expect((await stale.exportPage()).records.map((row) => row.id)).toEqual([other])
    expect(await stale.history(id, 1)).toEqual([])
    await expect(quarantined.create(payload, id)).rejects.toMatchObject({ status: 409 })
    await stale.reconcileRestoredOwner()
    await stale.reconcileRestoredOwner()
    expect(
      (
        await document.send(
          new GetCommand({
            TableName: candidate,
            Key: { pk: 'USER#' + user, sk: 'APP#' + id },
          }),
        )
      ).Item,
    ).toBeUndefined()
    await expect(restarted.pendingDeletion()).resolves.toBe(id)
    await expect(new Workspace(restarted).resumeDeletion()).resolves.toBe(false)
    await expect(new Workspace(restarted).delete(id, 1)).resolves.toBe(true)
    // The durable marker survives queue acknowledgement and still fences the backup.
    await expect(quarantined.one(id)).rejects.toMatchObject({ status: 404 })
    await restarted.erase()
    expect(await stale.profile()).toEqual({ deleting: true })
    expect(await stale.list()).toEqual([])
    expect((await stale.exportPage()).records).toEqual([])
    expect(await stale.history(other, 1)).toEqual([])
    await expect(quarantined.create(payload, randomUUID())).rejects.toMatchObject({ status: 409 })
    await stale.reconcileRestoredOwner()
    expect(
      (
        await document.send(
          new GetCommand({
            TableName: candidate,
            Key: { pk: 'NAME#' + account.username, sk: 'CLAIM' },
          }),
        )
      ).Item,
    ).toBeUndefined()
  })

  it('stores a monotonic reset cutoff independently of the restorable data table', async () => {
    const user = randomUUID()
    const sessions = sessionRevocations(document, control)
    expect(await sessions.cutoff(user)).toBe(0)
    await Promise.all([sessions.revokeThrough(user, 300), sessions.revokeThrough(user, 250)])
    expect(await sessionRevocations(document, control).cutoff(user)).toBe(300)
  })
})
