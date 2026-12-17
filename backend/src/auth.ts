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
import type { Sessions } from './session'
import { type Db, Failure } from './store'

export function authenticate(
  verify: (token: string) => Promise<CognitoAccessTokenPayload>,
  cognito: CognitoIdentityProviderClient,
  clientId: string,
  poolId: string,
  database: (sub: string) => Db,
  sessions: Sessions,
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
    const now = Math.floor(Date.now() / 1000)
    if (
      !z.uuid().safeParse(claims.sub).success ||
      !family.success ||
      !Number.isSafeInteger(claims.auth_time) ||
      claims.auth_time <= 0 ||
      claims.auth_time > now ||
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
    const modified = Math.floor((user.UserLastModifiedDate?.getTime() ?? NaN) / 1000)
    if (
      !user.Enabled ||
      user.UserStatus !== 'CONFIRMED' ||
      attrs.sub !== claims.sub ||
      !Number.isFinite(modified) ||
      claims.auth_time <= modified ||
      attrs.email_verified !== 'true' ||
      !attrs.email
    )
      throw denied
    // Check again after the provider read to narrow the reset/authentication race.
    if (claims.auth_time <= (await sessions.cutoff(claims.sub))) throw denied
    const authAge = now - claims.auth_time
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
            await sessions.revokeThrough(claims.sub, Math.floor(Date.now() / 1000))
          } else {
            await cognito.send(new ForgotPasswordCommand(base))
          }
        } catch (error) {
          const name = error instanceof Error ? error.name : ''
          // Cognito may invoke its trigger after changing the password. Fence
          // the account if a trigger failure left the provider outcome ambiguous.
          if (
            confirmation &&
            [
              'UnexpectedLambdaException',
              'UserLambdaValidationException',
              'InvalidLambdaResponseException',
            ].includes(name)
          )
            await sessions.revokeThrough(claims.sub, Math.floor(Date.now() / 1000))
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
