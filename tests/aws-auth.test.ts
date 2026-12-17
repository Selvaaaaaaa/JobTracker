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
    const stale = await auth(request(jwt({ auth_time: 1 })))
    expect(stale.deleteVerified).toBeUndefined()
    subject.mockResolvedValueOnce({ Enabled: false } as never)
    await expect(auth(request(jwt()))).rejects.toMatchObject({ status: 401 })
    await identity.logout()
    expect(revoke).toHaveBeenCalledWith(family)
    await expect(auth(request(jwt()))).rejects.toMatchObject({ status: 401 })
    cognito.destroy()
  })
})
