// Only resolved by the loopback-only fixture server.
export const zcAuth = {
  async hostedSignIn() {
    document.cookie = 'fixture=101; SameSite=Strict; Path=/'
    location.assign('/app/')
  },
  async isUserAuthenticated() {
    return true
  },
  async signOut() {
    document.cookie = 'fixture=; Max-Age=0; SameSite=Strict; Path=/'
    location.replace('/app/')
  },
}
