// Only bundled by the isolated loopback demo.
export const apiOrigin = ''
export const credentials = 'same-origin' as const
export const passwordForm = false
export const resetDelivery = 'Check your test inbox.'
export async function initializeSession() {}
export async function accessToken() {
  return undefined
}
export async function forgetSession() {}
export async function signIn() {
  document.cookie = 'fixture=101; SameSite=Strict; Path=/'
  location.assign('/app/')
}
export async function signOut() {
  document.cookie = 'fixture=; Max-Age=0; SameSite=Strict; Path=/'
  location.replace('/app/')
}
