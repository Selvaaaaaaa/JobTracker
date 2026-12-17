import { InMemoryWebStorage, UserManager, WebStorageStateStore } from 'oidc-client-ts'

const env = import.meta.env
const callback = window.location.origin + '/app/'
const hosted = env.VITE_COGNITO_DOMAIN
const issuer = env.VITE_COGNITO_ISSUER
const clientId = env.VITE_COGNITO_CLIENT_ID
const api = env.VITE_API_ORIGIN
const httpsOrigin = (value: string | undefined) => {
  if (!value) return false
  try {
    return new URL(value).origin === value && value.startsWith('https://')
  } catch {
    return false
  }
}
const manager =
  httpsOrigin(hosted) && httpsOrigin(api) && issuer?.startsWith('https://cognito-idp.') && clientId
    ? new UserManager({
        authority: issuer,
        client_id: clientId,
        redirect_uri: callback,
        response_type: 'code',
        scope: 'openid',
        automaticSilentRenew: true,
        accessTokenExpiringNotificationTimeInSeconds: 30,
        monitorSession: false,
        loadUserInfo: false,
        userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
        stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
        metadata: {
          issuer,
          authorization_endpoint: hosted + '/oauth2/authorize',
          token_endpoint: hosted + '/oauth2/token',
          revocation_endpoint: hosted + '/oauth2/revoke',
          jwks_uri: issuer + '/.well-known/jwks.json',
        },
      })
    : undefined

export const apiOrigin = api ?? ''
export const credentials = 'omit' as const
export const passwordForm: boolean = false
export const resetDelivery = 'Check your email for the verification code.'

manager?.events.addAccessTokenExpired(() => {
  void forgetSession()
  window.dispatchEvent(new Event('signed-out'))
})

export async function initializeSession() {
  const url = new URL(window.location.href)
  if (
    url.pathname !== '/app/' ||
    !url.searchParams.has('state') ||
    !(url.searchParams.has('code') || url.searchParams.has('error'))
  )
    return
  // Remove callback parameters from the address before asynchronous work.
  history.replaceState(null, '', callback)
  if (!manager) throw new Error('Missing authentication configuration')
  await manager.signinRedirectCallback(url.href)
}

export const signIn: (email?: string, password?: string) => Promise<void> = () => {
  if (!manager) throw new Error('Missing authentication configuration')
  return manager.signinRedirect()
}

export async function accessToken() {
  const user = await manager?.getUser()
  return user?.expired ? undefined : user?.access_token
}

export async function forgetSession() {
  manager?.stopSilentRenew()
  await manager?.removeUser()
}

export async function signOut() {
  if (!manager) return
  manager.stopSilentRenew()
  const token = await accessToken()
  const revoked = token
    ? await Promise.allSettled([
        fetch(apiOrigin + '/api/v1/logout', {
          method: 'POST',
          credentials,
          redirect: 'error',
          headers: { Authorization: 'Bearer ' + token, 'X-JobTracker': '1' },
          signal: AbortSignal.timeout(6000),
        }).then((response) => {
          if (!response.ok && response.status !== 401) throw Error('Sign-out failed')
        }),
        manager.revokeTokens(['refresh_token']),
      ])
    : []
  await forgetSession()
  if (revoked.some((result) => result.status === 'rejected')) throw Error('Sign-out incomplete')
  window.location.replace(
    hosted + '/logout?' + new URLSearchParams({ client_id: clientId, logout_uri: callback }),
  )
}
