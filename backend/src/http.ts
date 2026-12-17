import type { IncomingHttpHeaders } from 'node:http'
import type { Readable } from 'node:stream'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  entry,
  change,
  profile,
  search,
  today,
  initial,
  type Application,
} from '../../shared/model.ts'
import { dashboard, list, metrics } from '../../shared/metrics.ts'
import { Failure, missing, Workspace, type Identity } from './store.ts'

export type ApiRequest = Pick<Readable, 'setEncoding' | typeof Symbol.asyncIterator> & {
  method?: string
  url?: string
  headers: IncomingHttpHeaders
}
type ApiResponse = {
  setHeader(name: string, value: string): void
  writeHead(status: number, headers: Record<string, string>): void
  end(body: string): void
}
export type Authenticate = (req: ApiRequest) => Promise<Identity>
function parse<T extends z.ZodType>(schema: T, input: unknown) {
  const result = schema.safeParse(input)
  if (!result.success) throw new Failure(422, 'Check the submitted fields.')
  return result.data
}
export async function json(req: ApiRequest) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new Failure(415, 'Expected JSON.')
  let body = ''
  req.setEncoding('utf8')
  for await (const part of req) {
    body += part
    if (body.length > 24000) throw new Failure(413, 'Request too large.')
  }
  try {
    return JSON.parse(body) as unknown
  } catch {
    throw new Failure(400, 'Invalid JSON.')
  }
}
export function csv(records: Omit<Application, 'history'>[], header = true) {
  const keys = [...Object.keys(entry.shape), 'created', 'updated'] as (keyof Omit<
    Application,
    'history'
  >)[]
  const cell = (v: string) =>
    '"' +
    (/^(?:[\t\r\n]|[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－])/u.test(v) ? "'" : '') +
    v.replaceAll('"', '""') +
    '"'
  return (
    (header ? '\ufeff' + keys.join(',') + '\r\n' : '') +
    records.map((a) => keys.map((k) => cell(String(a[k]))).join(',') + '\r\n').join('')
  )
}
const range = z.strictObject({
  start: z.iso.date().or(z.literal('')),
  end: z.iso.date().or(z.literal('')),
})
function validateRange({ start, end }: z.infer<typeof range>) {
  if (end && start > end) throw new Failure(422, 'Check the date range.')
}
export function api(authenticate: Authenticate, origin: string) {
  return async (req: ApiRequest, res: ApiResponse) => {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
    res.setHeader('Referrer-Policy', 'no-referrer')
    function send(value: unknown, status = 200) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(value))
    }
    try {
      const method = req.method
      if (!origin || new URL(origin).origin !== origin) throw new Error('Missing origin')
      if (
        req.headers['x-jobtracker'] !== '1' ||
        (req.headers.origin && req.headers.origin !== origin) ||
        (method !== 'GET' && req.headers.origin !== origin)
      )
        throw new Failure(403, 'Request denied.')
      const identity = await authenticate(req)
      if (!z.uuid().safeParse(identity.user).success) throw new Failure(401, 'Sign in required.')
      const account = createHash('sha256')
        .update('jobtracker:' + identity.user)
        .digest('hex')
      const store = new Workspace(identity.db)
      const path = (req.url ?? '').replace(/^\/api\/v1(?=\/)/, '')
      if (path.includes('?')) throw new Failure(400, 'Unexpected parameters.')
      if (path === '/logout' && method === 'POST') {
        await identity.logout()
        return send({ ok: true })
      }
      if (!(method === 'GET' && path === '/profile') && req.headers['x-workspace'] !== account)
        throw new Failure(401, 'Workspace changed. Sign in again.')
      if (path === '/account' && method === 'DELETE') {
        const { confirm } = parse(z.strictObject({ confirm: z.string() }), await json(req))
        if (confirm !== identity.email) throw new Failure(422, 'Enter your account email.')
        if (!identity.deleteVerified)
          throw new Failure(403, 'A verified fresh sign-in is required before account deletion.')
        await store.erase(identity.deleteVerified)
        return send({ deleted: true })
      }
      const state = await identity.db.profile()
      const p = state && !state.deleting ? state.profile : null
      if (method === 'GET' && path === '/profile')
        return send({
          email: identity.email,
          profile: p,
          account,
          deleting: state?.deleting === true,
          cleanupPending: Boolean(p && (await identity.db.pendingDeletion())),
        })
      if (state?.deleting) throw new Failure(403, 'Account deletion in progress.')
      if (path === '/profile') {
        if (method === 'POST' || method === 'PATCH') {
          const data = parse(profile, await json(req))
          await store.saveProfile(data, method === 'POST')
          return send(
            { profile: data, account, email: identity.email },
            method === 'POST' ? 201 : 200,
          )
        }
      }
      if (path === '/password-reset' && method === 'POST') {
        const data = parse(
          z.union([
            z.strictObject({
              code: z.string().regex(/^\d{6}$/),
              password: z.string().min(12).max(256),
            }),
            z.strictObject({}),
          ]),
          await json(req),
        )
        await identity.reset(
          data.code && data.password ? { code: data.code, password: data.password } : undefined,
        )
        return send({ ok: true })
      }
      if (!p) throw new Failure(403, 'Complete your profile.')
      if (path === '/cleanup' && method === 'POST')
        return send({ pending: await store.resumeDeletion() })
      const day = today(p.timeZone)
      if (path === '/applications' && method === 'POST') {
        const data = parse(entry, await json(req))
        const key = parse(z.uuidv4(), req.headers['idempotency-key'])
        if (data.applied > day) throw new Failure(422, 'Application date cannot be in the future.')
        return send({ id: await store.create(data, key) }, 201)
      }
      const match = path.match(/^\/applications\/([^/]+)(\/status|\/history)?$/)
      if (match && path !== '/applications/search') {
        const id = parse(z.uuidv4(), match[1])
        const action = match[2]
        if (method === 'GET' && action !== '/status') {
          const app = await store.one(id)
          return send(action ? app.history : app)
        }
        if (action !== '/history' && (method === 'PATCH' || (!action && method === 'DELETE'))) {
          const expected = parse(
            z.coerce
              .number()
              .int()
              .positive()
              .max(Number.MAX_SAFE_INTEGER - 1),
            req.headers['if-match'],
          )
          if (method === 'DELETE') {
            const done = await store.delete(id, expected)
            return send({ deleted: true, cleanupPending: !done })
          }
          const body = await json(req)
          if (action) {
            const data = parse(change, body)
            await store.update(id, expected, { status: data.status }, data.note)
          } else {
            const data = parse(entry.partial(), body)
            if (data.applied && data.applied > day)
              throw new Failure(422, 'Application date cannot be in the future.')
            await store.update(id, expected, data, '')
          }
          return send({ id })
        }
      }
      if (
        (path === '/applications' && method === 'GET') ||
        (path === '/applications/search' && method === 'POST')
      ) {
        const q = method === 'GET' ? initial : parse(search, await json(req))
        validateRange(q)
        return send(list(await store.read(), q, day))
      }
      if (path === '/dashboard' && method === 'GET') return send(dashboard(await store.read(), day))
      if (path === '/analytics' && (method === 'GET' || method === 'POST')) {
        const r = method === 'GET' ? { start: '', end: '' } : parse(range, await json(req))
        validateRange(r)
        return send(
          metrics(
            (await store.read()).filter(
              (a) => a.applied >= r.start && (!r.end || a.applied <= r.end),
            ),
            day,
          ),
        )
      }
      if (path === '/export/page' && method === 'POST') {
        const { cursor } = parse(z.strictObject({ cursor: z.uuidv4().optional() }), await json(req))
        const page = await identity.db.exportPage(cursor)
        return send({ text: csv(page.records, !cursor), cursor: page.cursor })
      }
      if (path === '/export' && method === 'GET') {
        // Retain the original endpoint for small clients. The browser uses bounded pages.
        const chunks: string[] = []
        let bytes = 0
        let cursor: string | undefined
        do {
          const page = await identity.db.exportPage(cursor)
          const text = csv(page.records, !cursor)
          bytes += Buffer.byteLength(text)
          if (bytes > 4_000_000)
            throw new Failure(413, 'Use the paginated export for this workspace.')
          chunks.push(text)
          cursor = page.cursor
        } while (cursor)
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="jobtracker.csv"',
        })
        return res.end(chunks.join(''))
      }
      missing()
    } catch (e) {
      if (e instanceof Failure) return send({ error: e.message }, e.status)
      console.error('JobTracker request failed')
      return send({ error: 'Workspace unavailable. Please retry.' }, 503)
    }
  }
}
