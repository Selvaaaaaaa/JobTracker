import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { Readable } from 'node:stream'
import {
  AdminGetUserCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider'
import { CognitoJwtVerifier } from 'aws-jwt-verify'
import { describe, expect, it, vi } from 'vitest'
import { authenticate } from '../backend/src/auth'
import { memory } from './memory'
import { passwordReset } from '../backend/src/password-reset'
import { api } from '../backend/src/http'

const pool = 'ap-south-1_JobtrackerTest'
const clientId = 'fictional-browser-client'
const issuer = 'https://cognito-idp.ap-south-1.amazonaws.com/' + pool
const sub = randomUUID()
const family = randomUUID()
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
const verifier = CognitoJwtVerifier.create({ userPoolId: pool, clientId, tokenUse: 'access' })
verifier.cacheJwks({
  keys: [
    {
      ...keys.publicKey.export({ format: 'jwk' }),
      kty: 'RSA',
      kid: 'test-key',
      alg: 'RS256',
      use: 'sig',
    },
  ],
})

function jwt(overrides: Record<string, unknown> = {}) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const unsigned =
    encode({ alg: 'RS256', kid: 'test-key' }) +
    '.' +
    encode({
      iss: issuer,
      sub,
      origin_jti: family,
      client_id: clientId,
      scope: 'openid',
      username: 'synthetic',
      auth_time: now,
      iat: now,
      exp: now + 300,
      token_use: 'access',
      ...overrides,
    })
  return (
    unsigned +
    '.' +
    sign('RSA-SHA256', Buffer.from(unsigned), keys.privateKey).toString('base64url')
  )
}

