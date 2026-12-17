export const apiOrigin = ''
export const credentials = 'same-origin' as const
export const passwordForm = true
export const resetDelivery = 'Find the code in your local development mailbox.'

export async function initializeSession() {}
export async function accessToken() {
  return undefined
}
export async function forgetSession() {}

async function session(method: 'POST' | 'DELETE', body?: { email: string; password: string }) {
  const response = await fetch('/api/v1/local/session', {
    method,
    credentials,
    redirect: 'error',
    headers: { 'X-JobTracker': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok) throw Error('Check your test account and try again.')
  location.replace('/app/')
}

export function signIn(email?: string, password?: string) {
  if (!email || !password) throw Error('Enter your email and password.')
  return session('POST', { email, password })
}

export function signOut() {
  return session('DELETE')
}
