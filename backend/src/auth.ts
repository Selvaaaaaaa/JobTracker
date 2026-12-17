import {
  type CognitoIdentityProviderClient,
  ConfirmForgotPasswordCommand,
  AdminDeleteUserCommand,
  AdminGetUserCommand,
  ForgotPasswordCommand,
  NotAuthorizedException,
  UserNotFoundException,
} from '@aws-sdk/client-cognito-identity-provider'
import type { CognitoAccessTokenPayload } from 'aws-jwt-verify/jwt-model'
import { z } from 'zod'
import type { Authenticate } from './http'
import { type Db, Failure } from './store'

export function authenticate(
  verify: (token: string) => Promise<CognitoAccessTokenPayload>,
  cognito: CognitoIdentityProviderClient,
  clientId: string,
  poolId: string,
  database: (sub: string) => Db,
  sessions: { revoked: (id: string) => Promise<boolean>; revoke: (id: string) => Promise<void> },
): Authenticate {
  return async ({ headers }) => {
    const match = headers.authorization?.match(/^Bearer ([\w.-]+)$/i)
    const denied = new Failure(401, 'Sign in required.')
    if (!match || match[1].length > 8192) throw denied
    const token = match[1]
    const claims = await verify(token).catch(() => {
      throw denied
    })
    const family = z.uuid().safeParse(claims.origin_jti)
    if (
      !z.uuid().safeParse(claims.sub).success ||
      !family.success ||
      !claims.scope.split(' ').includes('openid')
    )
      throw denied
    if (await sessions.revoked(family.data)) throw denied
    const account = { UserPoolId: poolId, Username: claims.username }
    const user = await cognito.send(new AdminGetUserCommand(account)).catch((error) => {
      if (error instanceof NotAuthorizedException || error instanceof UserNotFoundException)
        throw denied
      throw error
    })
    const attrs = Object.fromEntries(
      (user.UserAttributes ?? []).map(({ Name, Value }) => [Name, Value]),
    )
    if (
      !user.Enabled ||
      user.UserStatus !== 'CONFIRMED' ||
      attrs.sub !== claims.sub ||
      attrs.email_verified !== 'true' ||
      !attrs.email
    )
      throw denied
    const authAge = Math.floor(Date.now() / 1000) - claims.auth_time
    return {
      user: claims.sub,
      email: attrs.email,
      db: database(claims.sub),
      logout: () => sessions.revoke(family.data),
      async reset(confirmation) {
        const base = { ClientId: clientId, Username: attrs.email! }
        try {
          if (confirmation) {
            await cognito.send(
              new ConfirmForgotPasswordCommand({
                ...base,
                ConfirmationCode: confirmation.code,
                Password: confirmation.password,
              }),
            )
          } else {
            await cognito.send(new ForgotPasswordCommand(base))
          }
        } catch (error) {
          const name = error instanceof Error ? error.name : ''
          if (
            [
              'CodeMismatchException',
              'ExpiredCodeException',
              'InvalidPasswordException',
              'PasswordHistoryPolicyViolationException',
            ].includes(name)
          )
            throw new Failure(422, 'Check the verification code and choose a valid new password.')
          if (
            [
              'LimitExceededException',
              'TooManyRequestsException',
              'TooManyFailedAttemptsException',
            ].includes(name)
          )
            throw new Failure(429, 'Wait before trying again.')
          throw error
        }
      },
      ...(authAge >= 0 && authAge <= 300
        ? {
            deleteVerified: async () => {
              await cognito.send(new AdminDeleteUserCommand(account))
            },
          }
        : {}),
    }
  }
}