describe('Lambda Cognito authentication with local signing keys', () => {
  it('validates access-token claims before using the AWS adapters and requires fresh deletion proof', async () => {
    const cognito = new CognitoIdentityProviderClient({ region: 'ap-south-1' })
    const subject = vi.spyOn(cognito, 'send').mockResolvedValue({
      Enabled: true,
      UserStatus: 'CONFIRMED',
      UserLastModifiedDate: new Date(Date.now() - 86_400_000),
      UserAttributes: [
        { Name: 'sub', Value: sub },
        { Name: 'email_verified', Value: 'true' },
        { Name: 'email', Value: 'synthetic@example.test' },
      ],
    } as never)
    const fixture = await memory()(
      Object.assign(Readable.from([]), { headers: { cookie: 'fixture=101' } }),
    )
    const db = vi.fn(() => fixture.db)
    let revoked = false
    const revoke = vi.fn(async () => {
      revoked = true
    })
    const auth = authenticate((token) => verifier.verify(token), cognito, clientId, pool, db, {
      revoked: async () => revoked,
      revoke,
      cutoff: async () => 0,
      revokeThrough: async () => {},
    })
    const request = (token: string) =>
      Object.assign(Readable.from([]), { headers: { authorization: 'Bearer ' + token } })
    for (const token of [
      jwt({ token_use: 'id' }),
      jwt({ iss: 'https://invalid.test' }),
      jwt({ client_id: 'different-client' }),
      jwt({ exp: 1 }),
      jwt({ scope: 'email' }),
      jwt({ origin_jti: 'invalid' }),
    ])
      await expect(auth(request(token))).rejects.toMatchObject({ status: 401 })
    expect(subject).not.toHaveBeenCalled()
    expect(db).not.toHaveBeenCalled()
    const identity = await auth(request(jwt()))
    expect(identity.user).toBe(sub)
    expect(identity.deleteVerified).toBeTypeOf('function')
    expect(db).toHaveBeenLastCalledWith(sub)
    expect(subject.mock.calls[0][0]).toBeInstanceOf(AdminGetUserCommand)
    const stale = await auth(request(jwt({ auth_time: Math.floor(Date.now() / 1000) - 301 })))
    expect(stale.deleteVerified).toBeUndefined()
    subject.mockResolvedValueOnce({ Enabled: false } as never)
    await expect(auth(request(jwt()))).rejects.toMatchObject({ status: 401 })
    await identity.logout()
    expect(revoke).toHaveBeenCalledWith(family)
    await expect(auth(request(jwt()))).rejects.toMatchObject({ status: 401 })
    cognito.destroy()
  })

  it('denies every pre-reset authentication time, even in freshly issued tokens', async () => {
    const cognito = new CognitoIdentityProviderClient({ region: 'ap-south-1' })
    const now = Math.floor(Date.now() / 1000)
    const provider = vi.spyOn(cognito, 'send').mockResolvedValue({
      Enabled: true,
      UserStatus: 'CONFIRMED',
      UserLastModifiedDate: new Date((now - 1000) * 1000),
      UserAttributes: [
        { Name: 'sub', Value: sub },
        { Name: 'email_verified', Value: 'true' },
        { Name: 'email', Value: 'synthetic@example.test' },
      ],
    } as never)
    const fixture = await memory()(
      Object.assign(Readable.from([]), { headers: { cookie: 'fixture=101' } }),
    )
    let cutoff = 0
    const revokeThrough = vi.fn(async (_sub: string, value: number) => {
      cutoff = Math.max(cutoff, value)
    })
    const auth = authenticate(
      (token) => verifier.verify(token),
      cognito,
      clientId,
      pool,
      () => fixture.db,
      {
        revoked: async () => false,
        revoke: async () => {},
        cutoff: async () => cutoff,
        revokeThrough,
      },
    )
    const handle = api(auth, 'https://example.test')
    const request = (token: string) =>
      Object.assign(Readable.from([]), {
        headers: { authorization: 'Bearer ' + token, 'x-jobtracker': '1' },
        method: 'GET',
        url: '/api/v1/profile',
      })
    async function status(token: string) {
      let code = 0
      await handle(request(token), {
        setHeader() {},
        writeHead(value) {
          code = value
        },
        end() {},
      })
      return code
    }
    const trigger = passwordReset(revokeThrough, () => (now - 4) * 1000)
    const event: Parameters<typeof trigger>[0] = {
      triggerSource: 'PostConfirmation_ConfirmForgotPassword',
      version: '1',
      region: 'ap-south-1',
      userPoolId: pool,
      userName: 'synthetic',
      callerContext: { awsSdkVersion: '3', clientId },
      request: { userAttributes: { sub } },
      response: {},
    }
    const old = jwt({ auth_time: now - 5 })
    expect(await status(old)).toBe(200)
    await trigger({ ...event, triggerSource: 'PostConfirmation_ConfirmSignUp' })
    expect(revokeThrough).not.toHaveBeenCalled()
    await trigger(event)
    expect(revokeThrough).toHaveBeenCalledWith(sub, now - 4)
    expect(await status(old)).toBe(401)
    expect(await status(jwt({ auth_time: now - 4, iat: now, origin_jti: randomUUID() }))).toBe(401)
    expect(await status(jwt({ auth_time: now - 3, iat: now }))).toBe(200)
    provider.mockResolvedValueOnce({
      Enabled: true,
      UserStatus: 'CONFIRMED',
      UserLastModifiedDate: new Date((now - 2) * 1000),
      UserAttributes: [
        { Name: 'sub', Value: sub },
        { Name: 'email_verified', Value: 'true' },
        { Name: 'email', Value: 'synthetic@example.test' },
      ],
    } as never)
    expect(await status(jwt({ auth_time: now - 3 }))).toBe(401)
    provider.mockResolvedValueOnce({
      Enabled: true,
      UserStatus: 'CONFIRMED',
      UserLastModifiedDate: new Date((now - 3) * 1000 + 900),
      UserAttributes: [
        { Name: 'sub', Value: sub },
        { Name: 'email_verified', Value: 'true' },
        { Name: 'email', Value: 'synthetic@example.test' },
      ],
    } as never)
    expect(await status(jwt({ auth_time: now - 3 }))).toBe(401)
    const resetIdentity = await auth(request(jwt()))
    await resetIdentity.reset({ code: '123456', password: 'Synthetic-pass2026!' })
    expect(await status(jwt({ auth_time: now, origin_jti: randomUUID() }))).toBe(401)
    await expect(
      passwordReset(async () => {
        throw Error('Ledger unavailable')
      })(event),
    ).rejects.toThrow('Ledger unavailable')
    cognito.destroy()
  })
})
