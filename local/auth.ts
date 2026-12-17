import { createHash, randomBytes, randomInt } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { type DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb'
import { z } from 'zod'
import { dynamo } from '../backend/src/dynamo.ts'
import { api, json, type Authenticate } from '../backend/src/http.ts'
import { Failure } from '../backend/src/store.ts'
import {
  authKey,
  localAccount,
  passwordDigest,
  passwordMatches,
  privateDirectory,
} from './credentials.ts'
import { localControl, localOrigin, localTable } from './db.ts'

const cookie = 'jobtracker_local'
const unauthorized = () => new Failure(401, 'Check your email and password, then try again.')
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const loginInput = z.strictObject({
  email: z.email().max(254),
  password: z.string().min(1).max(256),
})
const cookieValue = (value: string, seconds: number) =>
  cookie + '=' + value + '; HttpOnly; SameSite=Strict; Path=/api/v1; Max-Age=' + seconds

type Session = { email: string; id: string; generation: number; signedIn: number; expires: number }
type Challenge = { digest: string; salt: string; expires: number; attempts: number }

export function localHttp(
  client: DynamoDBDocumentClient,
  table = localTable,
  now = Date.now,
  ttlSeconds = 3600,
  control = localControl,
) {
  const sessions = new Map<string, Session>()
  const challenges = new Map<string, Challenge>()
  let attempts = 0
  let resetAt = 0
  const sessionKey = (req: { headers: { cookie?: string } }) =>
    hash(req.headers.cookie?.match(/(?:^|; )jobtracker_local=([\w-]{43})(?:;|$)/)?.[1] ?? '')

  function revoke(id: string) {
    for (const [key, session] of sessions) if (session.id === id) sessions.delete(key)
  }

  const authenticate: Authenticate = async (req) => {
    const key = sessionKey(req)
    const session = sessions.get(key)
    if (!session || now() >= session.expires) {
      sessions.delete(key)
      throw new Failure(401, 'Sign in required.')
    }
    const { email, id, generation, signedIn } = session
    const account = await localAccount(client, table, email)
    if (account?.id !== id || account.generation !== generation)
      throw new Failure(401, 'Sign in required.')
    const Key = authKey(email)
    const active = {
      ConditionExpression: 'id = :id AND generation = :generation',
      ExpressionAttributeValues: { ':id': id, ':generation': generation },
    }
    return {
      user: id,
      email,
      db: dynamo(client, table, control, id),
      logout: async () => {
        sessions.delete(key)
      },
      async reset(confirmation) {
        if (confirmation) {
          const challenge = challenges.get(id)
          if (
            !challenge ||
            now() >= challenge.expires ||
            ++challenge.attempts > 5 ||
            challenge.digest !== hash(challenge.salt + confirmation.code)
          )
            throw new Failure(422, 'The code is incorrect or expired.')
          challenges.delete(id)
          const salt = randomBytes(16).toString('hex')
          const digest = await passwordDigest(confirmation.password, salt)
          await client.send(
            new PutCommand({
              TableName: table,
              Item: {
                ...Key,
                ...account,
                salt,
                digest: digest.toString('hex'),
                generation: generation + 1,
              },
              ...active,
            }),
          )
          revoke(id)
          return
        }
        const existing = challenges.get(id)
        if (existing && now() < existing.expires - 540_000)
          throw new Failure(429, 'Wait one minute before requesting another code.')
        const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
        const salt = randomBytes(16).toString('hex')
        const expires = now() + 600_000
        await mkdir(privateDirectory, { recursive: true })
        await writeFile(
          resolve(privateDirectory, email + '.reset.json'),
          JSON.stringify({ code, expires: new Date(expires).toISOString() }),
          { mode: 0o600 },
        )
        challenges.set(id, { digest: hash(salt + code), salt, expires, attempts: 0 })
      },
      ...(now() - signedIn <= 300_000
        ? {
            deleteVerified: async () => {
              await client.send(
                new PutCommand({ TableName: table, Item: { ...Key, retired: true }, ...active }),
              )
              challenges.delete(id)
              revoke(id)
            },
          }
        : {}),
    }
  }

  const handle = api(authenticate, localOrigin)
  return async (req: IncomingMessage, res: ServerResponse) => {
    if (req.headers.host !== '127.0.0.1:5174') {
      res.writeHead(403).end()
      return
    }
    if (req.url !== '/api/v1/local/session') return handle(req, res)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      if (req.headers.origin !== localOrigin || req.headers['x-jobtracker'] !== '1')
        throw new Failure(403, 'Request denied.')
      if (req.method === 'DELETE') {
        sessions.delete(sessionKey(req))
        res.setHeader('Set-Cookie', cookieValue('', 0))
        res.writeHead(204).end()
        return
      }
      if (req.method !== 'POST') throw new Failure(405, 'Method not allowed.')
      if (now() >= resetAt) {
        resetAt = now() + 60_000
        attempts = 0
        for (const [key, value] of sessions) if (value.expires <= now()) sessions.delete(key)
      }
      if (++attempts > 24 || sessions.size >= 128)
        throw new Failure(429, 'Wait before trying again.')
      const input = loginInput.safeParse(await json(req))
      if (!input.success) throw unauthorized()
      const email = input.data.email.toLowerCase()
      const account = await localAccount(client, table, email)
      if (!(await passwordMatches(input.data.password, account)) || !account) throw unauthorized()
      sessions.delete(sessionKey(req))
      const token = randomBytes(32).toString('base64url')
      const time = now()
      sessions.set(hash(token), {
        id: account.id,
        email,
        generation: account.generation,
        signedIn: time,
        expires: time + ttlSeconds * 1000,
      })
      res.setHeader('Set-Cookie', cookieValue(token, ttlSeconds))
      res.writeHead(204).end()
    } catch (cause) {
      const error =
        cause instanceof Failure ? cause : new Failure(503, 'Local sign-in unavailable.')
      res.writeHead(error.status).end(JSON.stringify({ error: error.message }))
    }
  }
}
